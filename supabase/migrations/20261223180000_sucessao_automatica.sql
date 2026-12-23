-- Indicações do Programa de Sucessão entram sozinhas: quando o gestor envia (ou o RH reabre) uma avaliação
-- de gestor do Ciclo Avaliativo, as indicações do ano são relidas do pré-work. O botão manual deixa de ser preciso.
create or replace function public._sincronizar_sucessao(p_ano int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_novas int := 0; v_removidas int := 0;
begin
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
  select p_ano, i.pessoa_id, i.gestor_id, i.avaliacao_id, i.cargo_informado, i.cargo_alvo, 'avd', i.gestor_id from _ind i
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

revoke all on function public._sincronizar_sucessao(int) from public, anon, authenticated;

create or replace function public.sincronizar_sucessao(p_ano int)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  return public._sincronizar_sucessao(p_ano);
end $$;

create or replace function public._sucessao_apos_envio()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ano int;
begin
  for v_ano in
    select distinct r.ano
      from novos n join antigos o on o.id = n.id
      join public.rodadas r on r.id = n.rodada_id and r.tipo = 'avaliativo' and r.status <> 'historica'
     where n.grupo = 'gestor' and n.status is distinct from o.status
       and (n.status in ('enviada', 'concluida') or o.status in ('enviada', 'concluida'))
  loop
    begin
      perform public._sincronizar_sucessao(v_ano);
    exception when others then
      -- nunca trava o envio da avaliação; o RH relê ao abrir o Programa de Sucessão
      raise warning 'sucessão não sincronizada (%): %', v_ano, sqlerrm;
    end;
  end loop;
  return null;
end $$;
revoke all on function public._sucessao_apos_envio() from public, anon, authenticated;

drop trigger if exists sucessao_apos_envio on public.avaliacoes;
create trigger sucessao_apos_envio after update on public.avaliacoes
  referencing old table as antigos new table as novos
  for each statement execute function public._sucessao_apos_envio();
