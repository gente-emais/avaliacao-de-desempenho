-- Histórico da Mindsight: importa a exportação detalhada (uma linha por resposta) das três rodadas
-- (Contratação, Ciclo Avaliativo e Ciclo de Feedback) e guarda as respostas para consulta.
-- No Ciclo Avaliativo também calcula o resultado de cada pessoa com a regra do sistema:
--   nota final = média das notas (1 a 4) que o gestor deu nas competências;
--   nota da autoavaliação = média das notas (1 a 4) da própria pessoa.
-- O arquivo chega em partes (a exportação tem mais de 12 MB), fica numa área de preparação
-- e só vira rodada quando o RH confirma.

-- Grupos da Mindsight (ponto de vista de quem responde):
--   Time = o gestor avaliando o liderado      → gestor
--   Auto-avaliação                            → auto
--   Gestor = o liderado avaliando o gestor    → lider
--   Par                                       → par
-- No Ciclo de Feedback, o grupo Gestor é o comentário do liderado sobre o feedback que recebeu:
-- fica no histórico do próprio liderado, como a resposta dele (auto).

create table if not exists public.historico_respostas (
  id bigint generated always as identity primary key,
  rodada_id uuid not null references public.rodadas(id) on delete cascade,
  avaliado_id uuid not null references public.pessoas(id),
  avaliador_id uuid references public.pessoas(id),
  avaliador_nome text,
  grupo text not null check (grupo in ('auto', 'gestor', 'lider', 'par', 'outro')),
  bloco text,
  pergunta text not null,
  tipo text,
  resposta text,
  nota numeric(4,2),
  classificacao text,
  ordem int
);
create index if not exists historico_respostas_avaliado on public.historico_respostas (avaliado_id, rodada_id);
create index if not exists historico_respostas_avaliador on public.historico_respostas (avaliador_id);
create index if not exists historico_respostas_rodada on public.historico_respostas (rodada_id);
alter table public.historico_respostas enable row level security;
revoke all on public.historico_respostas from anon;
grant select on public.historico_respostas to authenticated;

-- Quem vê: RH administrador e o BP da pessoa veem tudo. A pessoa e os gestores dela veem a autoavaliação
-- e a avaliação do gestor. Quem respondeu vê o que escreveu. Avaliação de líder e de pares: só RH e o autor.
drop policy if exists ver on public.historico_respostas;
create policy ver on public.historico_respostas for select to authenticated using (
  public.eh_admin() or public.sou_bp_de(avaliado_id) or avaliador_id = public.eu()
  or (grupo in ('auto', 'gestor') and (avaliado_id = public.eu() or public.sou_gestor_de(avaliado_id)))
);

-- Área de preparação (só as funções abaixo mexem nela)
create table if not exists public.historico_importacoes (
  id uuid primary key default gen_random_uuid(),
  tipo public.tipo_rodada not null,
  criado_por uuid references public.pessoas(id),
  criado_em timestamptz not null default now(),
  gravada_em timestamptz,
  rodada_id uuid references public.rodadas(id) on delete set null
);
create table if not exists public.historico_staging (
  importacao_id uuid not null references public.historico_importacoes(id) on delete cascade,
  linha int not null,
  dados jsonb not null,
  primary key (importacao_id, linha)
);
alter table public.historico_importacoes enable row level security;
alter table public.historico_staging enable row level security;
revoke all on public.historico_importacoes, public.historico_staging from public, anon, authenticated;

-- Linhas da preparação já normalizadas (CPF só com números, grupo do sistema, troca do feedback)
create or replace function public._historico_linhas(p_importacao uuid)
returns table (linha int, cpf_avaliado text, nome_avaliado text, cpf_avaliador text, nome_avaliador text,
               grupo text, bloco text, pergunta text, tipo text, resposta text, nota numeric, classificacao text,
               ordem int, cargo text, area text)
