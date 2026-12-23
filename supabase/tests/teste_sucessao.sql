-- Programa de Sucessão: indicação pelo pré-work do gestor, conferência do cargo, funil com validação do RH em ordem.
\set QUIET on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b7', 'rh-suc@teste.local');
insert into public.pessoas (cpf, nome, email, papel, user_id) values ('57721566401', 'RH Sucessao', 'rh-suc@teste.local', 'admin_rh', '00000000-0000-0000-0000-0000000000b7');
insert into public.pessoas (cpf, nome, ativo, cargo, perfil_id) values ('69314718050', 'Gestora Suc', true, 'Coordenador de Suprimentos', (select id from public.perfis where codigo = 'lideranca'));
insert into public.pessoas (cpf, nome, ativo, cargo, perfil_id, gestor_id) values
  ('30102999589', 'Analista Um', true, 'Analista', (select id from public.perfis where codigo = 'tatico'), (select id from public.pessoas where cpf = '69314718050')),
  ('10132500019', 'Analista Dois', true, 'Analista', (select id from public.perfis where codigo = 'tatico'), (select id from public.pessoas where cpf = '69314718050'));
insert into public.rodadas (id, nome, tipo, ano, status) values ('00000000-0000-0000-0000-00000000d041', 'Aval Suc 2041', 'avaliativo', 2041, 'aberta');
insert into public.avaliacoes (id, rodada_id, formulario_id, grupo, avaliado_id, avaliador_id, status)
select ('00000000-0000-0000-0000-0000000e00' || x.n)::uuid, '00000000-0000-0000-0000-00000000d041', f.id, 'gestor', p.id, g.id, 'enviada'
  from (values ('01', '30102999589'), ('02', '10132500019')) x(n, cpf)
  join public.pessoas p on p.cpf = x.cpf join public.pessoas g on g.cpf = '69314718050'
  join public.formularios f on f.codigo like 'avaliativo_tatico%' and f.ativo;
-- Um: Sim + "coordenador de suprimentos" (confere). Dois: Sim + "Analista sênior" (cargo abaixo, não confere)
insert into public.respostas (avaliacao_id, pergunta_id, opcao, texto)
select a.id, p.id, case when p.pergunta_mae_id is null then 'Sim' end,
       case when p.pergunta_mae_id is not null then case when a.id::text like '%01' then 'coordenador de suprimentos' else 'Analista sênior' end end
  from public.avaliacoes a
  join public.formulario_blocos fb on fb.formulario_id = a.formulario_id
  join public.blocos b on b.id = fb.bloco_id and b.tipo = 'prework_gestor'
  join public.perguntas p on p.bloco_id = b.id and (p.texto ilike '%possível par%' or (p.pergunta_mae_id is not null and p.texto ilike '%cargo%'))
 where a.rodada_id = '00000000-0000-0000-0000-00000000d041';
insert into public.cargos_criticos (cargo_norm, cargo, c1, c2, c5) values (public._norm('Coordenador de Suprimentos'), 'COORDENADOR DE SUPRIMENTOS', 15, 15, 20);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b7', false);
set role authenticated;
select 'S1 ' || public.sincronizar_sucessao(2041)::text;
select 'S2 ' || string_agg((x ->> 'nome') || ':' || coalesce(x ->> 'cargo_confere', '-') || ':crit=' || coalesce(x ->> 'cargo_critico', '-'), ' ' order by x ->> 'nome')
  from jsonb_array_elements(public.sucessao_lista(2041)) x;
-- não pula etapa
do $$ begin
  perform public.validar_sucessao((select id from public.sucessao_indicacoes where ano = 2041 and cargo_informado ilike 'coord%'), 'avd', 'aprovado', null);
  raise notice 'S3 FALHOU';
exception when others then raise notice 'S3 ordem ok: %', sqlerrm; end $$;
-- reprovar sem motivo não pode
do $$ begin
  perform public.validar_sucessao((select id from public.sucessao_indicacoes where ano = 2041 and cargo_informado ilike 'anal%'), 'indicacao', 'reprovado', null);
  raise notice 'S4 FALHOU';
exception when others then raise notice 'S4 motivo ok'; end $$;
select 'S5 ' || (public.validar_sucessao((select id from public.sucessao_indicacoes where ano = 2041 and cargo_informado ilike 'coord%'), 'indicacao', 'aprovado', null) -> 'indicacao' ->> 'decisao');
select 'S6 ' || (public.validar_sucessao((select id from public.sucessao_indicacoes where ano = 2041 and cargo_informado ilike 'coord%'), 'avd', 'aprovado', null) ? 'avd')::text;
-- desfazer a indicação com etapa seguinte validada não pode
do $$ begin
  perform public.validar_sucessao((select id from public.sucessao_indicacoes where ano = 2041 and cargo_informado ilike 'coord%'), 'indicacao', null, null);
  raise notice 'S7 FALHOU';
exception when others then raise notice 'S7 desfazer ok'; end $$;
select 'S8 ' || public.importar_teste_sucessao(2041, '[{"nome":"ANALISTA UM","match":60.2,"fit":84.9,"atributos":{"INFLUÊNCIA":82.6}},{"nome":"Fulano Inexistente","match":50,"fit":70}]', true)::text;
select 'S9 ' || string_agg((x ->> 'nome') || ' match=' || coalesce(x ->> 'match', '-'), ' ') from jsonb_array_elements(public.sucessao_lista(2041)) x;
select 'S10 ' || public.importar_cargos_criticos('[{"cargo":"Coordenador de Suprimentos","setor":"SUPRIMENTOS","nivel":"Liderança","c1":15,"c2":15,"c3":0,"c4":15,"c5":0,"c6":15},{"cargo":"Diretor X","c5":20}]', true)::text;
select 'S11 ' || (select soma from public.cargos_criticos where cargo_norm = public._norm('coordenador de suprimentos'));
reset role;
-- sem permissão para quem não é RH
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000000', false);
set role authenticated;
select 'S12 lista vazia para não RH: ' || jsonb_array_length(public.sucessao_lista(2041));
reset role;
