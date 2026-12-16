-- =====================================================================
-- EMAIS Desempenho · Limpa as rodadas de teste para o go-live
-- Rodar UMA vez, no dia do go-live, antes de abrir as rodadas oficiais.
--
-- APAGA (não tem volta; o plano free não tem backup):
--   rodadas, etapas, participantes das rodadas, formulários e faixas das rodadas,
--   avaliações, respostas, aceites, revisões, resultados, indicações, notificações,
--   PDI, One a One, Diário de Bordo, o histórico de auditoria dessas tabelas
--   e a tabela de teste _sim.
--
-- MANTÉM:
--   rodadas históricas importadas (status 'historica', ex.: Mindsight 2025), com resultados,
--   participantes, faixas e respostas guardadas;
--   colaboradores (pessoas), cargos, áreas, gestores, perfis e logins;
--   importações da base; auditoria do cadastro de pessoas;
--   biblioteca (competências, escalas, blocos, perguntas, formulários) e as faixas padrão.
-- =====================================================================
begin;

delete from public.respostas;
delete from public.aceites;
delete from public.revisoes;
delete from public.resultados where rodada_id not in (select id from public.rodadas where status = 'historica');
delete from public.diario_usos;
delete from public.avaliacoes;
delete from public.indicacoes;
delete from public.rodada_participantes where rodada_id not in (select id from public.rodadas where status = 'historica');
delete from public.rodada_formularios;
delete from public.rodada_etapas;
delete from public.faixas_classificacao where rodada_id is not null and rodada_id not in (select id from public.rodadas where status = 'historica');
delete from public.notificacoes;
delete from public.rodadas where status <> 'historica';

delete from public.diario_comentarios;
delete from public.diario_registros;
delete from public.pdi_comentarios;
delete from public.pdi_tarefas;
delete from public.encontro_combinados;
delete from public.encontro_notas_privadas;
delete from public.encontros;
delete from public.pdi_objetivos;

-- Por último: os próprios deletes acima geram registros de auditoria.
delete from public.auditoria where tabela <> 'pessoas';

drop table if exists public._sim;

commit;
