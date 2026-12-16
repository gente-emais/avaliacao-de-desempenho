-- =====================================================================
-- Fecha as funções do banco para quem não está logado (16/12/2026)
--
-- Por que: o Postgres libera toda função nova para todos (PUBLIC). O script
-- manual/01_permissoes.sql tirou esse acesso só das funções que já existiam;
-- as criadas depois voltaram a ficar abertas ao anon (sem login), entre elas
-- resolver_pessoa_por_nome, que devolvia o CPF completo a partir do nome.
--
-- O que faz:
--   1. Nenhuma função nova nasce aberta para PUBLIC/anon (regra padrão).
--   2. Tira o acesso de PUBLIC e anon de todas as funções atuais.
--   3. Quem está logado continua chamando as funções do sistema
--      (cada uma confere o papel por dentro).
--   4. resolver_pessoa_por_nome e recalcular_resultado_pessoa só rodam por
--      dentro do banco: na importação de pessoas (exclusiva do RH administrador)
--      e no cálculo automático do resultado. Ninguém chama direto pela API.
--   5. resolver_pessoa_por_nome ganha também a trava de RH administrador.
--   6. Funções de gatilho não são chamadas pelo site.
--   7. manter_ativo continua aberta (é a rotina do GitHub Actions; só responde "ok").
-- =====================================================================

-- 1. Regra padrão para as próximas funções
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
alter default privileges for role postgres in schema public grant execute on functions to authenticated;

-- 2 e 3. Funções atuais
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- 4. Só por dentro do banco
revoke execute on function public.resolver_pessoa_por_nome(text, jsonb) from authenticated;
revoke execute on function public.recalcular_resultado_pessoa(uuid, uuid) from authenticated;

-- 5. Trava de RH administrador dentro da função (segunda proteção)
create or replace function public.resolver_pessoa_por_nome(p_nome text, p_linhas jsonb)
 returns table(cpf text, qtd integer)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with c as (
    select lpad(regexp_replace(coalesce(l ->> 'cpf', ''), '\D', '', 'g'), 11, '0') as cpf
      from jsonb_array_elements(p_linhas) l
     where public.normaliza_nome(l ->> 'nome') = public.normaliza_nome(p_nome)
    union
    select p.cpf from public.pessoas p where p.ativo and public.normaliza_nome(p.nome) = public.normaliza_nome(p_nome)
  )
  select case when count(distinct c.cpf) = 1 then min(c.cpf) end, count(distinct c.cpf)::int
    from c where coalesce(btrim(p_nome), '') <> '' and public.eh_admin()
$function$;
revoke execute on function public.resolver_pessoa_por_nome(text, jsonb) from public, anon, authenticated;

-- 6. Gatilhos
revoke execute on function public.tg_resultado_automatico() from authenticated;
revoke execute on function public.tg_auditoria() from authenticated;
revoke execute on function public.tg_resposta_autor() from authenticated;
revoke execute on function public.tg_atualizado_em() from authenticated;

-- 7. Rotina que mantém o Supabase ativo
grant execute on function public.manter_ativo() to anon;
