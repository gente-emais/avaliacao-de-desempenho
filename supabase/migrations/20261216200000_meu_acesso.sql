-- Entrada mais rápida: perfil da pessoa, se tem equipe e se tem autoavaliação numa só ida ao banco
-- (antes eram três consultas em sequência a cada abertura do site).
-- Roda com os direitos de quem chama (RLS valem normalmente).
create or replace function public.meu_acesso() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with p as (
    select id, cpf_mascarado, nome, email, email_ficticio, cargo, area, perfil_id, gestor_id, gestor_secundario_id,
           bp_id, papel, acesso_assistido, ativo, data_admissao
      from public.pessoas where user_id = auth.uid() limit 1
  )
  select jsonb_build_object(
    'pessoa', to_jsonb(p),
    'tem_equipe', exists (select 1 from public.pessoas e where e.gestor_id = p.id and e.ativo),
    'tem_autoavaliacao',
      exists (select 1 from public.avaliacoes a join public.rodadas r on r.id = a.rodada_id
               where a.avaliado_id = p.id and a.avaliador_id = p.id and a.grupo = 'auto' and r.tipo = 'avaliativo')
      or exists (select 1 from public.formulario_blocos fb join public.formularios f on f.id = fb.formulario_id
                  where fb.grupo = 'auto' and f.perfil_id = p.perfil_id and f.tipo_rodada = 'avaliativo' and f.ativo))
  from p
$$;
revoke all on function public.meu_acesso() from public, anon;
grant execute on function public.meu_acesso() to authenticated;
