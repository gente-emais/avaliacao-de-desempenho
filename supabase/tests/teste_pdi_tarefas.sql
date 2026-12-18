-- PDI: tarefa com descrição, datas e status; "concluida" acompanha o status; gestor altera a tarefa do liderado.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000d1', 'gestor-pdi@teste.local'),
 ('00000000-0000-0000-0000-0000000000d2', 'colab-pdi@teste.local');
insert into public.pessoas (cpf, nome, email, perfil_id, user_id) values
 ('27182818043', 'Gestor PDI', 'gestor-pdi@teste.local', (select id from public.perfis where codigo = 'lideranca'), '00000000-0000-0000-0000-0000000000d1');
insert into public.pessoas (cpf, nome, email, perfil_id, gestor_id, user_id) values
 ('27182819791', 'Colab PDI', 'colab-pdi@teste.local', (select id from public.perfis where codigo = 'tatico'),
  (select id from public.pessoas where cpf = '27182818043'), '00000000-0000-0000-0000-0000000000d2');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false);
set role authenticated;
insert into public.pdi_objetivos (pessoa_id, ano, tipo, nome, inicio, fim, criado_por)
  select id, 2026, 'desenvolvimento', 'Objetivo T', '2026-01-01', '2026-12-31', id from public.pessoas where nome = 'Colab PDI';
insert into public.pdi_tarefas (objetivo_id, ordem, nome, descricao, inicio, fim, status)
  select id, 1, 'Tarefa A', 'Descrição A', '2026-02-01', '2026-03-01', 'em_andamento' from public.pdi_objetivos where nome = 'Objetivo T';
insert into public.pdi_tarefas (objetivo_id, ordem, nome, concluida)
  select id, 2, 'Tarefa B', true from public.pdi_objetivos where nome = 'Objetivo T';
select 'P1 ' || string_agg(nome || ':' || status || ':' || concluida, ' ' order by ordem) from public.pdi_tarefas;
reset role;

-- gestor conclui a tarefa A pelo status
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
set role authenticated;
update public.pdi_tarefas set status = 'concluido' where nome = 'Tarefa A';
-- tela antiga: desmarca a B pela caixinha
update public.pdi_tarefas set concluida = false where nome = 'Tarefa B';
select 'P2 ' || string_agg(nome || ':' || status || ':' || concluida || ':' || (concluida_em is not null), ' ' order by ordem) from public.pdi_tarefas;
reset role;

do $$ begin
  insert into public.pdi_tarefas (objetivo_id, nome, inicio, fim) select id, 'Datas trocadas', '2026-05-01', '2026-04-01' from public.pdi_objetivos where nome = 'Objetivo T';
  raise notice 'FALHA P3: aceitou fim antes do início';
exception when check_violation then raise notice 'P3 ok: fim antes do início recusado';
end $$;