language sql stable security definer set search_path = '' as $$
  with i as (select tipo from public.historico_importacoes where id = p_importacao),
  b as (
    select s.linha,
           lpad(regexp_replace(coalesce(s.dados ->> 'cpf_avaliado', ''), '\D', '', 'g'), 11, '0') as cpf_ado,
           nullif(btrim(s.dados ->> 'nome_avaliado'), '') as nome_ado,
           nullif(lpad(regexp_replace(coalesce(s.dados ->> 'cpf_avaliador', ''), '\D', '', 'g'), 11, '0'), '00000000000') as cpf_dor,
           nullif(btrim(s.dados ->> 'nome_avaliador'), '') as nome_dor,
           public.chave_texto(s.dados ->> 'grupo') as g,
           nullif(btrim(s.dados ->> 'bloco'), '') as bloco,
           coalesce(nullif(btrim(s.dados ->> 'pergunta'), ''), '(sem texto)') as pergunta,
           nullif(btrim(s.dados ->> 'tipo'), '') as tipo,
           nullif(btrim(s.dados ->> 'resposta'), '') as resposta,
           case when btrim(coalesce(s.dados ->> 'nota', '')) ~ '^-?[0-9]+([.,][0-9]+)?$'
                then round(replace(btrim(s.dados ->> 'nota'), ',', '.')::numeric, 2) end as nota,
           nullif(nullif(btrim(s.dados ->> 'classificacao'), ''), '-') as classificacao,
           case when btrim(coalesce(s.dados ->> 'ordem', '')) ~ '^[0-9]+$' then (s.dados ->> 'ordem')::int end as ordem,
           nullif(btrim(s.dados ->> 'cargo'), '') as cargo,
           nullif(btrim(s.dados ->> 'area'), '') as area
      from public.historico_staging s where s.importacao_id = p_importacao
  ),
  g as (
    select b.*, case b.g when 'time' then 'gestor' when 'autoavaliacao' then 'auto' when 'gestor' then 'lider'
                         when 'par' then 'par' when 'pares' then 'par' else 'outro' end as grupo
      from b
  )
  select g.linha,
         -- Feedback: o comentário do liderado sobre o feedback recebido fica no histórico dele (auto)
         case when (select tipo from i) = 'feedback' and g.grupo = 'lider' then coalesce(g.cpf_dor, g.cpf_ado) else g.cpf_ado end,
         case when (select tipo from i) = 'feedback' and g.grupo = 'lider' then coalesce(g.nome_dor, g.nome_ado) else g.nome_ado end,
         g.cpf_dor, g.nome_dor,
         case when (select tipo from i) = 'feedback' and g.grupo = 'lider' then 'auto' else g.grupo end,
         g.bloco, g.pergunta, g.tipo, g.resposta, g.nota, g.classificacao, g.ordem,
         case when (select tipo from i) = 'feedback' and g.grupo = 'lider' then null else g.cargo end,
         case when (select tipo from i) = 'feedback' and g.grupo = 'lider' then null else g.area end
    from g
$$;
revoke all on function public._historico_linhas(uuid) from public, anon, authenticated;

create or replace function public.historico_iniciar(p_tipo public.tipo_rodada)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador importa o histórico'; end if;
  -- descarta preparações antigas que não foram gravadas
  delete from public.historico_importacoes where gravada_em is null and criado_em < now() - interval '1 day';
  insert into public.historico_importacoes (tipo, criado_por) values (p_tipo, public.eu()) returning id into v;
  return v;
end $$;

