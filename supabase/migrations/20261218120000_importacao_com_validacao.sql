-- Importação da base com validação: para cada pessoa que já está no portal, a prévia devolve campo a campo
-- o que está no portal e o que vem na planilha. Na tela o RH escolhe, por campo, ficar com a planilha,
-- manter o portal (_manter) ou editar o valor (inclusive o gestor, por gestor_id). Ao gravar, as rodadas
-- abertas de quem mudou são refeitas (atualizar_participante), como na edição pela tela.

create or replace function public._diferencas_importacao(p_imp uuid, p_linha int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('campo', v.campo, 'rotulo', v.rotulo, 'portal', v.portal, 'planilha', v.planilha) order by v.ordem), '[]'::jsonb)
    from public.importacao_staging s
    join public.pessoas p on p.cpf = s.cpf
    cross join lateral (values
      (1, 'nome', 'Nome', p.nome, s.nome),
      (2, 'email', 'E-mail', p.email, s.email),
      (3, 'cargo', 'Cargo', p.cargo, s.cargo),
      (4, 'area', 'Área', p.area, s.area),
      (5, 'data_admissao', 'Data de admissão', to_char(p.data_admissao, 'YYYY-MM-DD'), coalesce(to_char(s.data_admissao, 'YYYY-MM-DD'), to_char(p.data_admissao, 'YYYY-MM-DD'))),
      (6, 'perfil', 'Perfil de avaliação', (select nome from public.perfis where id = p.perfil_id), (select nome from public.perfis where id = s.perfil_id)),
      (7, 'gestor', 'Gestor', (select nome from public.pessoas where id = p.gestor_id), (select nome from public.pessoas where cpf = s.cpf_gestor)),
      (8, 'gestor2', 'Gestor secundário', (select nome from public.pessoas where id = p.gestor_secundario_id), (select nome from public.pessoas where cpf = s.cpf_gestor2)),
      (9, 'acesso_assistido', 'Acesso assistido', case when p.acesso_assistido then 'Sim' else 'Não' end, case when s.acesso_assistido then 'Sim' else 'Não' end)
    ) v(ordem, campo, rotulo, portal, planilha)
   where s.importacao_id = p_imp and s.linha = p_linha and public.eh_admin()
     and v.portal is distinct from v.planilha
$$;
revoke execute on function public._diferencas_importacao(uuid, int) from public, anon;

