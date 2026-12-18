-- Revisão das perguntas da AVD com versão.
-- O RH abre uma revisão por tipo de rodada (Contratação, Ciclo Avaliativo, Ciclo de Feedback): o sistema copia
-- todos os formulários vigentes daquele tipo (com blocos e perguntas) para um rascunho. Edita-se só a cópia.
-- Ao concluir, o RH escolhe a partir de qual rodada a revisão vale: rodadas já abertas ou encerradas
-- continuam com a versão antiga (nada muda no que passou); rodadas ainda não abertas a partir da escolhida
-- passam a usar a versão revisada, e as próximas rodadas criadas também.
-- Formulário que já está em uso por uma rodada aberta ou encerrada fica travado para edição.

create table if not exists public.formulario_revisoes (
  id integer generated always as identity primary key,
  tipo_rodada public.tipo_rodada not null,
  versao smallint not null,
  situacao text not null default 'rascunho' check (situacao in ('rascunho', 'concluida')),
  vale_desde_rodada uuid references public.rodadas(id) on delete set null,
  vale_desde_texto text,
  criado_por uuid references public.pessoas(id),
  criado_em timestamptz not null default now(),
  concluida_por uuid references public.pessoas(id),
  concluida_em timestamptz
);
create unique index if not exists formulario_revisoes_um_rascunho on public.formulario_revisoes (tipo_rodada) where situacao = 'rascunho';
alter table public.formulario_revisoes enable row level security;
revoke all on public.formulario_revisoes from anon;
revoke truncate, trigger, references on public.formulario_revisoes from authenticated;
drop policy if exists leitura on public.formulario_revisoes;
create policy leitura on public.formulario_revisoes for select to authenticated using (public.eh_rh());

alter table public.formularios add column if not exists revisao_id integer references public.formulario_revisoes(id) on delete cascade;
alter table public.formularios add column if not exists origem_id integer references public.formularios(id) on delete set null;
alter table public.blocos add column if not exists origem_id integer references public.blocos(id) on delete set null;
alter table public.perguntas add column if not exists origem_id integer references public.perguntas(id) on delete set null;

-- Em uso = ligado a rodada aberta/encerrada/histórica ou com avaliação gerada
create or replace function public.formulario_em_uso(p_form integer)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rodada_formularios rf join public.rodadas r on r.id = rf.rodada_id
                  where rf.formulario_id = p_form and r.status <> 'rascunho')
      or exists (select 1 from public.avaliacoes a where a.formulario_id = p_form)
$$;
create or replace function public.bloco_em_uso(p_bloco integer)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.formulario_blocos fb where fb.bloco_id = p_bloco and public.formulario_em_uso(fb.formulario_id))
$$;

create or replace function public.tg_trava_formulario_em_uso()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_bloco integer; v_form integer;
begin
  if current_setting('avd.liberar_formulario', true) = 'sim' then return coalesce(new, old); end if;
  if tg_table_name = 'perguntas' then
    v_bloco := coalesce(new.bloco_id, old.bloco_id);
    if public.bloco_em_uso(v_bloco) or (tg_op = 'UPDATE' and old.bloco_id <> new.bloco_id and public.bloco_em_uso(old.bloco_id)) then
      raise exception 'Estas perguntas já estão em uso por uma rodada aberta ou encerrada. Para mudar, abra uma revisão em Configuração > Formulários.';
    end if;
  elsif tg_table_name = 'blocos' then
    if public.bloco_em_uso(coalesce(new.id, old.id)) then
      raise exception 'Este bloco já está em uso por uma rodada aberta ou encerrada. Para mudar, abra uma revisão em Configuração > Formulários.';
    end if;
  elsif tg_table_name = 'formulario_blocos' then
    v_form := coalesce(new.formulario_id, old.formulario_id);
    if public.formulario_em_uso(v_form) then
      raise exception 'Este formulário já está em uso por uma rodada aberta ou encerrada. Para mudar, abra uma revisão em Configuração > Formulários.';
    end if;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trava_em_uso on public.perguntas;
create trigger trava_em_uso before insert or update or delete on public.perguntas
  for each row execute function public.tg_trava_formulario_em_uso();
