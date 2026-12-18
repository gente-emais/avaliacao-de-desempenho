-- Importação do PDI exportado da Mindsight (padrão para todas as rodadas de PDI)
-- Arquivos aceitos: exportação de objetivos (uma linha por objetivo, com "Status") e
-- exportação de tarefas (uma linha por tarefa, com os dados do objetivo repetidos).
-- Regras validadas com o Filipe em 18/12/2026:
-- * O ano do PDI é o da rodada escolhida na importação (não o da data de início).
-- * Status: Concluído/Fechado = Concluído; Em andamento/Aberto = Em andamento;
--   Em atraso/Atrasado = Em andamento (o portal volta a mostrar "Em atraso" pela data final);
--   Pendente = Não iniciado.
-- * Quem criou = autor do arquivo (se não estiver na base, o próprio colaborador).
-- * Quem não está na base entra como inativo, só para guardar o histórico.
-- * Objetivo que só aparece no arquivo de tarefas é recriado a partir dele.
-- * Data final antes do início: as datas são invertidas e a linha aparece na conferência.
-- * Importar de novo o mesmo arquivo atualiza (pelo código da Mindsight), não duplica.

alter table public.pdi_objetivos add column if not exists codigo_externo text;
alter table public.pdi_tarefas add column if not exists codigo_externo text;
create unique index if not exists pdi_objetivos_codigo_externo on public.pdi_objetivos (codigo_externo) where codigo_externo is not null;
create unique index if not exists pdi_tarefas_codigo_externo on public.pdi_tarefas (codigo_externo) where codigo_externo is not null;

create or replace function public._pdi_status(s text)
returns public.status_pdi language sql immutable set search_path = '' as $$
  select case
    when lower(coalesce(s, '')) ~ '(conclu|fechad|finaliz)' then 'concluido'::public.status_pdi
    when lower(coalesce(s, '')) ~ '(andamento|abert|atras|iniciad[oa]$)' and lower(coalesce(s, '')) !~ 'n[aã]o inici' then 'em_andamento'::public.status_pdi
    else 'nao_iniciado'::public.status_pdi end
$$;

create or replace function public._pdi_cpf(s text)
returns text language sql immutable set search_path = '' as $$
  select nullif(lpad(nullif(regexp_replace(coalesce(s, ''), '\D', '', 'g'), ''), 11, '0'), '')
$$;

create or replace function public._pdi_data(s text)
returns date language plpgsql immutable set search_path = '' as $$
begin
  if s is null or btrim(s) = '' then return null; end if;
  if s ~ '^\d{4}-\d{2}-\d{2}' then return left(s, 10)::date; end if;
  if s ~ '^\d{2}/\d{2}/\d{4}' then return to_date(left(s, 10), 'DD/MM/YYYY'); end if;
  return null;
exception when others then return null;
end $$;