create or replace function public.importar_pessoas(
  p_linhas jsonb,
  p_arquivo text default null,
  p_confirmar boolean default false,
  p_inativar_ausentes boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  imp uuid;
  lidas int := 0; ok int := 0; rejeitadas int := 0; v_rodadas int := 0; v_p record;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador importa pessoas'; end if;

  insert into public.importacoes (arquivo_nome, criado_por) values (p_arquivo, public.eu()) returning id into imp;

  -- 1. Normaliza cada linha
  insert into public.importacao_staging
    (importacao_id, linha, cpf, nome, email, email_ficticio, cargo, area, perfil_id,
     cpf_gestor, cpf_gestor2, cpf_bp, acesso_assistido, papel, situacao, mensagem, aviso_gestor, data_admissao)
  select imp, n::int, x.cpf, x.nome, x.email,
         x.email is null or x.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
           or x.email ~ '(ficticio|fictício|teste|sememail|naotem|nao_tem|semmail|example\.)',
         x.cargo, x.area, pf.id, coalesce(x.cpf_gestor, gi1.cpf, g1.cpf), coalesce(x.cpf_gestor2, gi2.cpf, g2.cpf), x.cpf_bp,
         x.assistido or coalesce(pf.acesso_assistido, false),
         x.papel, null,
         nullif(concat_ws('; ',
           case when not public.cpf_valido(x.cpf) then 'CPF inválido' end,
           case when coalesce(x.nome, '') = '' then 'Nome em branco' end,
           case when pf.id is null and not x.sem_perfil then 'Perfil não encontrado: ' || coalesce(nullif(x.perfil, ''), '(vazio)') end,
           case when coalesce(x.cpf_gestor, gi1.cpf, g1.cpf) = x.cpf then 'Gestor igual à própria pessoa' end), ''),
         nullif(concat_ws('; ',
           case when x.sem_perfil then 'Sem perfil de avaliação: fica na base, mas não entra nas rodadas' end,
           case when x.cpf_gestor is null and gi1.cpf is null and x.gestor_nome is not null and g1.qtd = 0 then 'Gestor "' || x.gestor_nome || '" não encontrado pelo nome: entra sem gestor' end,
           case when x.cpf_gestor is null and gi1.cpf is null and x.gestor_nome is not null and g1.qtd > 1 then 'Há mais de uma pessoa chamada "' || x.gestor_nome || '": informe o CPF do gestor' end,
           case when x.cpf_gestor2 is null and gi2.cpf is null and x.gestor2_nome is not null and g2.qtd = 0 then 'Gestor secundário "' || x.gestor2_nome || '" não encontrado pelo nome' end,
           case when x.cpf_gestor2 is null and gi2.cpf is null and x.gestor2_nome is not null and g2.qtd > 1 then 'Há mais de uma pessoa chamada "' || x.gestor2_nome || '": informe o CPF do gestor secundário' end), ''),
         x.data_admissao
    from jsonb_array_elements(p_linhas) with ordinality t(l, n)
    cross join lateral (
      select lpad(regexp_replace(coalesce(l ->> 'cpf', ''), '\D', '', 'g'), 11, '0') as cpf,
             nullif(btrim(coalesce(l ->> 'nome', '')), '') as nome,
             nullif(lower(btrim(coalesce(l ->> 'email', ''))), '') as email,
             nullif(btrim(coalesce(l ->> 'cargo', '')), '') as cargo,
             nullif(btrim(coalesce(l ->> 'area', '')), '') as area,
             btrim(coalesce(l ->> 'perfil', '')) as perfil,
             nullif(lpad(regexp_replace(coalesce(l ->> 'cpf_gestor', ''), '\D', '', 'g'), 11, '0'), '00000000000') as cpf_gestor,
             nullif(lpad(regexp_replace(coalesce(l ->> 'cpf_gestor_secundario', ''), '\D', '', 'g'), 11, '0'), '00000000000') as cpf_gestor2,
             nullif(lpad(regexp_replace(coalesce(l ->> 'cpf_bp', ''), '\D', '', 'g'), 11, '0'), '00000000000') as cpf_bp,
             upper(left(btrim(coalesce(l ->> 'acesso_assistido', '')), 1)) = 'S' as assistido,
             nullif(l ->> 'papel', '')::public.papel_acesso as papel,
             case when public.chave_texto(l ->> 'gestor_nome') in ('', 'na', 'naoseaplica', 'nenhum', 'semgestor') then null
                  else btrim(l ->> 'gestor_nome') end as gestor_nome,
             case when public.chave_texto(l ->> 'gestor2_nome') in ('', 'na', 'naoseaplica', 'nenhum', 'semgestor') then null
                  else btrim(l ->> 'gestor2_nome') end as gestor2_nome,
             public.data_planilha(l ->> 'data_admissao') as data_admissao,
             public.chave_texto(l ->> 'perfil') in ('', 'na', 'naoseaplica', 'naoparticipa', 'naoparticipante', 'semperfil', 'presidente') as sem_perfil
    ) x
    left join public.pessoas gi1 on gi1.id::text = nullif(l ->> 'gestor_id', '')
    left join public.pessoas gi2 on gi2.id::text = nullif(l ->> 'gestor2_id', '')
    cross join lateral public.resolver_pessoa_por_nome(x.gestor_nome, p_linhas) g1
    cross join lateral public.resolver_pessoa_por_nome(x.gestor2_nome, p_linhas) g2
    left join public.perfis pf on not x.sem_perfil
          and (public.chave_texto(pf.codigo) = public.chave_texto(x.perfil) or public.chave_texto(pf.nome) = public.chave_texto(x.perfil));
  get diagnostics lidas = row_count;

  -- 1b. Validação na tela: campos em que o RH escolheu manter o que está no portal
  update public.importacao_staging s
     set nome = case when m.c ? 'nome' then p.nome else s.nome end,
         email = case when m.c ? 'email' then p.email else s.email end,
         email_ficticio = case when m.c ? 'email' then p.email_ficticio else s.email_ficticio end,
         cargo = case when m.c ? 'cargo' then p.cargo else s.cargo end,
         area = case when m.c ? 'area' then p.area else s.area end,
         perfil_id = case when m.c ? 'perfil' then p.perfil_id else s.perfil_id end,
         data_admissao = case when m.c ? 'data_admissao' then p.data_admissao else s.data_admissao end,
         acesso_assistido = case when m.c ? 'acesso_assistido' then p.acesso_assistido else s.acesso_assistido end,
         cpf_gestor = case when m.c ? 'gestor' then g.cpf else s.cpf_gestor end,
         cpf_gestor2 = case when m.c ? 'gestor2' then g2.cpf else s.cpf_gestor2 end,
         aviso_gestor = case when m.c ? 'gestor' or m.c ? 'gestor2' then null else s.aviso_gestor end,
         mensagem = case when m.c ? 'perfil'
                         then nullif(regexp_replace(coalesce(s.mensagem, ''), 'Perfil não encontrado: [^;]*(; )?', ''), '')
                         else s.mensagem end
    from (select n::int as linha, l -> '_manter' as c
            from jsonb_array_elements(p_linhas) with ordinality t(l, n)
           where jsonb_typeof(l -> '_manter') = 'array') m
    join public.importacao_staging s2 on s2.importacao_id = imp and s2.linha = m.linha
    join public.pessoas p on p.cpf = s2.cpf
    left join public.pessoas g on g.id = p.gestor_id
    left join public.pessoas g2 on g2.id = p.gestor_secundario_id
   where s.importacao_id = imp and s.linha = m.linha;

  update public.importacao_staging set situacao = 'erro' where importacao_id = imp and mensagem is not null;

  -- 2. CPF repetido e gestor inexistente
  update public.importacao_staging s
     set situacao = 'erro', mensagem = concat_ws('; ', s.mensagem, 'CPF repetido na planilha')
   where s.importacao_id = imp
     and s.cpf in (select cpf from public.importacao_staging where importacao_id = imp group by cpf having count(*) > 1);

  -- Gestor que não está na base nem na planilha não barra a linha: a pessoa entra sem gestor (aviso)
  update public.importacao_staging s
     set mensagem = 'Gestor não encontrado (CPF ***.' || substr(s.cpf_gestor, 4, 3) || '.' || substr(s.cpf_gestor, 7, 3) || '-**): entra sem gestor; inclua o gestor na base e suba de novo'
   where s.importacao_id = imp and s.cpf_gestor is not null and s.situacao is null
     and not exists (select 1 from public.importacao_staging y where y.importacao_id = imp and y.cpf = s.cpf_gestor)
     and not exists (select 1 from public.pessoas p where p.cpf = s.cpf_gestor and p.ativo);

  -- 2b. E-mail repetido (na planilha ou com outra pessoa da base): entra sem e-mail e fica sinalizado
  update public.importacao_staging s
     set aviso_gestor = concat_ws('; ', s.aviso_gestor, 'E-mail ' || s.email || ' já é de outra pessoa: entra sem e-mail; corrija na base'),
         email = null, email_ficticio = true
   where s.importacao_id = imp and s.email is not null and not s.email_ficticio and s.mensagem is null
     and (exists (select 1 from public.importacao_staging o
                   where o.importacao_id = imp and o.cpf <> s.cpf and o.email = s.email and not o.email_ficticio)
          or exists (select 1 from public.pessoas p
                      where p.cpf <> s.cpf and p.email = s.email and not p.email_ficticio and p.ativo));

  -- 3. Novo, alterado ou sem alteração
  update public.importacao_staging s
     set situacao = case
           when p.id is null then 'novo'
           when p.nome is distinct from s.nome or p.email is distinct from s.email or p.cargo is distinct from s.cargo
             or p.area is distinct from s.area or p.perfil_id is distinct from s.perfil_id
             or p.acesso_assistido is distinct from s.acesso_assistido or not p.ativo
             or (s.data_admissao is not null and p.data_admissao is distinct from s.data_admissao)
             or g.cpf is distinct from s.cpf_gestor
             or (select cpf from public.pessoas where id = p.gestor_secundario_id) is distinct from s.cpf_gestor2 then 'alterado'
           else 'sem_alteracao' end
    from public.importacao_staging s2
    left join public.pessoas p on p.cpf = s2.cpf
    left join public.pessoas g on g.id = p.gestor_id
   where s.importacao_id = imp and s2.importacao_id = imp and s2.linha = s.linha and s.situacao is null;

  update public.importacao_staging
     set situacao = 'aviso'
   where importacao_id = imp and situacao in ('novo', 'alterado', 'sem_alteracao') and mensagem like 'Gestor não encontrado%';

  update public.importacao_staging
     set situacao = 'aviso', mensagem = concat_ws('; ', mensagem, aviso_gestor)
   where importacao_id = imp and situacao in ('novo', 'alterado', 'sem_alteracao', 'aviso') and aviso_gestor is not null;

  update public.importacao_staging
     set situacao = 'aviso', mensagem = concat_ws('; ', mensagem, 'E-mail fictício ou vazio: não receberá avisos nem login')
   where importacao_id = imp and situacao in ('novo', 'alterado', 'sem_alteracao', 'aviso')
     and email_ficticio and not acesso_assistido
     and coalesce(aviso_gestor, '') not like '%já é de outra pessoa%';

  -- 4. Relatório
  insert into public.importacao_linhas (importacao_id, linha, dados, situacao, mensagem)
  select imp, s.linha,
         to_jsonb(s) - 'importacao_id' - 'situacao' - 'mensagem' - 'linha' - 'aviso_gestor',
         s.situacao, s.mensagem
    from public.importacao_staging s where s.importacao_id = imp;

  insert into public.importacao_linhas (importacao_id, linha, dados, situacao, mensagem)
  select imp, 0, jsonb_build_object('cpf', p.cpf, 'nome', p.nome), 'inativar', 'Não veio na planilha'
    from public.pessoas p
   where p.ativo and p.papel = 'participante'
     and not exists (select 1 from public.importacao_staging s where s.importacao_id = imp and s.cpf = p.cpf);

  select count(*) into rejeitadas from public.importacao_staging where importacao_id = imp and situacao = 'erro';

  -- 5. Grava
  if p_confirmar then
    insert into public.pessoas (cpf, nome, email, email_ficticio, cargo, area, perfil_id, acesso_assistido, papel, ativo, data_admissao)
    select cpf, nome, email, email_ficticio, cargo, area, perfil_id, acesso_assistido, coalesce(papel, 'participante'), true, data_admissao
      from public.importacao_staging where importacao_id = imp and situacao <> 'erro'
    on conflict (cpf) do update
       set nome = excluded.nome, email = excluded.email, email_ficticio = excluded.email_ficticio,
           cargo = excluded.cargo, area = excluded.area, perfil_id = excluded.perfil_id,
           acesso_assistido = excluded.acesso_assistido, ativo = true,
           data_admissao = coalesce(excluded.data_admissao, public.pessoas.data_admissao),
           papel = case when excluded.papel = 'participante' then public.pessoas.papel else excluded.papel end;
    get diagnostics ok = row_count;

    update public.pessoas p
       set gestor_id = (select id from public.pessoas where cpf = s.cpf_gestor),
           gestor_secundario_id = (select id from public.pessoas where cpf = s.cpf_gestor2),
           bp_id = coalesce((select id from public.pessoas where cpf = s.cpf_bp), p.bp_id)
      from public.importacao_staging s
     where s.importacao_id = imp and s.cpf = p.cpf and s.situacao <> 'erro';

    if p_inativar_ausentes then
      update public.pessoas p set ativo = false
       where p.ativo and p.papel = 'participante'
         and not exists (select 1 from public.importacao_staging s where s.importacao_id = imp and s.cpf = p.cpf);
    end if;

    -- Rodadas abertas: refaz a foto e os formulários de quem já estava nelas (gestor, perfil, admissão...)
    for v_p in
      select distinct p.id
        from public.importacao_staging s
        join public.pessoas p on p.cpf = s.cpf
        join public.rodada_participantes rp on rp.pessoa_id = p.id
        join public.rodadas r on r.id = rp.rodada_id and r.status = 'aberta' and not r.somente_leitura
       where s.importacao_id = imp and s.situacao in ('alterado', 'aviso')
    loop
      v_rodadas := v_rodadas + coalesce((public.atualizar_participante(v_p.id) ->> 'rodadas')::int, 0);
    end loop;

    update public.importacoes set status = 'gravada' where id = imp;
  end if;

  update public.importacoes
     set linhas_lidas = lidas, linhas_gravadas = case when p_confirmar then ok else 0 end, linhas_rejeitadas = rejeitadas
   where id = imp;

  return jsonb_build_object(
    'importacao_id', imp,
    'gravado', p_confirmar,
    'lidas', lidas,
    'rejeitadas', rejeitadas,
    'rodadas_ajustadas', v_rodadas,
    'resumo', (select jsonb_object_agg(situacao, n) from (
                 select situacao, count(*) n from public.importacao_linhas where importacao_id = imp group by situacao) s),
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object(
                 'linha', il.linha, 'situacao', il.situacao, 'mensagem', il.mensagem,
                 'nome', il.dados ->> 'nome', 'cpf', '***.' || substr(il.dados ->> 'cpf', 4, 3) || '.' || substr(il.dados ->> 'cpf', 7, 3) || '-**',
                 'diferencas', public._diferencas_importacao(imp, il.linha))
                 order by case il.situacao when 'erro' then 0 when 'aviso' then 1 when 'inativar' then 2
                                        when 'novo' then 3 when 'alterado' then 4 else 5 end, il.linha), '[]'::jsonb)
                 from public.importacao_linhas il where il.importacao_id = imp and il.situacao <> 'sem_alteracao')
  );
end $$;