create or replace function public.historico_carregar(p_importacao uuid, p_inicio int, p_linhas jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador importa o histórico'; end if;
  if not exists (select 1 from public.historico_importacoes where id = p_importacao and gravada_em is null) then
    raise exception 'Importação não encontrada ou já gravada';
  end if;
  insert into public.historico_staging (importacao_id, linha, dados)
  select p_importacao, p_inicio + (o - 1)::int, l from jsonb_array_elements(p_linhas) with ordinality t(l, o)
  on conflict (importacao_id, linha) do update set dados = excluded.dados;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.historico_previa(p_importacao uuid, p_nome text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_tipo public.tipo_rodada;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador importa o histórico'; end if;
  select tipo into v_tipo from public.historico_importacoes where id = p_importacao;
  if v_tipo is null then raise exception 'Importação não encontrada'; end if;
  with l as (select * from public._historico_linhas(p_importacao)),
  pessoas_arq as (
    select cpf_avaliado as cpf, max(nome_avaliado) as nome from l group by cpf_avaliado
  ),
  res as (
    select cpf_avaliado as cpf,
           round(avg(nota) filter (where grupo = 'gestor' and nota between 1 and 4), 2) as nota,
           round(avg(nota) filter (where grupo = 'auto' and nota between 1 and 4), 2) as auto
      from l group by cpf_avaliado
  ),
  res_f as (
    select r.*, (select f.nome from public.faixas_classificacao f where f.rodada_id is null and r.nota between f.minimo and f.maximo limit 1) as faixa
      from res r
  )
  select jsonb_build_object(
    'tipo', v_tipo,
    'linhas', (select count(*) from l),
    'avaliados', (select count(*) from pessoas_arq),
    'avaliadores', (select count(distinct cpf_avaliador) from l),
    'cpf_invalido', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'cpf', '***.' || substr(cpf, 4, 3) || '.' || substr(cpf, 7, 3) || '-**')), '[]'::jsonb)
                       from pessoas_arq where not public.cpf_valido(cpf)),
    'fora_da_base', (select count(*) from pessoas_arq pa where public.cpf_valido(pa.cpf) and not exists (select 1 from public.pessoas p where p.cpf = pa.cpf)),
    'grupos', (select jsonb_object_agg(grupo, n) from (select grupo, count(*) n from l group by grupo) x),
    'faixas', case when v_tipo = 'avaliativo' then
                (select coalesce(jsonb_agg(jsonb_build_object('faixa', faixa, 'pessoas', n, 'menor', menor, 'maior', maior) order by menor), '[]'::jsonb)
                   from (select faixa, count(*) n, min(nota) menor, max(nota) maior from res_f where nota is not null group by faixa) x) end,
    'sem_nota_gestor', case when v_tipo = 'avaliativo' then
                (select coalesce(jsonb_agg(pa.nome order by pa.nome), '[]'::jsonb)
                   from res_f rf join pessoas_arq pa on pa.cpf = rf.cpf where rf.nota is null and public.cpf_valido(rf.cpf)) end,
    'rodada_existente', p_nome is not null and exists (select 1 from public.rodadas where lower(nome) = lower(btrim(p_nome)))
  ) into r;
  return r;
end $$;