drop trigger if exists trava_em_uso on public.blocos;
create trigger trava_em_uso before update or delete on public.blocos
  for each row execute function public.tg_trava_formulario_em_uso();
drop trigger if exists trava_em_uso on public.formulario_blocos;
create trigger trava_em_uso before insert or update or delete on public.formulario_blocos
  for each row execute function public.tg_trava_formulario_em_uso();

-- Abre (ou devolve a já aberta) revisão de um tipo de rodada, copiando os formulários vigentes
create or replace function public.iniciar_revisao_formularios(p_tipo public.tipo_rodada)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_rev integer; v_versao smallint;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador revisa formulários'; end if;
  select id into v_rev from public.formulario_revisoes where tipo_rodada = p_tipo and situacao = 'rascunho';
  if v_rev is not null then return v_rev; end if;
  if not exists (select 1 from public.formularios where tipo_rodada = p_tipo and ativo) then
    raise exception 'Não há formulário vigente para este tipo de rodada';
  end if;
  select coalesce(max(versao), 1) + 1 into v_versao from public.formularios where tipo_rodada = p_tipo;
  insert into public.formulario_revisoes (tipo_rodada, versao, criado_por) values (p_tipo, v_versao, public.eu()) returning id into v_rev;

  drop table if exists _rf; drop table if exists _rb; drop table if exists _rp;
  create temp table _rf (antigo integer, novo integer) on commit drop;
  create temp table _rb (antigo integer, novo integer) on commit drop;
  create temp table _rp (antigo integer, novo integer) on commit drop;

  with ins as (
    insert into public.formularios (codigo, nome, tipo_rodada, perfil_id, versao, ativo, revisao_id, origem_id)
    select regexp_replace(codigo, '_v[0-9]+$', '') || '_v' || v_versao, nome, tipo_rodada, perfil_id, v_versao, false, v_rev, id
      from public.formularios where tipo_rodada = p_tipo and ativo
    returning id, origem_id)
  insert into _rf select origem_id, id from ins;

  with ins as (
    insert into public.blocos (codigo, nome, tipo, competencia_id, perfil_id, descricao, ativo, origem_id)
    select regexp_replace(b.codigo, '_v[0-9]+$', '') || '_v' || v_versao, b.nome, b.tipo, b.competencia_id, b.perfil_id, b.descricao, b.ativo, b.id
      from public.blocos b
     where b.id in (select fb.bloco_id from public.formulario_blocos fb join _rf on _rf.antigo = fb.formulario_id)
    returning id, origem_id)
  insert into _rb select origem_id, id from ins;

  with ins as (
    insert into public.perguntas (bloco_id, ordem, texto, tipo, escala_id, opcoes, obrigatoria, pede_evidencia, evidencia_rotulo,
                                  condicao_valor, min_caracteres, min_palavras, ativa, origem_id)
    select _rb.novo, p.ordem, p.texto, p.tipo, p.escala_id, p.opcoes, p.obrigatoria, p.pede_evidencia, p.evidencia_rotulo,
           p.condicao_valor, p.min_caracteres, p.min_palavras, p.ativa, p.id
      from public.perguntas p join _rb on _rb.antigo = p.bloco_id
    returning id, origem_id)
  insert into _rp select origem_id, id from ins;

  -- pergunta condicionada continua ligada à pergunta-mãe (agora a cópia)
  update public.perguntas n set pergunta_mae_id = m.novo
    from _rp, public.perguntas o, _rp m
   where n.id = _rp.novo and o.id = _rp.antigo and o.pergunta_mae_id is not null and m.antigo = o.pergunta_mae_id;

  insert into public.formulario_blocos (formulario_id, bloco_id, grupo, ordem, entra_na_nota)
  select _rf.novo, _rb.novo, fb.grupo, fb.ordem, fb.entra_na_nota
    from public.formulario_blocos fb join _rf on _rf.antigo = fb.formulario_id join _rb on _rb.antigo = fb.bloco_id;

  return v_rev;
end $$;

