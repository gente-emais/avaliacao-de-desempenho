-- Operacional Obras sai do Ciclo Avaliativo (decisão do RH em 18/12/2026), já valendo para o Ciclo Avaliativo 2026:
-- os participantes desse perfil ficam "fora do ciclo" e o que estava pendente sobre eles é cancelado.
update public.perfis set fora_dos_ciclos = array['avaliativo']::public.tipo_rodada[] where codigo = 'operacional_obras';

update public.rodada_participantes rp
   set aprovado = false, motivo_inelegivel = public._motivo_fora(r.tipo, r.ano, p.data_admissao, rp.perfil_id)
  from public.rodadas r, public.pessoas p, public.perfis pf
 where r.id = rp.rodada_id and p.id = rp.pessoa_id and pf.id = rp.perfil_id
   and r.tipo = 'avaliativo' and r.status = 'aberta' and pf.codigo = 'operacional_obras';

update public.avaliacoes a set status = 'cancelada'
  from public.rodada_participantes rp, public.rodadas r, public.perfis pf
 where r.id = a.rodada_id and rp.rodada_id = a.rodada_id and pf.id = rp.perfil_id
   and r.tipo = 'avaliativo' and r.status = 'aberta' and pf.codigo = 'operacional_obras'
   and a.status in ('pendente', 'em_andamento')
   and (a.avaliado_id = rp.pessoa_id or (a.avaliador_id = rp.pessoa_id and a.grupo in ('lider', 'par')));
