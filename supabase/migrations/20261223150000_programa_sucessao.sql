-- Programa de Desenvolvimento de Sucessão (fase 1: cargos críticos, indicações e funil de elegibilidade).
-- Indicação: no pré-work do gestor do Ciclo Avaliativo, "tem potencial para crescer na carreira, podendo se
-- tornar um possível par?" = Sim e "Em quais cargos?" = o cargo do próprio gestor que avalia. Cargo abaixo
-- ou outro cargo não vale. O sistema compara o texto com o cargo do gestor e o RH confirma.
-- Funil (cada etapa só anda com validação do RH, em ordem): indicação, AVD Consolidado, cargo crítico,
-- teste Mindsight (Match e fit cultural) e Comitê de Gente.
-- Tudo aqui é só do RH administrador (salário não é gravado; só a pontuação dos critérios).

create or replace function public._norm(t text)
returns text language sql immutable set search_path = '' as $$
  select nullif(trim(regexp_replace(upper(translate(coalesce(t, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^A-Z0-9]+', ' ', 'g')), '')
$$;

create table if not exists public.sucessao_config (
  id smallint primary key default 1 check (id = 1),
  match_entrada numeric not null default 45,
  match_promocao numeric not null default 55,
  fit_minimo numeric not null default 65,
  prontidao_a numeric not null default 65,
  criticidade_minima numeric not null default 50,
  atualizado_em timestamptz not null default now()
);
insert into public.sucessao_config (id) values (1) on conflict do nothing;

create table if not exists public.sucessao_criterios (
  ordem smallint primary key check (ordem between 1 and 6),
  descricao text not null,
  peso smallint not null check (peso between 0 and 100)
);
insert into public.sucessao_criterios (ordem, descricao, peso) values
  (1, 'Aumento do valor de faixa salarial do cargo no mercado', 15),
  (2, 'Amplitude salarial com o colaborador direto (sucessor) <50 ou >150', 15),
  (3, 'Faixa salarial discrepante com pesquisa de mercado (sucessor - 5%)', 20),
  (4, 'Quantidade de colaboradores diretos com conhecimentos específicos >2', 15),
  (5, 'Cargo com autoridade em processo finalístico', 20),
  (6, 'Correlação das responsabilidades do cargo com a estratégia do negócio', 15)
on conflict do nothing;

create table if not exists public.cargos_criticos (
  cargo_norm text primary key,
  cargo text not null,
  setor text,
  nivel text,
  c1 smallint not null default 0, c2 smallint not null default 0, c3 smallint not null default 0,
  c4 smallint not null default 0, c5 smallint not null default 0, c6 smallint not null default 0,
  soma smallint generated always as (c1 + c2 + c3 + c4 + c5 + c6) stored,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.pessoas(id)
);

create table if not exists public.sucessao_testes (
  ano smallint not null,
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  match numeric check (match between 0 and 100),
  fit numeric check (fit between 0 and 100),
  atributos jsonb not null default '{}',
  origem text not null default 'importacao' check (origem in ('importacao', 'manual')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.pessoas(id),
  primary key (ano, pessoa_id)
);

create table if not exists public.sucessao_indicacoes (
  id uuid primary key default gen_random_uuid(),
  ano smallint not null,
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  gestor_id uuid references public.pessoas(id),
  avaliacao_id uuid references public.avaliacoes(id) on delete set null,
  cargo_informado text,
  cargo_alvo text,
  origem text not null default 'avd' check (origem in ('avd', 'manual')),
  validacoes jsonb not null default '{}',
  criado_em timestamptz not null default now(),
  criado_por uuid references public.pessoas(id),
  unique (ano, pessoa_id)
);

do $$ declare t text; begin
  foreach t in array array['sucessao_config', 'sucessao_criterios', 'cargos_criticos', 'sucessao_testes', 'sucessao_indicacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, trigger, references on public.%I from authenticated', t);
    execute format('drop policy if exists admin_tudo on public.%I', t);
    execute format('create policy admin_tudo on public.%I for all to authenticated using (public.eh_admin()) with check (public.eh_admin())', t);
  end loop;
end $$;

-- Lê as indicações do pré-work do gestor do Ciclo Avaliativo do ano (avaliações enviadas ou concluídas)
create or replace function public.sincronizar_sucessao(p_ano int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_novas int := 0; v_removidas int := 0;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;

  drop table if exists _ind;
  create temp table _ind on commit drop as
  select distinct on (a.avaliado_id)
         a.avaliado_id as pessoa_id, a.avaliador_id as gestor_id, a.id as avaliacao_id,
         rc.texto as cargo_informado,
         coalesce(rpg.cargo, g.cargo) as cargo_alvo
    from public.avaliacoes a
    join public.rodadas r on r.id = a.rodada_id and r.tipo = 'avaliativo' and r.ano = p_ano and r.status <> 'historica'
    join public.formulario_blocos fb on fb.formulario_id = a.formulario_id
    join public.blocos b on b.id = fb.bloco_id and b.tipo = 'prework_gestor'
    join public.perguntas pm on pm.bloco_id = b.id and pm.pergunta_mae_id is null and pm.texto ilike '%possível par%'
    join public.respostas rm on rm.avaliacao_id = a.id and rm.pergunta_id = pm.id and rm.opcao = 'Sim'
    left join public.perguntas pc on pc.bloco_id = b.id and pc.pergunta_mae_id = pm.id and pc.texto ilike '%cargo%'
    left join public.respostas rc on rc.avaliacao_id = a.id and rc.pergunta_id = pc.id
    left join public.rodada_participantes rpg on rpg.rodada_id = a.rodada_id and rpg.pessoa_id = a.avaliador_id
    left join public.pessoas g on g.id = a.avaliador_id
   where a.grupo = 'gestor' and a.status in ('enviada', 'concluida')
   order by a.avaliado_id, a.enviada_em desc nulls last;

  insert into public.sucessao_indicacoes (ano, pessoa_id, gestor_id, avaliacao_id, cargo_informado, cargo_alvo, origem, criado_por)
  select p_ano, i.pessoa_id, i.gestor_id, i.avaliacao_id, i.cargo_informado, i.cargo_alvo, 'avd', public.eu() from _ind i
  on conflict (ano, pessoa_id) do update
     set gestor_id = excluded.gestor_id, avaliacao_id = excluded.avaliacao_id,
         cargo_informado = excluded.cargo_informado, cargo_alvo = excluded.cargo_alvo
   where public.sucessao_indicacoes.origem = 'avd' and public.sucessao_indicacoes.validacoes = '{}'::jsonb;
  get diagnostics v_novas = row_count;

  -- gestor mudou a resposta para Não e o RH ainda não validou nada: sai da lista
  delete from public.sucessao_indicacoes s
   where s.ano = p_ano and s.origem = 'avd' and s.validacoes = '{}'::jsonb
     and not exists (select 1 from _ind i where i.pessoa_id = s.pessoa_id);
  get diagnostics v_removidas = row_count;

  return jsonb_build_object('lidas', (select count(*) from _ind), 'gravadas', v_novas, 'removidas', v_removidas);
end $$;

-- Lista do funil com as checagens automáticas (calculadas na hora)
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
    'cargo_informado', s.cargo_informado, 'cargo_alvo', s.cargo_alvo,
    'cargo_confere', case when s.origem = 'manual' then null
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

-- Validação do RH, etapa por etapa e em ordem
create or replace function public.validar_sucessao(p_id uuid, p_etapa text, p_decisao text, p_obs text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  etapas text[] := array['indicacao', 'avd', 'cargo', 'teste', 'comite'];
  v jsonb; k int; i int; quem text;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador valida a sucessão'; end if;
  k := array_position(etapas, p_etapa);
  if k is null then raise exception 'Etapa inválida'; end if;
  if p_decisao is not null and p_decisao not in ('aprovado', 'reprovado') then raise exception 'Decisão inválida'; end if;
  select validacoes into v from public.sucessao_indicacoes where id = p_id for update;
  if v is null then raise exception 'Indicação não encontrada'; end if;
  if p_decisao is not null then
    for i in 1 .. k - 1 loop
      if coalesce(v -> etapas[i] ->> 'decisao', '') <> 'aprovado' then
        raise exception 'Valide antes a etapa anterior (%)', etapas[i];
      end if;
    end loop;
    if p_decisao = 'reprovado' and coalesce(trim(p_obs), '') = '' then raise exception 'Informe o motivo da reprovação'; end if;
    select nome into quem from public.pessoas where id = public.eu();
    v := jsonb_set(v, array[p_etapa], jsonb_build_object('decisao', p_decisao, 'obs', nullif(trim(p_obs), ''),
                   'por', public.eu(), 'por_nome', quem, 'em', now()));
  else
    for i in k + 1 .. array_length(etapas, 1) loop
      if v ? etapas[i] then raise exception 'Desfaça antes a etapa seguinte (%)', etapas[i]; end if;
    end loop;
    v := v - p_etapa;
  end if;
  update public.sucessao_indicacoes set validacoes = v where id = p_id;
  return v;
end $$;

create or replace function public.incluir_indicacao_sucessao(p_ano int, p_pessoa uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; p public.pessoas; g public.pessoas;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  select * into p from public.pessoas where id = p_pessoa;
  if p.id is null then raise exception 'Pessoa não encontrada'; end if;
  select * into g from public.pessoas where id = p.gestor_id;
  insert into public.sucessao_indicacoes (ano, pessoa_id, gestor_id, cargo_alvo, origem, criado_por)
  values (p_ano, p.id, g.id, g.cargo, 'manual', public.eu())
  on conflict (ano, pessoa_id) do nothing returning id into v;
  if v is null then raise exception 'Esta pessoa já está na lista de %', p_ano; end if;
  return v;
end $$;

create or replace function public.remover_indicacao_sucessao(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  if exists (select 1 from public.sucessao_indicacoes where id = p_id and validacoes <> '{}'::jsonb) then
    raise exception 'Já há validação do RH nesta indicação: desfaça as etapas antes de remover';
  end if;
  delete from public.sucessao_indicacoes where id = p_id;
end $$;

create or replace function public.salvar_teste_sucessao(p_ano int, p_pessoa uuid, p_match numeric, p_fit numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  insert into public.sucessao_testes (ano, pessoa_id, match, fit, origem, atualizado_por)
  values (p_ano, p_pessoa, p_match, p_fit, 'manual', public.eu())
  on conflict (ano, pessoa_id) do update set match = excluded.match, fit = excluded.fit, origem = 'manual',
     atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end $$;

-- Importação do teste Mindsight: linhas [{nome, match, fit, atributos}] casadas pelo nome na base
create or replace function public.importar_teste_sucessao(p_ano int, p_linhas jsonb, p_gravar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  drop table if exists _t;
  create temp table _t on commit drop as
  select l.nome, (l.match)::numeric as match, (l.fit)::numeric as fit, coalesce(l.atributos, '{}'::jsonb) as atributos,
         (select array_agg(p.id order by p.ativo desc) from public.pessoas p where public._norm(p.nome) = public._norm(l.nome)) as ids,
         (select count(*) filter (where p.ativo) from public.pessoas p where public._norm(p.nome) = public._norm(l.nome)) as ativos
    from jsonb_to_recordset(p_linhas) as l(nome text, match numeric, fit numeric, atributos jsonb)
   where public._norm(l.nome) is not null;
  alter table _t add column pessoa_id uuid;
  update _t set pessoa_id = case when cardinality(ids) = 1 or ativos = 1 then ids[1] end;

  v := jsonb_build_object(
    'linhas', (select count(*) from _t),
    'encontrados', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'match', t.match, 'fit', t.fit,
        'antes_match', st.match, 'antes_fit', st.fit, 'indicado', exists (select 1 from public.sucessao_indicacoes s where s.ano = p_ano and s.pessoa_id = p.id)) order by p.nome)
        from _t t join public.pessoas p on p.id = t.pessoa_id left join public.sucessao_testes st on st.ano = p_ano and st.pessoa_id = t.pessoa_id), '[]'),
    'nao_encontrados', coalesce((select jsonb_agg(t.nome order by t.nome) from _t t where t.pessoa_id is null and coalesce(cardinality(t.ids), 0) = 0), '[]'),
    'ambiguos', coalesce((select jsonb_agg(t.nome order by t.nome) from _t t where t.pessoa_id is null and cardinality(t.ids) > 1), '[]'));

  if p_gravar then
    insert into public.sucessao_testes (ano, pessoa_id, match, fit, atributos, origem, atualizado_por)
    select distinct on (pessoa_id) p_ano, pessoa_id, match, fit, atributos, 'importacao', public.eu() from _t where pessoa_id is not null
    on conflict (ano, pessoa_id) do update set match = excluded.match, fit = excluded.fit, atributos = excluded.atributos,
       origem = 'importacao', atualizado_em = now(), atualizado_por = excluded.atualizado_por;
    v := v || jsonb_build_object('gravado', true);
  end if;
  return v;
end $$;

-- Importação dos cargos críticos: linhas [{cargo, setor, nivel, c1..c6}]
create or replace function public.importar_cargos_criticos(p_linhas jsonb, p_gravar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  drop table if exists _c;
  create temp table _c on commit drop as
  select distinct on (public._norm(l.cargo)) public._norm(l.cargo) as cargo_norm, trim(l.cargo) as cargo, nullif(trim(l.setor), '') as setor,
         nullif(trim(l.nivel), '') as nivel,
         coalesce(l.c1, 0)::smallint c1, coalesce(l.c2, 0)::smallint c2, coalesce(l.c3, 0)::smallint c3,
         coalesce(l.c4, 0)::smallint c4, coalesce(l.c5, 0)::smallint c5, coalesce(l.c6, 0)::smallint c6
    from jsonb_to_recordset(p_linhas) as l(cargo text, setor text, nivel text, c1 numeric, c2 numeric, c3 numeric, c4 numeric, c5 numeric, c6 numeric)
   where public._norm(l.cargo) is not null
   order by public._norm(l.cargo);
  v := jsonb_build_object(
    'linhas', (select count(*) from _c),
    'novos', (select count(*) from _c where not exists (select 1 from public.cargos_criticos x where x.cargo_norm = _c.cargo_norm)),
    'alterados', (select count(*) from _c join public.cargos_criticos x using (cargo_norm)
                   where (x.c1, x.c2, x.c3, x.c4, x.c5, x.c6, coalesce(x.setor, ''), coalesce(x.nivel, ''))
                         is distinct from (_c.c1, _c.c2, _c.c3, _c.c4, _c.c5, _c.c6, coalesce(_c.setor, ''), coalesce(_c.nivel, ''))),
    'criticos', (select count(*) from _c where c1 + c2 + c3 + c4 + c5 + c6 >= (select criticidade_minima from public.sucessao_config where id = 1)),
    'sem_cargo_na_base', coalesce((select jsonb_agg(_c.cargo order by _c.cargo) from _c
        where not exists (select 1 from public.pessoas p where p.ativo and public._norm(p.cargo) = _c.cargo_norm)), '[]'));
  if p_gravar then
    insert into public.cargos_criticos (cargo_norm, cargo, setor, nivel, c1, c2, c3, c4, c5, c6, atualizado_por)
    select cargo_norm, cargo, setor, nivel, c1, c2, c3, c4, c5, c6, public.eu() from _c
    on conflict (cargo_norm) do update set cargo = excluded.cargo, setor = excluded.setor, nivel = excluded.nivel,
       c1 = excluded.c1, c2 = excluded.c2, c3 = excluded.c3, c4 = excluded.c4, c5 = excluded.c5, c6 = excluded.c6,
       atualizado_em = now(), atualizado_por = excluded.atualizado_por;
    v := v || jsonb_build_object('gravado', true);
  end if;
  return v;
end $$;

do $$ declare f text; begin
  foreach f in array array['sincronizar_sucessao(int)', 'sucessao_lista(int)', 'validar_sucessao(uuid, text, text, text)',
    'incluir_indicacao_sucessao(int, uuid)', 'remover_indicacao_sucessao(uuid)', 'salvar_teste_sucessao(int, uuid, numeric, numeric)',
    'importar_teste_sucessao(int, jsonb, boolean)', 'importar_cargos_criticos(jsonb, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