create or replace function public.historico_gravar(p_importacao uuid, p_nome text, p_ano int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_tipo public.tipo_rodada; v_rodada uuid; v_resp int; v_res int := 0; v_part int; v_novas int;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador importa o histórico'; end if;
  if coalesce(btrim(p_nome), '') = '' then raise exception 'Informe o nome da rodada'; end if;
  select tipo into v_tipo from public.historico_importacoes where id = p_importacao and gravada_em is null;
  if v_tipo is null then raise exception 'Importação não encontrada ou já gravada'; end if;
  if exists (select 1 from public.rodadas where lower(nome) = lower(btrim(p_nome))) then
    raise exception 'Já existe uma rodada com esse nome';
  end if;

  drop table if exists pg_temp._h;
  create temp table _h on commit drop as select * from public._historico_linhas(p_importacao) where public.cpf_valido(cpf_avaliado);
  if not exists (select 1 from pg_temp._h) then raise exception 'Nenhuma linha válida para importar'; end if;

  -- Quem não está mais na base entra como inativo, só para guardar o histórico
  insert into public.pessoas (cpf, nome, cargo, area, ativo)
  select cpf_avaliado, coalesce(max(nome_avaliado), 'Sem nome'), max(cargo), max(area), false
    from pg_temp._h group by cpf_avaliado
  on conflict (cpf) do nothing;
  get diagnostics v_novas = row_count;
  insert into public.pessoas (cpf, nome, ativo)
  select cpf_avaliador, coalesce(max(nome_avaliador), 'Sem nome'), false
    from pg_temp._h where cpf_avaliador is not null and public.cpf_valido(cpf_avaliador) group by cpf_avaliador
  on conflict (cpf) do nothing;

  insert into public.rodadas (nome, tipo, ano, status, somente_leitura, foto_em, resultado_liberado_em, criada_por)
  values (btrim(p_nome), v_tipo, p_ano, 'historica', true, now(), now(), public.eu())
  returning id into v_rodada;

  insert into public.rodada_participantes (rodada_id, pessoa_id, nome, cargo, area, perfil_id, gestor_id)
  select v_rodada, p.id, coalesce(x.nome, p.nome), coalesce(x.cargo, p.cargo), coalesce(x.area, p.area), p.perfil_id,
         coalesce(x.gestor_id, p.gestor_id)
    from (select h.cpf_avaliado, max(h.nome_avaliado) nome, max(h.cargo) cargo, max(h.area) area,
                 (select g.id from public.pessoas g where g.cpf = min(h.cpf_avaliador) filter (where h.grupo = 'gestor')) as gestor_id
            from pg_temp._h h group by h.cpf_avaliado) x
    join public.pessoas p on p.cpf = x.cpf_avaliado;
  get diagnostics v_part = row_count;

  insert into public.historico_respostas (rodada_id, avaliado_id, avaliador_id, avaliador_nome, grupo, bloco, pergunta, tipo, resposta, nota, classificacao, ordem)
  select v_rodada, pa.id, pd.id, h.nome_avaliador, h.grupo, h.bloco, h.pergunta, h.tipo, h.resposta, h.nota, h.classificacao, h.ordem
    from pg_temp._h h
    join public.pessoas pa on pa.cpf = h.cpf_avaliado
    left join public.pessoas pd on pd.cpf = h.cpf_avaliador
   order by h.linha;
  get diagnostics v_resp = row_count;

  if v_tipo = 'avaliativo' then
    insert into public.faixas_classificacao (rodada_id, nome, minimo, maximo, ordem)
    select v_rodada, nome, minimo, maximo, ordem from public.faixas_classificacao where rodada_id is null;

    insert into public.resultados (rodada_id, pessoa_id, nota_calculada, nota_final, faixa_id, faixa_nome, nota_autoavaliacao)
    select v_rodada, r.pessoa_id, r.nota, r.nota, f.id, f.nome, r.auto
      from (select avaliado_id as pessoa_id,
                   round(avg(nota) filter (where grupo = 'gestor' and nota between 1 and 4), 2) as nota,
                   round(avg(nota) filter (where grupo = 'auto' and nota between 1 and 4), 2) as auto
              from public.historico_respostas where rodada_id = v_rodada group by avaliado_id) r
      join public.faixas_classificacao f on f.rodada_id = v_rodada and r.nota between f.minimo and f.maximo
     where r.nota is not null;
    get diagnostics v_res = row_count;
  end if;

  update public.historico_importacoes set gravada_em = now(), rodada_id = v_rodada where id = p_importacao;
  delete from public.historico_staging where importacao_id = p_importacao;

  return jsonb_build_object('rodada_id', v_rodada, 'respostas', v_resp, 'participantes', v_part,
                            'resultados', v_res, 'pessoas_novas', v_novas);
end $$;

revoke all on function public.historico_iniciar(public.tipo_rodada) from public, anon;
revoke all on function public.historico_carregar(uuid, int, jsonb) from public, anon;
revoke all on function public.historico_previa(uuid, text) from public, anon;
revoke all on function public.historico_gravar(uuid, text, int) from public, anon;
grant execute on function public.historico_iniciar(public.tipo_rodada) to authenticated;
grant execute on function public.historico_carregar(uuid, int, jsonb) to authenticated;
grant execute on function public.historico_previa(uuid, text) to authenticated;
grant execute on function public.historico_gravar(uuid, text, int) to authenticated;
