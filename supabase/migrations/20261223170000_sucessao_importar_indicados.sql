-- Indicados de ciclos que vieram da Mindsight (pré-work não está na AVD): importação da planilha de indicados
-- (NOME, GESTOR e, se houver, CARGO GESTOR). O cargo alvo é o cargo do gestor da planilha; o RH valida a indicação.
alter table public.sucessao_indicacoes drop constraint if exists sucessao_indicacoes_origem_check;
alter table public.sucessao_indicacoes add constraint sucessao_indicacoes_origem_check check (origem in ('avd', 'manual', 'importacao'));
alter table public.sucessao_indicacoes add column if not exists area_informada text;
alter table public.sucessao_indicacoes add column if not exists gestor_informado text;

create or replace function public._pessoa_por_nome(p_nome text)
returns uuid language sql stable security definer set search_path = '' as $$
  -- nome único na base (ou um único ativo entre os homônimos)
  select case when count(*) = 1 or count(*) filter (where p.ativo) = 1
              then coalesce((array_agg(p.id) filter (where p.ativo))[1], (array_agg(p.id))[1]) end
    from public.pessoas p where public._norm(p.nome) = public._norm(p_nome)
$$;
revoke all on function public._pessoa_por_nome(text) from public, anon, authenticated;

create or replace function public.importar_indicados_sucessao(p_ano int, p_linhas jsonb, p_gravar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; n int := 0;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  drop table if exists _i;
  create temp table _i on commit drop as
  select x.*, public._pessoa_por_nome(x.nome) as pessoa_id, public._pessoa_por_nome(x.gestor) as gestor_id,
         (select count(*) from public.pessoas p where public._norm(p.nome) = public._norm(x.nome)) as homonimos
    from jsonb_to_recordset(p_linhas) as x(nome text, gestor text, cargo_gestor text, area text)
   where public._norm(x.nome) is not null;

  v := jsonb_build_object(
    'linhas', (select count(*) from _i),
    'encontrados', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'ativo', p.ativo, 'gestor', coalesce(g.nome, i.gestor),
        'gestor_encontrado', g.id is not null, 'cargo_alvo', coalesce(nullif(trim(i.cargo_gestor), ''), g.cargo),
        'ja_existe', exists (select 1 from public.sucessao_indicacoes s where s.ano = p_ano and s.pessoa_id = p.id)) order by p.nome)
        from _i i join public.pessoas p on p.id = i.pessoa_id left join public.pessoas g on g.id = i.gestor_id), '[]'),
    'nao_encontrados', coalesce((select jsonb_agg(i.nome order by i.nome) from _i i where i.pessoa_id is null and i.homonimos = 0), '[]'),
    'ambiguos', coalesce((select jsonb_agg(i.nome order by i.nome) from _i i where i.pessoa_id is null and i.homonimos > 1), '[]'));

  if p_gravar then
    insert into public.sucessao_indicacoes (ano, pessoa_id, gestor_id, gestor_informado, cargo_alvo, area_informada, origem, criado_por)
    select distinct on (i.pessoa_id) p_ano, i.pessoa_id, i.gestor_id, nullif(trim(i.gestor), ''),
           coalesce(nullif(trim(i.cargo_gestor), ''), g.cargo), nullif(trim(i.area), ''), 'importacao', public.eu()
      from _i i left join public.pessoas g on g.id = i.gestor_id
     where i.pessoa_id is not null
    on conflict (ano, pessoa_id) do nothing;
    get diagnostics n = row_count;
    v := v || jsonb_build_object('gravado', true, 'incluidos', n);
  end if;
  return v;
end $$;
revoke all on function public.importar_indicados_sucessao(int, jsonb, boolean) from public, anon;
grant execute on function public.importar_indicados_sucessao(int, jsonb, boolean) to authenticated;

-- A conferência automática do cargo só vale para a indicação lida do pré-work da AVD
create or replace function public.sucessao_lista(p_ano int)
returns jsonb language sql stable security definer set search_path = '' as $$
  with cfg as (select * from public.sucessao_config where id = 1),
  res as (
    select distinct on (x.pessoa_id) x.pessoa_id, x.faixa_nome, x.nota_final
      from public.resultados x join public.rodadas r on r.id = x.rodada_id
     where r.tipo = 'avaliativo' and r.ano = p_ano
     order by x.pessoa_id, x.calculado_em desc nulls last)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'ano', s.ano, 'origem', s.origem, 'validacoes', s.validacoes, 'criado_em', s.criado_em,
    'pessoa_id', p.id, 'nome', p.nome, 'cargo', p.cargo, 'area', p.area, 'ativo', p.ativo, 'data_admissao', p.data_admissao,
    'gestor_id', s.gestor_id, 'gestor_nome', g.nome, 'gestor_cargo', g.cargo,
    'cargo_informado', s.cargo_informado, 'cargo_alvo', s.cargo_alvo, 'area_informada', s.area_informada, 'gestor_informado', s.gestor_informado,
    'cargo_confere', case when s.origem <> 'avd' then null
                          else public._norm(s.cargo_informado) is not null and public._norm(s.cargo_alvo) is not null
                               and (public._norm(s.cargo_informado) = public._norm(s.cargo_alvo)
                                    or (' ' || public._norm(s.cargo_informado) || ' ') like ('% ' || public._norm(s.cargo_alvo) || ' %')) end,
    'faixa', res.faixa_nome, 'nota', res.nota_final,
    'cargo_pontos', cc.soma, 'cargo_critico', case when cc.soma is null then null else cc.soma >= cfg.criticidade_minima end,
    'match', t.match, 'fit', t.fit, 'teste_origem', t.origem, 'atributos', t.atributos
  ) order by p.nome), '[]')
    from public.sucessao_indicacoes s
    join public.pessoas p on p.id = s.pessoa_id
    left join public.pessoas g on g.id = s.gestor_id
    left join res on res.pessoa_id = s.pessoa_id
    left join public.cargos_criticos cc on cc.cargo_norm = public._norm(s.cargo_alvo)
    left join public.sucessao_testes t on t.ano = s.ano and t.pessoa_id = s.pessoa_id
    cross join cfg
   where s.ano = p_ano and public.eh_admin()
$$;

