-- Usada pela rotina "manter-supabase-ativo" do GitHub: um acesso leve ao banco a cada 3 dias
-- para o projeto gratuito do Supabase não pausar por falta de uso. Não lê nem altera dados.
create or replace function public.manter_ativo()
returns text language sql stable set search_path = '' as $$ select 'ok'::text $$;
grant execute on function public.manter_ativo() to anon, authenticated;
