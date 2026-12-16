-- Regras dos campos (migração 20261216190000). Roda depois de teste_fluxo.sql.
\pset format unaligned
\pset tuples_only on

do $$
declare
  mari uuid := (select id from public.pessoas where nome = 'Mariana Analista');
  rafa uuid := (select id from public.pessoas where nome = 'Rafael Coordenador');
  enc uuid;
begin
  -- 1. Diário sem link
  if exists (select 1 from information_schema.columns where table_name = 'diario_registros' and column_name = 'link') then
    raise notice 'R1 FALHA: coluna link ainda existe';
  else raise notice 'R1 ok: diário sem link'; end if;

  -- 2. CPF com dígito errado
  begin
    insert into public.pessoas (cpf, nome) values ('12345678900', 'CPF errado');
    raise notice 'R2 FALHA: aceitou CPF com dígito errado';
  exception when check_violation then raise notice 'R2 ok: CPF com dígito errado bloqueado';
  end;

  -- 4. Texto acima de 4.000
  begin
    insert into public.diario_registros (pessoa_id, titulo, descricao, tipo, data)
    values (mari, 'Teste', repeat('a', 4001), 'entrega', current_date);
    raise notice 'R4 FALHA: aceitou 4.001 caracteres';
  exception when check_violation then raise notice 'R4 ok: 4.001 caracteres bloqueado';
  end;
  insert into public.diario_registros (pessoa_id, titulo, descricao, tipo, data)
  values (mari, 'Teste', repeat('a', 4000), 'entrega', current_date);
  raise notice 'R4b ok: 4.000 caracteres aceito';

  -- 5. Datas e carga
  insert into public.encontros (gestor_id, liderado_id, data) values (rafa, mari, current_date) returning id into enc;
  begin
    update public.encontros set proximo_encontro = current_date - 1 where id = enc;
    raise notice 'R5a FALHA: próximo encontro antes do encontro';
  exception when check_violation then raise notice 'R5a ok: próximo encontro antes do encontro bloqueado';
  end;
  begin
    insert into public.encontro_combinados (encontro_id, acao, responsavel_id, prazo) values (enc, 'Ação', mari, current_date - 1);
    raise notice 'R5b FALHA: prazo no passado';
  exception when check_violation then raise notice 'R5b ok: prazo no passado bloqueado';
  end;
  insert into public.encontro_combinados (encontro_id, acao, responsavel_id, prazo) values (enc, 'Ação', mari, current_date);
  raise notice 'R5c ok: prazo hoje aceito';
  begin
    insert into public.pdi_objetivos (pessoa_id, criado_por, ano, tipo, nome, inicio, fim, carga_horaria) values (mari, mari, 2026, 'desenvolvimento', 'Curso', current_date, current_date, -1);
    raise notice 'R5d FALHA: carga negativa';
  exception when check_violation then raise notice 'R5d ok: carga negativa bloqueada';
  end;

  -- 6. E-mail
  update public.pessoas set email = '  Mariana@Emais.com ', email_ficticio = false where id = mari;
  raise notice 'R6a e-mail normalizado: %', (select email from public.pessoas where id = mari);
  begin
    update public.pessoas set email = 'mariana@emais.com', email_ficticio = false where id = rafa;
    raise notice 'R6b FALHA: aceitou e-mail repetido';
  exception when unique_violation then raise notice 'R6b ok: %', sqlerrm;
  end;
  begin
    update public.pessoas set email = 'sem arroba', email_ficticio = false where id = rafa;
    raise notice 'R6c FALHA: aceitou e-mail inválido';
  exception when check_violation then raise notice 'R6c ok: e-mail inválido bloqueado';
  end;
  update public.pessoas set nome = nome where id = mari;
  raise notice 'R6d ok: editar outra coisa não esbarra no e-mail';
end $$;

-- 6e. Importação com e-mail repetido na planilha: entra sem e-mail, como aviso
select pg_temp.como('00000000-0000-0000-0000-000000000001');
select 'R6e importação: ' || (r ->> 'rejeitadas') || ' rejeitadas; ' || coalesce((select string_agg(x #>> '{}', ' | ') from jsonb_path_query(r, 'strict $.**.mensagem') x where x #>> '{}' like '%outra pessoa%'), 'NENHUM AVISO')
from public.importar_pessoas($$[
 {"cpf":"75749118606","nome":"Novo A","email":"dup@emais.com","perfil":"tatico"},
 {"cpf":"25276018987","nome":"Novo B","email":"dup@emais.com","perfil":"tatico"}
]$$::jsonb, 'x.xlsx', false) r;
reset role;