-- Núcleo da importação (sem checagem de acesso; só o RH chama, pela função pública abaixo)
create or replace function public._importar_pdi(p_ano int, p_objetivos jsonb, p_tarefas jsonb, p_gravar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_novas int := 0; v_obj_novos int; v_obj_atual int; v_tar_novas int; v_tar_atual int;
  v jsonb;
begin
  if p_ano is null or p_ano < 2000 or p_ano > 2100 then raise exception 'Informe o ano da rodada de PDI'; end if;

  drop table if exists pg_temp._o; drop table if exists pg_temp._t;
  create temp table _o as
  select btrim(x ->> 'codigo') codigo, public._pdi_cpf(x ->> 'cpf') cpf, btrim(x ->> 'nome_participante') nome_participante,
         left(btrim(x ->> 'nome'), 4000) nome, left(nullif(btrim(x ->> 'descricao'), ''), 4000) descricao,
         public._pdi_data(x ->> 'inicio') inicio, public._pdi_data(x ->> 'fim') fim,
         x ->> 'status' status_txt, public._pdi_cpf(x ->> 'cpf_autor') cpf_autor, btrim(x ->> 'nome_autor') nome_autor,
         case when lower(coalesce(x ->> 'tipo', '')) like '%carreira%' then 'carreira' else 'desenvolvimento' end tipo,
         false recriado
    from jsonb_array_elements(coalesce(p_objetivos, '[]'::jsonb)) x
   where coalesce(btrim(x ->> 'codigo'), '') <> '';

  create temp table _t as
  select btrim(x ->> 'codigo_tarefa') codigo_tarefa, btrim(x ->> 'codigo') codigo, public._pdi_cpf(x ->> 'cpf') cpf,
         btrim(x ->> 'nome_participante') nome_participante,
         left(btrim(x ->> 'nome_objetivo'), 4000) nome_objetivo, left(nullif(btrim(x ->> 'descricao_objetivo'), ''), 4000) descricao_objetivo,
         public._pdi_data(x ->> 'inicio_objetivo') inicio_objetivo, public._pdi_data(x ->> 'fim_objetivo') fim_objetivo,
         left(btrim(x ->> 'nome'), 4000) nome, left(nullif(btrim(x ->> 'descricao'), ''), 4000) descricao,
         public._pdi_data(x ->> 'inicio') inicio, public._pdi_data(x ->> 'fim') fim,
         x ->> 'status' status_txt, coalesce(nullif(x ->> 'ordem', '')::numeric::int, 0) ordem,
         public._pdi_cpf(x ->> 'cpf_autor') cpf_autor, btrim(x ->> 'nome_autor') nome_autor
    from jsonb_array_elements(coalesce(p_tarefas, '[]'::jsonb)) x
   where coalesce(btrim(x ->> 'codigo_tarefa'), '') <> '' and coalesce(btrim(x ->> 'codigo'), '') <> '';

  -- objetivos que só aparecem no arquivo de tarefas
  insert into _o (codigo, cpf, nome_participante, nome, descricao, inicio, fim, status_txt, cpf_autor, nome_autor, tipo, recriado)
  select distinct on (t.codigo) t.codigo, t.cpf, t.nome_participante, t.nome_objetivo, t.descricao_objetivo, t.inicio_objetivo, t.fim_objetivo,
         null, t.cpf_autor, t.nome_autor, 'desenvolvimento', true
    from _t t where not exists (select 1 from _o o where o.codigo = t.codigo)
   order by t.codigo;
  -- status do objetivo recriado: tudo concluído = Concluído; algo iniciado = Em andamento
  update _o o set status_txt = case
      when not exists (select 1 from _t t where t.codigo = o.codigo and public._pdi_status(t.status_txt) <> 'concluido') then 'Concluído'
      when exists (select 1 from _t t where t.codigo = o.codigo and public._pdi_status(t.status_txt) <> 'nao_iniciado') then 'Em andamento'
      else 'Pendente' end
   where o.recriado;

  alter table _o add column inv boolean default false;
  update _o set inv = true, inicio = fim, fim = inicio where inicio is not null and fim is not null and fim < inicio;
  update _o set inicio = coalesce(inicio, fim, make_date(p_ano, 1, 1)), fim = coalesce(fim, inicio, make_date(p_ano, 12, 31))
   where inicio is null or fim is null;
  alter table _t add column inv boolean default false;
  update _t set inv = true, inicio = fim, fim = inicio where inicio is not null and fim is not null and fim < inicio;

  v := jsonb_build_object(
    'objetivos', (select count(*) from _o),
    'objetivos_recriados', (select count(*) from _o where recriado),
    'tarefas', (select count(*) from _t),
    'pessoas', (select count(distinct cpf) from _o),
    'status_objetivos', (select coalesce(jsonb_object_agg(s, n), '{}') from (select public._pdi_status(status_txt)::text s, count(*) n from _o group by 1) z),
    'status_tarefas', (select coalesce(jsonb_object_agg(s, n), '{}') from (select public._pdi_status(status_txt)::text s, count(*) n from _t group by 1) z),
    'status_origem_objetivos', (select coalesce(jsonb_object_agg(s, n), '{}') from (select coalesce(status_txt, '(sem status)') s, count(*) n from _o group by 1) z),
    'status_origem_tarefas', (select coalesce(jsonb_object_agg(s, n), '{}') from (select coalesce(status_txt, '(sem status)') s, count(*) n from _t group by 1) z),
    'fora_da_base', (select coalesce(jsonb_agg(distinct jsonb_build_object('nome', z.nome, 'cpf', z.cpf)), '[]') from (
        select cpf, nome_participante nome from _o union select cpf_autor, nome_autor from _o where cpf_autor is not null
      ) z where z.cpf is not null and not exists (select 1 from public.pessoas p where p.cpf = z.cpf)),
    'inativos_na_base', (select coalesce(jsonb_agg(distinct p.nome), '[]') from _o join public.pessoas p on p.cpf = _o.cpf where not p.ativo),
    'cpf_invalido', (select coalesce(jsonb_agg(distinct nome_participante), '[]') from _o where cpf is null or not public.cpf_valido(cpf)),
    'datas_invertidas', (select coalesce(jsonb_agg(jsonb_build_object('pessoa', nome_participante, 'item', nome, 'tipo', 'objetivo')), '[]') from _o where inv)
                        || (select coalesce(jsonb_agg(jsonb_build_object('pessoa', nome_participante, 'item', nome, 'tipo', 'tarefa')), '[]') from _t where inv),
    'autor_diferente', (select count(*) from _o where cpf_autor is not null and cpf_autor <> cpf),
    'ja_importados', (select count(*) from _o join public.pdi_objetivos x on x.codigo_externo = 'mindsight:' || _o.codigo),
    'por_pessoa', (select coalesce(jsonb_agg(z order by z ->> 'nome'), '[]') from (
        select jsonb_build_object('nome', max(o.nome_participante), 'cpf', o.cpf,
               'na_base', exists (select 1 from public.pessoas p where p.cpf = o.cpf),
               'ativo', (select p.ativo from public.pessoas p where p.cpf = o.cpf),
               'objetivos', count(*), 'concluidos', count(*) filter (where public._pdi_status(o.status_txt) = 'concluido'),
               'tarefas', (select count(*) from _t t where t.codigo in (select o2.codigo from _o o2 where o2.cpf = o.cpf)),
               'tarefas_concluidas', (select count(*) from _t t where t.codigo in (select o2.codigo from _o o2 where o2.cpf = o.cpf) and public._pdi_status(t.status_txt) = 'concluido'),
               'itens', jsonb_agg(jsonb_build_object('nome', o.nome, 'inicio', o.inicio, 'fim', o.fim, 'status', public._pdi_status(o.status_txt),
                         'tarefas', (select count(*) from _t t where t.codigo = o.codigo)) order by o.inicio)) z
          from _o o group by o.cpf) q)
  );

  if not p_gravar then return v; end if;
  if (select count(*) from _o where cpf is not null and public.cpf_valido(cpf)) = 0 then raise exception 'Nenhum objetivo válido para importar'; end if;

  -- quem não está na base entra como inativo
  insert into public.pessoas (cpf, nome, ativo)
  select z.cpf, coalesce(max(z.nome), 'Sem nome'), false from (
      select cpf, nome_participante nome from _o union all select cpf_autor, nome_autor from _o
    ) z where z.cpf is not null and public.cpf_valido(z.cpf) group by z.cpf
  on conflict (cpf) do nothing;
  get diagnostics v_novas = row_count;

  select count(*) into v_obj_atual from _o join public.pdi_objetivos x on x.codigo_externo = 'mindsight:' || _o.codigo;
  insert into public.pdi_objetivos (codigo_externo, pessoa_id, ano, tipo, nome, descricao, inicio, fim, status, criado_por)
  select 'mindsight:' || o.codigo, p.id, p_ano, o.tipo::public.tipo_objetivo, coalesce(nullif(o.nome, ''), 'Objetivo sem nome'), o.descricao,
         o.inicio, o.fim, public._pdi_status(o.status_txt), coalesce(a.id, p.id)
    from _o o join public.pessoas p on p.cpf = o.cpf
    left join public.pessoas a on a.cpf = o.cpf_autor
  on conflict (codigo_externo) where codigo_externo is not null do update set
    pessoa_id = excluded.pessoa_id, ano = excluded.ano, nome = excluded.nome, descricao = excluded.descricao,
    inicio = excluded.inicio, fim = excluded.fim, status = excluded.status, criado_por = excluded.criado_por;
  v_obj_novos := (select count(*) from _o join public.pessoas p on p.cpf = _o.cpf) - v_obj_atual;

  select count(*) into v_tar_atual from _t join public.pdi_tarefas x on x.codigo_externo = 'mindsight:' || _t.codigo_tarefa;
  insert into public.pdi_tarefas (codigo_externo, objetivo_id, ordem, nome, descricao, inicio, fim, status)
  select 'mindsight:' || t.codigo_tarefa, ob.id, t.ordem, coalesce(nullif(t.nome, ''), 'Tarefa sem nome'), t.descricao, t.inicio, t.fim, public._pdi_status(t.status_txt)
    from _t t join public.pdi_objetivos ob on ob.codigo_externo = 'mindsight:' || t.codigo
  on conflict (codigo_externo) where codigo_externo is not null do update set
    objetivo_id = excluded.objetivo_id, ordem = excluded.ordem, nome = excluded.nome, descricao = excluded.descricao,
    inicio = excluded.inicio, fim = excluded.fim, status = excluded.status;
  get diagnostics v_tar_novas = row_count;

  return v || jsonb_build_object('gravado', true, 'pessoas_novas', v_novas,
    'objetivos_novos', v_obj_novos, 'objetivos_atualizados', v_obj_atual,
    'tarefas_novas', v_tar_novas - v_tar_atual, 'tarefas_atualizadas', v_tar_atual);
end $$;
revoke all on function public._importar_pdi(int, jsonb, jsonb, boolean) from public, anon, authenticated;

create or replace function public.importar_pdi(p_ano int, p_objetivos jsonb, p_tarefas jsonb, p_gravar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Somente o RH importa o PDI'; end if;
  return public._importar_pdi(p_ano, p_objetivos, p_tarefas, p_gravar);
end $$;
revoke all on function public.importar_pdi(int, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.importar_pdi(int, jsonb, jsonb, boolean) to authenticated;
