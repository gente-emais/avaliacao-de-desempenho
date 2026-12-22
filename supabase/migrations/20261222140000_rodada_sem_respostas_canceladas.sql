-- Avaliação cancelada (ex.: perfil que saiu do ciclo) não conta como "rodada já começou".
create or replace function public.rodada_sem_respostas(p_rodada uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.avaliacoes a where a.rodada_id = p_rodada and a.status not in ('pendente', 'cancelada'))
     and not exists (select 1 from public.respostas x join public.avaliacoes a on a.id = x.avaliacao_id where a.rodada_id = p_rodada)
$$;
