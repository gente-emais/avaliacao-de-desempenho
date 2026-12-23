-- Indicados importados de planilha (ciclo vindo da Mindsight)
-- usa o cenário de teste_sucessao.sql (rodar depois dele)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b7', false);
select 'I1 ' || (public.importar_indicados_sucessao(2025, '[{"nome":"analista um","gestor":"Gestora Suc","cargo_gestor":"COORDENADOR TESTE","area":"OPS"},{"nome":"Fulano Inexistente","gestor":"x"}]'::jsonb, false))::text;
select 'I2 ' || (public.importar_indicados_sucessao(2025, '[{"nome":"analista um","gestor":"Gestora Suc","cargo_gestor":"COORDENADOR TESTE","area":"OPS"},{"nome":"Fulano Inexistente","gestor":"x"}]'::jsonb, true))::text;
select 'I3 ' || (public.importar_indicados_sucessao(2025, '[{"nome":"analista um","gestor":"Gestora Suc"}]'::jsonb, true) ->> 'incluidos');
select 'I4 ' || (select string_agg(x->>'nome' || ' origem=' || (x->>'origem') || ' confere=' || coalesce(x->>'cargo_confere','null') || ' alvo=' || coalesce(x->>'cargo_alvo','-') || ' gestor_inf=' || coalesce(x->>'gestor_informado','-'), '; ') from jsonb_array_elements(public.sucessao_lista(2025)) x);
