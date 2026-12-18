-- Importação com validação: diferenças campo a campo, manter portal, trocar gestor e ajuste das rodadas abertas.
\set QUIET on
\pset format unaligned
\pset tuples_only on
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'rh-imp@teste.local');
insert into public.pessoas (cpf, nome, email, papel, user_id) values ('31415927138', 'RH Importacao', 'rh-imp@teste.local', 'admin_rh', '00000000-0000-0000-0000-0000000000f1');
insert into public.pessoas (cpf, nome, perfil_id, data_admissao) values
 ('31415928290', 'Gestor Antigo Imp', (select id from public.perfis where codigo = 'lideranca'), '2020-01-01'),
 ('31415929343', 'Gestor Novo Imp', (select id from public.perfis where codigo = 'lideranca'), '2020-01-01');
insert into public.pessoas (cpf, nome, cargo, area, perfil_id, data_admissao, gestor_id) values
 ('31415930430', 'Colab Imp', 'Analista', 'Engenharia', (select id from public.perfis where codigo = 'tatico'), '2022-02-02', (select id from public.pessoas where cpf = '31415928290'));

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
set role authenticated;
do $$
declare r uuid;
begin
  insert into public.rodadas (nome, tipo, ano) values ('Imp contratacao', 'contratacao', 2026) returning id into r;
  insert into public.rodada_etapas (rodada_id, ordem, codigo, nome, inicio, fim) values (r, 1, 'x', 'x', current_date, current_date);
  insert into public.rodada_formularios (rodada_id, perfil_id, formulario_id)
    select r, f.perfil_id, f.id from public.formularios f where f.tipo_rodada = 'contratacao' and f.ativo;
  perform public.abrir_rodada(r);
end $$;

-- prévia: planilha muda cargo e área e troca o gestor para o novo
select 'I1 ' || (select string_agg(d ->> 'campo' || '=' || coalesce(d ->> 'portal','') || '>' || coalesce(d ->> 'planilha',''), ' | ')
  from jsonb_array_elements(x -> 'linhas') l, jsonb_array_elements(l -> 'diferencas') d where l ->> 'nome' = 'Colab Imp')
  from public.importar_pessoas('[{"cpf":"31415930430","nome":"Colab Imp","cargo":"Analista Sr","area":"Obras","perfil":"Tático","data_admissao":"2022-02-02","cpf_gestor":"31415929343"}]'::jsonb, 'teste', false) x;

-- gravar mantendo a área do portal e editando o gestor pela tela (gestor_id do novo)
select 'I2 rodadas ajustadas: ' || (x ->> 'rodadas_ajustadas')
  from public.importar_pessoas(('[{"cpf":"31415930430","nome":"Colab Imp","cargo":"Analista Sr","area":"Obras","perfil":"Tático","data_admissao":"2022-02-02","cpf_gestor":"","gestor_nome":"","gestor_id":"' ||
       (select id from public.pessoas where nome = 'Gestor Novo Imp') || '","_manter":["area"]}]')::jsonb, 'teste', true) x;
select 'I3 cargo=' || cargo || ' area=' || area || ' gestor=' || (select nome from public.pessoas g where g.id = p.gestor_id) from public.pessoas p where nome = 'Colab Imp';
select 'I4 avaliacao pendente com: ' || string_agg(g.nome, ',') from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id and r.nome = 'Imp contratacao'
  join public.pessoas g on g.id = a.avaliador_id where a.avaliado_id = (select id from public.pessoas where nome = 'Colab Imp') and a.status = 'pendente';
reset role;
