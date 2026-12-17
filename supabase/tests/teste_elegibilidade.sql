-- Elegibilidade: quem entrou depois de 30/06 fica fora do Ciclo Avaliativo e do Feedback, mas entra na Contratação.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'rh-eleg@teste.local');
insert into public.pessoas (cpf, nome, email, papel, user_id)
values ('27182820889', 'RH Elegibilidade', 'rh-eleg@teste.local', 'admin_rh', '00000000-0000-0000-0000-0000000000e1');
insert into public.pessoas (cpf, nome, perfil_id, data_admissao) values
 ('27182818710', 'Gestora Antiga', (select id from public.perfis where codigo = 'lideranca'), '2020-03-01');
insert into public.pessoas (cpf, nome, perfil_id, data_admissao, gestor_id) values
 ('27182821508', 'Antigo do Time', (select id from public.perfis where codigo = 'tatico'), '2023-01-10', (select id from public.pessoas where cpf = '27182818710')),
 ('27182819449', 'Entrou em Julho', (select id from public.perfis where codigo = 'tatico'), '2026-07-01', (select id from public.pessoas where cpf = '27182818710')),
 ('27182822237', 'Entrou em Junho', (select id from public.perfis where codigo = 'tatico'), '2026-06-30', (select id from public.pessoas where cpf = '27182818710'));
-- gestor novo, com time antigo
insert into public.pessoas (cpf, nome, perfil_id, data_admissao) values
 ('27182822903', 'Gestor Novo', (select id from public.perfis where codigo = 'lideranca'), '2026-09-01');
insert into public.pessoas (cpf, nome, perfil_id, data_admissao, gestor_id) values
 ('27182820102', 'Time do Novo', (select id from public.perfis where codigo = 'tatico'), '2021-05-05', (select id from public.pessoas where cpf = '27182822903'));

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
set role authenticated;

select 'E0 previa fora: ' || string_agg(nome, ', ' order by nome) from public.previa_elegibilidade(2026) where motivo is not null;

do $$
declare t public.tipo_rodada; r uuid;
begin
  foreach t in array array['contratacao','avaliativo','feedback']::public.tipo_rodada[] loop
    insert into public.rodadas (nome, tipo, ano, escala_nota_id) values ('Eleg ' || t, t, 2026,
      case when t = 'avaliativo' then (select id from public.escalas where codigo = 'competencia') end) returning id into r;
    insert into public.rodada_etapas (rodada_id, ordem, codigo, nome, inicio, fim) values (r, 1, 'x', 'x', current_date, current_date);
    insert into public.rodada_formularios (rodada_id, perfil_id, formulario_id)
      select r, f.perfil_id, f.id from public.formularios f where f.tipo_rodada = t and f.ativo;
    perform public.abrir_rodada(r);
  end loop;
end $$;

select 'E1 ' || r.tipo || ': fora=' || count(*) filter (where not rp.aprovado and rp.nome in ('Entrou em Julho','Gestor Novo'))
       || ' julho_fora=' || bool_or(rp.nome = 'Entrou em Julho' and not rp.aprovado)::text
       || ' junho_dentro=' || bool_or(rp.nome = 'Entrou em Junho' and rp.aprovado)::text
  from public.rodada_participantes rp join public.rodadas r on r.id = rp.rodada_id
 where r.nome like 'Eleg %' group by r.tipo order by r.tipo;

select 'E2 avaliacoes sobre quem entrou em julho, avaliativo: ' || count(*)
  from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.nome = 'Eleg avaliativo'
 where a.avaliado_id = (select id from public.pessoas where nome = 'Entrou em Julho') or a.avaliador_id = (select id from public.pessoas where nome = 'Entrou em Julho');
select 'E3 contratacao de quem entrou em julho: ' || count(*)
  from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.nome = 'Eleg contratacao'
 where a.avaliado_id = (select id from public.pessoas where nome = 'Entrou em Julho');
select 'E4 time avalia gestor novo (avaliativo): ' || count(*)
  from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.nome = 'Eleg avaliativo'
 where a.grupo = 'lider' and a.avaliado_id = (select id from public.pessoas where nome = 'Gestor Novo');
select 'E5 gestor novo avalia o time (avaliativo): ' || count(*)
  from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.nome = 'Eleg avaliativo'
 where a.grupo = 'gestor' and a.avaliador_id = (select id from public.pessoas where nome = 'Gestor Novo');
select 'E6 motivo: ' || motivo_inelegivel from public.rodada_participantes rp join public.rodadas r on r.id = rp.rodada_id and r.nome = 'Eleg avaliativo'
 where rp.nome = 'Entrou em Julho';

-- RH corrige a admissão de quem entrou em junho para agosto: sai do ciclo, formulários cancelados
reset role;
update public.pessoas set data_admissao = '2026-08-01' where nome = 'Entrou em Junho';
set role authenticated;
select 'E7 ' || (public.atualizar_participante((select id from public.pessoas where nome = 'Entrou em Junho')) ->> 'canceladas') || ' canceladas';
select 'E8 junho agora fora: ' || (not aprovado)::text from public.rodada_participantes rp join public.rodadas r on r.id = rp.rodada_id and r.nome = 'Eleg avaliativo' where rp.nome = 'Entrou em Junho';
select 'E9 pendencias dele: ' || count(*) from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.tipo <> 'contratacao' and r.nome like 'Eleg %'
 where (a.avaliado_id = (select id from public.pessoas where nome = 'Entrou em Junho') or a.avaliador_id = (select id from public.pessoas where nome = 'Entrou em Junho')) and a.status in ('pendente','em_andamento');
-- volta para junho: entra de novo
reset role;
update public.pessoas set data_admissao = '2026-06-15' where nome = 'Entrou em Junho';
set role authenticated;
select 'E10 ' || (public.atualizar_participante((select id from public.pessoas where nome = 'Entrou em Junho')) ->> 'criadas') || ' recriadas';
reset role;
