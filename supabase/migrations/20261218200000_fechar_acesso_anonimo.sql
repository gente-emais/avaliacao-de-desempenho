-- Segurança (18/12/2026): o acesso anônimo (quem não fez login) não tem permissão em nenhuma tabela.
-- 1. Tira do papel anon todas as permissões nas tabelas do schema public, inclusive as tabelas
--    criadas depois da primeira configuração (diário, avisos, modelos de e-mail, diretorias).
-- 2. Tabelas novas já nascem sem permissão para anon.
-- 3. TRUNCATE, TRIGGER e REFERENCES não são usados pelo site: saem também do papel authenticated.
-- 4. As regras do diário de bordo e do combinado do One a One passam a valer só para quem fez login.

do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') loop
    execute format('revoke all on public.%I from anon', t.relname);
    execute format('revoke truncate, trigger, references on public.%I from authenticated', t.relname);
  end loop;
end $$;
revoke all on all sequences in schema public from anon;

alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from authenticated;

alter policy ver on public.diario_registros to authenticated;
alter policy criar on public.diario_registros to authenticated;
alter policy editar on public.diario_registros to authenticated;
alter policy apagar on public.diario_registros to authenticated;
alter policy ver on public.diario_comentarios to authenticated;
alter policy criar on public.diario_comentarios to authenticated;
alter policy apagar on public.diario_comentarios to authenticated;
alter policy ver on public.diario_usos to authenticated;
alter policy criar on public.diario_usos to authenticated;
alter policy liderado_atualiza on public.encontro_combinados to authenticated;
