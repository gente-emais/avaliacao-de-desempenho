-- Supabase bloqueia UPDATE sem WHERE (safeupdate): calcula pessoa_id já na criação da tabela temporária
create or replace function public.importar_teste_sucessao(p_ano int, p_linhas jsonb, p_gravar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador'; end if;
  drop table if exists _t;
  create temp table _t on commit drop as
  select x.*, case when cardinality(x.ids) = 1 or x.ativos = 1 then x.ids[1] end as pessoa_id
    from (
      select l.nome, (l.match)::numeric as match, (l.fit)::numeric as fit, coalesce(l.atributos, '{}'::jsonb) as atributos,
             (select array_agg(p.id order by p.ativo desc) from public.pessoas p where public._norm(p.nome) = public._norm(l.nome)) as ids,
             (select count(*) filter (where p.ativo) from public.pessoas p where public._norm(p.nome) = public._norm(l.nome)) as ativos
        from jsonb_to_recordset(p_linhas) as l(nome text, match numeric, fit numeric, atributos jsonb)
       where public._norm(l.nome) is not null
    ) x;

  v := jsonb_build_object(
    'linhas', (select count(*) from _t),
    'encontrados', coalesce((select jsonb_agg(jsonb_build_object('nome', p.nome, 'match', t.match, 'fit', t.fit,
        'antes_match', st.match, 'antes_fit', st.fit, 'indicado', exists (select 1 from public.sucessao_indicacoes s where s.ano = p_ano and s.pessoa_id = p.id)) order by p.nome)
        from _t t join public.pessoas p on p.id = t.pessoa_id left join public.sucessao_testes st on st.ano = p_ano and st.pessoa_id = t.pessoa_id), '[]'),
    'nao_encontrados', coalesce((select jsonb_agg(t.nome order by t.nome) from _t t where t.pessoa_id is null and coalesce(cardinality(t.ids), 0) = 0), '[]'),
    'ambiguos', coalesce((select jsonb_agg(t.nome order by t.nome) from _t t where t.pessoa_id is null and cardinality(t.ids) > 1), '[]'));

  if p_gravar then
    insert into public.sucessao_testes (ano, pessoa_id, match, fit, atributos, origem, atualizado_por)
    select distinct on (pessoa_id) p_ano, pessoa_id, match, fit, atributos, 'importacao', public.eu() from _t where pessoa_id is not null
    on conflict (ano, pessoa_id) do update set match = excluded.match, fit = excluded.fit, atributos = excluded.atributos,
       origem = 'importacao', atualizado_em = now(), atualizado_por = excluded.atualizado_por;
    v := v || jsonb_build_object('gravado', true);
  end if;
  return v;
end $$;

