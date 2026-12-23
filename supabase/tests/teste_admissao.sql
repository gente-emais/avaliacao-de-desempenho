-- Histórico só a partir da admissão
insert into public.pessoas (cpf, nome, ativo, data_admissao) values ('33457429421', 'Admitida 2024', true, '2023-08-15');
insert into public.rodadas (id, nome, tipo, ano, status) values ('00000000-0000-0000-0000-00000000ad23', 'Hist 2023', 'avaliativo', 2023, 'historica'),
  ('00000000-0000-0000-0000-00000000ad24', 'Hist 2024', 'avaliativo', 2024, 'historica');
insert into public.resultados (rodada_id, pessoa_id, nota_final, faixa_nome) select r, (select id from public.pessoas where cpf = '33457429421'), 3.9, 'Consolidado'
  from unnest(array['00000000-0000-0000-0000-00000000ad23', '00000000-0000-0000-0000-00000000ad24']::uuid[]) r;
select 'AD1 ' || (select count(*) from public.resultados where pessoa_id = (select id from public.pessoas where cpf = '33457429421'))::text || ' em resultados, '
  || (select count(*) from public.resultados_arquivados where pessoa_id = (select id from public.pessoas where cpf = '33457429421'))::text || ' arquivado';
-- Nota interna: quem não é RH não lê o número
reset role;
select 'NI1 faixa auto preenchida: ' || count(*) from public.resultados where nota_autoavaliacao is not null and faixa_autoavaliacao is null;
set role authenticated;
do $$ begin
  perform nota_final from public.resultados limit 1;
  raise notice 'NI2 FALHOU: leu nota_final';
exception when insufficient_privilege then raise notice 'NI2 ok: nota_final bloqueada'; end $$;
select 'NI3 faixa ok: ' || count(*) from (select faixa_nome from public.resultados) x;
reset role;
