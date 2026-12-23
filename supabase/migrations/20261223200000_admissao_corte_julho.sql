-- Corte por admissão: a pessoa só participa do ciclo do ano se foi admitida até 30/06 daquele ano.
-- Admitida a partir de 01/07 entra no ciclo seguinte. O que vier de antes vai para o arquivo (nada é apagado).
create or replace function public._antes_da_admissao(p_pessoa uuid, p_rodada uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.data_admissao >= make_date(r.ano, 7, 1)
                     from public.pessoas p, public.rodadas r
                    where p.id = p_pessoa and r.id = p_rodada and p.data_admissao is not null), false)
$$;
revoke all on function public._antes_da_admissao(uuid, uuid) from public, anon, authenticated;

with m as (delete from public.resultados x where public._antes_da_admissao(x.pessoa_id, x.rodada_id) returning x.*)
insert into public.resultados_arquivados select m.*, now(), 'admitido a partir de 01/07 do ano do ciclo' from m;
with m as (delete from public.historico_respostas h where public._antes_da_admissao(h.avaliado_id, h.rodada_id) returning h.*)
insert into public.historico_respostas_arquivadas select m.*, now(), 'admitido a partir de 01/07 do ano do ciclo' from m;
