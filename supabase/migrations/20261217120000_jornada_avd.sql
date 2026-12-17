-- Jornada AVD de cada pessoa.
-- Primeira rodada: Contratação -> Ciclo Avaliativo -> Ciclo de Feedback -> PDI.
-- Quem já teve feedback: o PDI do ano seguinte vem primeiro, montado a partir dos apontamentos do feedback,
-- e depois Contratação -> Ciclo Avaliativo -> Ciclo de Feedback.
-- O PDI é opcional: o sistema orienta e sinaliza, não trava nenhuma etapa.
-- Feedback conta quando o registro do gestor foi enviado/concluído (rodadas do sistema) ou importado (Mindsight).
create or replace function public.jornada_avd(p_pessoas uuid[])
returns table (pessoa_id uuid, ultimo_feedback_ano int, feedback_rodada_id uuid, pdi_ano int, objetivos_pdi int)
language sql stable security definer set search_path = '' as $$
  with alvo as (
    select u.id from unnest(p_pessoas) u(id)
     where u.id = public.eu() or public.sou_gestor_de(u.id) or public.eh_admin() or public.sou_bp_de(u.id)
  ), fb as (
    select x.pessoa_id, x.ano, x.rodada_id,
           row_number() over (partition by x.pessoa_id order by x.ano desc) as n
      from (
        select a.avaliado_id as pessoa_id, r.ano, r.id as rodada_id
          from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.tipo = 'feedback'
         where a.grupo = 'gestor' and a.status in ('enviada', 'concluida') and a.avaliado_id in (select id from alvo)
        union
        select h.avaliado_id, r.ano, r.id
          from public.historico_respostas h join public.rodadas r on r.id = h.rodada_id and r.tipo = 'feedback'
         where h.grupo = 'gestor' and h.avaliado_id in (select id from alvo)
      ) x
  )
  select a.id, fb.ano, fb.rodada_id, fb.ano + 1,
         case when fb.ano is null then 0
              else (select count(*)::int from public.pdi_objetivos o where o.pessoa_id = a.id and o.ano = fb.ano + 1) end
    from alvo a
    left join fb on fb.pessoa_id = a.id and fb.n = 1
$$;
revoke execute on function public.jornada_avd(uuid[]) from public, anon;
grant execute on function public.jornada_avd(uuid[]) to authenticated;
