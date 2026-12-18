-- Revisão de formulários: cópia em rascunho, trava do que está em uso, conclusão a partir de uma rodada não aberta.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e7', 'rh-rev@teste.local');
insert into public.pessoas (cpf, nome, email, papel, user_id) values ('27182818205', 'RH Revisao', 'rh-rev@teste.local', 'admin_rh', '00000000-0000-0000-0000-0000000000e7');
-- rodada aberta usando o vigente e duas futuras em rascunho
insert into public.rodadas (id, nome, tipo, ano, status) values
  ('00000000-0000-0000-0000-00000000a026', 'Feedback T 2026', 'feedback', 2026, 'aberta'),
  ('00000000-0000-0000-0000-00000000a027', 'Feedback T 2027', 'feedback', 2027, 'rascunho'),
  ('00000000-0000-0000-0000-00000000a028', 'Feedback T 2028', 'feedback', 2028, 'rascunho');
insert into public.rodada_formularios (rodada_id, perfil_id, formulario_id)
select r.id, f.perfil_id, f.id from public.rodadas r, public.formularios f where r.nome like 'Feedback T%' and f.tipo_rodada = 'feedback' and f.ativo;

-- a rodada aberta de 2026 já tem uma avaliação em andamento (não pode receber revisão)
insert into public.pessoas (cpf, nome, ativo) values ('14142135651', 'Avaliado Fb', true);
insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id, status)
select '00000000-0000-0000-0000-00000000a026', f.id, 'gestor', p.id, p.id, 'em_andamento' from public.formularios f, public.pessoas p where f.tipo_rodada = 'feedback' and f.ativo and p.cpf = '14142135651';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e7', false);
set role authenticated;
-- R1: vigente em uso não pode ser editado
do $$ begin
  update public.perguntas set texto = 'mudou' where bloco_id in (select fb.bloco_id from public.formulario_blocos fb join public.formularios f on f.id = fb.formulario_id where f.tipo_rodada = 'feedback' and f.ativo);
  raise notice 'R1 FALHOU: editou';
exception when others then raise notice 'R1 travado ok';
end $$;
select 'R1 ' || case when exists (select 1 from public.perguntas where texto = 'mudou') then 'editou' else 'travado' end;
-- R2: inicia revisão (copia formulários, blocos, perguntas)
select 'R2a rev=' || (public.iniciar_revisao_formularios('feedback') is not null)::text;
select 'R2 forms=' || (select count(*) from public.formularios f join public.formulario_revisoes r on r.id = f.revisao_id where r.situacao = 'rascunho' and r.tipo_rodada = 'feedback')
  || ' perguntas=' || (select count(*) from public.perguntas p join public.formulario_blocos fb on fb.bloco_id = p.bloco_id join public.formularios f on f.id = fb.formulario_id where f.revisao_id is not null and f.tipo_rodada = 'feedback')
  || ' iguais_vigente=' || (select count(*) from public.perguntas p join public.formulario_blocos fb on fb.bloco_id = p.bloco_id join public.formularios f on f.id = fb.formulario_id where f.tipo_rodada = 'feedback' and f.ativo);
-- R3: edita a cópia livremente e inclui pergunta
update public.perguntas set texto = 'Texto revisado' where id = (select min(p.id) from public.perguntas p join public.formulario_blocos fb on fb.bloco_id = p.bloco_id join public.formularios f on f.id = fb.formulario_id where f.revisao_id is not null and f.tipo_rodada = 'feedback');
insert into public.perguntas (bloco_id, ordem, texto, tipo) select fb.bloco_id, 99, 'Pergunta nova da revisão', 'aberta' from public.formulario_blocos fb join public.formularios f on f.id = fb.formulario_id where f.revisao_id is not null and f.tipo_rodada = 'feedback' limit 1;
select 'R3 revisado=' || count(*) filter (where texto = 'Texto revisado') || ' nova=' || count(*) filter (where texto = 'Pergunta nova da revisão') from public.perguntas;
-- R4: não conclui escolhendo rodada já aberta
do $$ begin
  perform public.concluir_revisao_formularios((select id from public.formulario_revisoes where tipo_rodada = 'feedback' and situacao = 'rascunho'), '00000000-0000-0000-0000-00000000a026');
  raise notice 'R4 FALHOU';
exception when others then raise notice 'R4 recusou ok';
end $$;
-- R5: conclui a partir de 2028: 2026 e 2027 ficam com o antigo, 2028 passa para o novo
select 'R5 ' || public.concluir_revisao_formularios((select id from public.formulario_revisoes where tipo_rodada = 'feedback' and situacao = 'rascunho'), '00000000-0000-0000-0000-00000000a028')::text;
select 'R6 ' || string_agg(r.ano || ':v' || f.versao, ' ' order by r.ano) from public.rodada_formularios rf join public.rodadas r on r.id = rf.rodada_id join public.formularios f on f.id = rf.formulario_id where r.nome like 'Feedback T%';
select 'R7 vigente=v' || string_agg(versao::text, ',') from public.formularios where tipo_rodada = 'feedback' and ativo;
-- R8: nova revisão e descarte
select 'R8a ' || (public.iniciar_revisao_formularios('feedback') is not null)::text;
select 'R8 forms=' || count(*) from public.formularios where tipo_rodada = 'feedback';
select public.descartar_revisao_formularios((select id from public.formulario_revisoes where tipo_rodada = 'feedback' and situacao = 'rascunho'));
select 'R9 forms=' || count(*) || ' rascunhos=' || (select count(*) from public.formulario_revisoes where situacao = 'rascunho') from public.formularios where tipo_rodada = 'feedback';
-- R10: rodada aberta sem respostas pode receber a revisão; as avaliações passam para a nova versão
reset role;
insert into public.pessoas (cpf, nome, ativo) values ('31415926590', 'Avaliado Rev', true);
insert into public.rodadas (id, nome, tipo, ano, status) values ('00000000-0000-0000-0000-00000000b026', 'Contr T 2026', 'contratacao', 2026, 'aberta');
insert into public.rodada_formularios (rodada_id, perfil_id, formulario_id) select '00000000-0000-0000-0000-00000000b026', perfil_id, id from public.formularios where tipo_rodada = 'contratacao' and ativo;
insert into public.avaliacoes (rodada_id, formulario_id, grupo, avaliado_id, avaliador_id)
select '00000000-0000-0000-0000-00000000b026', f.id, 'gestor', p.id, p.id from public.formularios f, public.pessoas p where f.tipo_rodada = 'contratacao' and f.ativo and p.cpf = '31415926590';
set role authenticated;
select 'R10a ' || (public.iniciar_revisao_formularios('contratacao') is not null)::text;
select 'R10 ' || public.concluir_revisao_formularios((select id from public.formulario_revisoes where tipo_rodada = 'contratacao' and situacao = 'rascunho'), '00000000-0000-0000-0000-00000000b026')::text;
select 'R11 avaliacao v' || f.versao from public.avaliacoes a join public.formularios f on f.id = a.formulario_id where a.rodada_id = '00000000-0000-0000-0000-00000000b026';
reset role;
