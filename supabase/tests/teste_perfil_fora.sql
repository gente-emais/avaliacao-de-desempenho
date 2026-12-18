-- Perfil fora de um ciclo: Operacional Obras não entra no Ciclo Avaliativo; voltar a participar recria os formulários.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a9', 'rh-perfil@teste.local');
insert into public.pessoas (cpf, nome, email, papel, user_id) values ('17320508052', 'RH Perfil', 'rh-perfil@teste.local', 'admin_rh', '00000000-0000-0000-0000-0000000000a9');
insert into public.pessoas (cpf, nome, ativo, perfil_id, data_admissao) values ('22360679767', 'Gestor Obra', true, (select id from public.perfis where codigo = 'lideranca'), '2020-01-01');
insert into public.pessoas (cpf, nome, ativo, perfil_id, gestor_id, data_admissao)
  values ('26457513182', 'Operador Obra', true, (select id from public.perfis where codigo = 'operacional_obras'), (select id from public.pessoas where cpf = '22360679767'), '2020-01-01');
update public.perfis set fora_dos_ciclos = array['avaliativo']::public.tipo_rodada[] where codigo = 'operacional_obras';
insert into public.rodadas (id, nome, tipo, ano) values ('00000000-0000-0000-0000-00000000c031', 'Aval Perfil 2031', 'avaliativo', 2031);
insert into public.rodada_etapas (rodada_id, ordem, codigo, nome, inicio, fim) values ('00000000-0000-0000-0000-00000000c031', 1, 'autoavaliacao', 'Auto', '2031-01-01', '2031-02-01');
insert into public.rodada_formularios (rodada_id, perfil_id, formulario_id) select '00000000-0000-0000-0000-00000000c031', perfil_id, id from public.formularios where tipo_rodada = 'avaliativo' and ativo;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a9', false);
set role authenticated;
select 'F0 ' || (public.abrir_rodada('00000000-0000-0000-0000-00000000c031') ->> 'ok');
reset role;
select 'F1 ' || rp.aprovado || ' | ' || coalesce(rp.motivo_inelegivel, '-') || ' | avaliacoes ' || (select count(*) from public.avaliacoes a where a.rodada_id = rp.rodada_id and a.avaliado_id = rp.pessoa_id and a.status <> 'cancelada')
  from public.rodada_participantes rp join public.pessoas p on p.id = rp.pessoa_id where rp.rodada_id = '00000000-0000-0000-0000-00000000c031' and p.cpf = '26457513182';
set role authenticated;
select 'F2 ' || (public.definir_participacao_perfil((select id from public.perfis where codigo = 'operacional_obras'), 'avaliativo', true) ->> 'pessoas_ajustadas');
reset role;
select 'F3 ' || rp.aprovado || ' | avaliacoes ' || (select count(*) from public.avaliacoes a where a.rodada_id = rp.rodada_id and a.avaliado_id = rp.pessoa_id and a.status <> 'cancelada')
  || ' | fora: ' || (select array_to_string(fora_dos_ciclos, ',') from public.perfis where codigo = 'operacional_obras')
  from public.rodada_participantes rp join public.pessoas p on p.id = rp.pessoa_id where rp.rodada_id = '00000000-0000-0000-0000-00000000c031' and p.cpf = '26457513182';