-- Descarta o rascunho (apaga as cópias; o vigente não muda)
create or replace function public.descartar_revisao_formularios(p_revisao integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_blocos integer[];
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador revisa formulários'; end if;
  if not exists (select 1 from public.formulario_revisoes where id = p_revisao and situacao = 'rascunho') then
    raise exception 'Revisão não está em rascunho';
  end if;
  select array_agg(distinct fb.bloco_id) into v_blocos
    from public.formulario_blocos fb join public.formularios f on f.id = fb.formulario_id where f.revisao_id = p_revisao;
  delete from public.formularios where revisao_id = p_revisao;
  update public.perguntas set pergunta_mae_id = null where bloco_id = any(coalesce(v_blocos, '{}'));
  delete from public.blocos b where b.id = any(coalesce(v_blocos, '{}'))
     and not exists (select 1 from public.formulario_blocos fb where fb.bloco_id = b.id);
  delete from public.formulario_revisoes where id = p_revisao;
end $$;

-- Conclui: a revisão vira a versão vigente a partir da rodada escolhida (ainda não aberta)
-- ou, sem rodada escolhida, para as rodadas ainda não abertas e as próximas criadas.
create or replace function public.concluir_revisao_formularios(p_revisao integer, p_rodada uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.formulario_revisoes; r public.rodadas; v_ano integer; v_trocadas integer; v_mantidas text;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador revisa formulários'; end if;
  select * into v from public.formulario_revisoes where id = p_revisao and situacao = 'rascunho';
  if v.id is null then raise exception 'Revisão não está em rascunho'; end if;
  if p_rodada is not null then
    select * into r from public.rodadas where id = p_rodada;
    if r.id is null or r.tipo <> v.tipo_rodada then raise exception 'Escolha uma rodada do mesmo tipo da revisão'; end if;
    if r.status <> 'rascunho' then raise exception 'A rodada % já foi aberta: escolha uma rodada que ainda não começou', r.nome; end if;
    v_ano := r.ano;
  end if;

  -- troca nas rodadas que ainda não abriram (a partir da escolhida)
  with alvo as (
    select rf.id, nf.id as novo
      from public.rodada_formularios rf
      join public.rodadas ro on ro.id = rf.rodada_id
      join public.formularios nf on nf.revisao_id = p_revisao and nf.perfil_id is not distinct from rf.perfil_id
     where ro.tipo = v.tipo_rodada and ro.status = 'rascunho' and (v_ano is null or ro.ano >= v_ano)
  )
  update public.rodada_formularios rf set formulario_id = alvo.novo from alvo where rf.id = alvo.id;
  get diagnostics v_trocadas = row_count;

  update public.formularios set ativo = false where tipo_rodada = v.tipo_rodada and ativo and coalesce(revisao_id, 0) <> p_revisao;
  update public.formularios set ativo = true where revisao_id = p_revisao;
  update public.formulario_revisoes
     set situacao = 'concluida', vale_desde_rodada = p_rodada, concluida_por = public.eu(), concluida_em = now(),
         vale_desde_texto = coalesce(r.nome, 'Próximas rodadas criadas')
   where id = p_revisao;

  select string_agg(distinct ro.nome, ', ') into v_mantidas
    from public.rodadas ro where ro.tipo = v.tipo_rodada and ro.status <> 'rascunho' and ro.status <> 'historica';
  return jsonb_build_object('rodadas_trocadas', v_trocadas, 'mantidas', v_mantidas);
end $$;

revoke all on function public.iniciar_revisao_formularios(public.tipo_rodada) from public, anon;
revoke all on function public.descartar_revisao_formularios(integer) from public, anon;
revoke all on function public.concluir_revisao_formularios(integer, uuid) from public, anon;
revoke all on function public.formulario_em_uso(integer) from public, anon;
revoke all on function public.bloco_em_uso(integer) from public, anon;
grant execute on function public.iniciar_revisao_formularios(public.tipo_rodada) to authenticated;
grant execute on function public.descartar_revisao_formularios(integer) to authenticated;
grant execute on function public.concluir_revisao_formularios(integer, uuid) to authenticated;
grant execute on function public.formulario_em_uso(integer) to authenticated;
