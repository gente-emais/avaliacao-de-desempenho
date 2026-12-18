-- Revisão de formulários: também pode valer numa rodada já aberta, desde que ninguém tenha começado a responder.
-- Nesse caso as avaliações da rodada passam para a versão revisada (não há resposta para perder).
create or replace function public.rodada_sem_respostas(p_rodada uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.avaliacoes a where a.rodada_id = p_rodada and a.status <> 'pendente')
     and not exists (select 1 from public.respostas x join public.avaliacoes a on a.id = x.avaliacao_id where a.rodada_id = p_rodada)
$$;
revoke all on function public.rodada_sem_respostas(uuid) from public, anon;
grant execute on function public.rodada_sem_respostas(uuid) to authenticated;

create or replace function public.concluir_revisao_formularios(p_revisao integer, p_rodada uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.formulario_revisoes; r public.rodadas; v_ano integer; v_trocadas integer; v_avs integer := 0; v_mantidas text;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador revisa formulários'; end if;
  select * into v from public.formulario_revisoes where id = p_revisao and situacao = 'rascunho';
  if v.id is null then raise exception 'Revisão não está em rascunho'; end if;
  if p_rodada is not null then
    select * into r from public.rodadas where id = p_rodada;
    if r.id is null or r.tipo <> v.tipo_rodada then raise exception 'Escolha uma rodada do mesmo tipo da revisão'; end if;
    if r.status = 'aberta' and not public.rodada_sem_respostas(r.id) then
      raise exception 'A rodada % já tem respostas: escolha uma rodada que ainda não começou', r.nome;
    elsif r.status not in ('rascunho', 'aberta') then
      raise exception 'A rodada % já foi encerrada: escolha uma rodada que ainda não começou', r.nome;
    end if;
    v_ano := r.ano;
  end if;

  -- rodada aberta escolhida, ainda sem respostas: as avaliações passam para a versão revisada
  if r.id is not null and r.status = 'aberta' then
    perform set_config('avd.liberar_formulario', 'sim', true);
    update public.avaliacoes a set formulario_id = nf.id
      from public.formularios nf
     where a.rodada_id = r.id and nf.revisao_id = p_revisao and nf.origem_id = a.formulario_id;
    get diagnostics v_avs = row_count;
    update public.rodada_formularios rf set formulario_id = nf.id
      from public.formularios nf
     where rf.rodada_id = r.id and nf.revisao_id = p_revisao and nf.perfil_id is not distinct from rf.perfil_id;
    perform set_config('avd.liberar_formulario', '', true);
  end if;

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
    from public.rodadas ro where ro.tipo = v.tipo_rodada and ro.status <> 'rascunho' and ro.status <> 'historica'
     and ro.id is distinct from r.id;
  return jsonb_build_object('rodadas_trocadas', v_trocadas, 'avaliacoes_trocadas', v_avs, 'mantidas', v_mantidas);
end $$;
