-- Nota interna: o número da avaliação só serve para classificar na faixa. Colaborador e gestor recebem só a faixa
-- (inclusive pela API). O RH administrador continua vendo o número, nas telas de RH e nas exportações.

-- 1) faixa da autoavaliação gravada junto do resultado (antes era calculada na tela a partir do número)
alter table public.resultados add column if not exists faixa_autoavaliacao text;
alter table public.resultados_arquivados add column if not exists faixa_autoavaliacao text;

create or replace function public._faixa_de(p_rodada uuid, p_nota numeric)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select f.nome from public.faixas_classificacao f where f.rodada_id = p_rodada and round(p_nota, 2) between f.minimo and f.maximo order by f.ordem limit 1),
    (select f.nome from public.faixas_classificacao f where f.rodada_id is null and round(p_nota, 2) between f.minimo and f.maximo order by f.ordem limit 1))
$$;
revoke all on function public._faixa_de(uuid, numeric) from public, anon, authenticated;

create or replace function public._resultado_faixa_auto()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.faixa_autoavaliacao := case when new.nota_autoavaliacao is null then null else public._faixa_de(new.rodada_id, new.nota_autoavaliacao) end;
  return new;
end $$;
revoke all on function public._resultado_faixa_auto() from public, anon, authenticated;
drop trigger if exists resultado_faixa_auto on public.resultados;
create trigger resultado_faixa_auto before insert or update of nota_autoavaliacao, rodada_id on public.resultados
  for each row execute function public._resultado_faixa_auto();
update public.resultados set faixa_autoavaliacao = public._faixa_de(rodada_id, nota_autoavaliacao) where nota_autoavaliacao is not null;

-- arquivo por admissão: grava por nome de coluna (a tabela de arquivo tem colunas a mais no fim)
create or replace function public._arquiva_resultado_antes_admissao()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public._antes_da_admissao(new.pessoa_id, new.rodada_id) then
    insert into public.resultados_arquivados
    select (jsonb_populate_record(null::public.resultados_arquivados, to_jsonb(new) || jsonb_build_object('arquivado_em', now(), 'motivo', 'antes da admissão'))).*;
    return null;
  end if;
  return new;
end $$;
create or replace function public._arquiva_resposta_antes_admissao()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public._antes_da_admissao(new.avaliado_id, new.rodada_id) then
    insert into public.historico_respostas_arquivadas
    select (jsonb_populate_record(null::public.historico_respostas_arquivadas, to_jsonb(new) || jsonb_build_object('arquivado_em', now(), 'motivo', 'antes da admissão'))).*;
    return null;
  end if;
  return new;
end $$;
-- a faixa da autoavaliação é preenchida antes do arquivo decidir (ordem alfabética dos gatilhos)
drop trigger if exists arquiva_antes_admissao on public.resultados;
create trigger zz_arquiva_antes_admissao before insert on public.resultados for each row execute function public._arquiva_resultado_antes_admissao();

-- 2) colunas de número fora do alcance de quem não é RH (a regra vale também para quem chama a API direto)
revoke select on public.resultados from authenticated;
grant select (id, rodada_id, pessoa_id, faixa_id, faixa_nome, faixa_autoavaliacao, calculado_em) on public.resultados to authenticated;
revoke select on public.revisoes from authenticated;
grant select (id, avaliacao_id, revisor_id, comentario, criado_em) on public.revisoes to authenticated;

-- 3) RH administrador: resultados com número (telas de RH e exportação)
create or replace function public.resultados_com_nota(p_rodada uuid default null, p_pessoa uuid default null)
returns table (rodada_id uuid, pessoa_id uuid, nota_calculada numeric, nota_final numeric, nota_autoavaliacao numeric,
               faixa_nome text, faixa_autoavaliacao text, calculado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Apenas o RH administrador vê a nota em número'; end if;
  if p_rodada is null and p_pessoa is null then raise exception 'Informe a rodada ou a pessoa'; end if;
  return query select x.rodada_id, x.pessoa_id, x.nota_calculada, x.nota_final, x.nota_autoavaliacao, x.faixa_nome, x.faixa_autoavaliacao, x.calculado_em
    from public.resultados x
   where (p_rodada is null or x.rodada_id = p_rodada) and (p_pessoa is null or x.pessoa_id = p_pessoa);
end $$;
revoke all on function public.resultados_com_nota(uuid, uuid) from public, anon;
grant execute on function public.resultados_com_nota(uuid, uuid) to authenticated;

-- 4) média de uma avaliação: a função segue em uso pelos cálculos internos (revisão e resultado), mas deixa de
-- ser chamada direto por usuários; a revisão do gestor acima recebe só a faixa
revoke execute on function public.nota_da_avaliacao(uuid, boolean) from public, anon, authenticated;

create or replace function public.faixa_da_avaliacao(p_avaliacao uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when public.pode_ver_avaliacao(p_avaliacao) or public.pode_editar_avaliacao(p_avaliacao) then (
    select public._faixa_de(a.rodada_id, (
      select round(avg(r.valor), 2)
        from public.formulario_blocos fb
        join public.blocos b on b.id = fb.bloco_id
        join public.perguntas p on p.bloco_id = b.id and p.tipo = 'escala' and p.ativa
        join public.respostas r on r.avaliacao_id = a.id and r.pergunta_id = p.id and r.valor is not null
       where fb.formulario_id = a.formulario_id and fb.grupo = a.grupo and fb.entra_na_nota))
      from public.avaliacoes a where a.id = p_avaliacao
  ) end
$$;
revoke all on function public.faixa_da_avaliacao(uuid) from public, anon;
grant execute on function public.faixa_da_avaliacao(uuid) to authenticated;

-- 5) revisão do gestor acima: devolve a faixa, não o número
create or replace function public.revisar_avaliacao(p_avaliacao uuid, p_nota_ajustada numeric default null, p_comentario text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.avaliacoes;
  original numeric;
  final numeric;
begin
  select * into a from public.avaliacoes where id = p_avaliacao;
  if a.id is null or a.grupo <> 'gestor' or a.status <> 'enviada' then
    raise exception 'Avaliação não está aguardando revisão';
  end if;
  if not exists (select 1 from public.pessoas g where g.id = a.avaliador_id and g.gestor_id = public.eu()) then
    raise exception 'Só o gestor acima pode revisar';
  end if;
  original := public.nota_da_avaliacao(p_avaliacao);
  if p_nota_ajustada is not null and (p_nota_ajustada < 0 or p_nota_ajustada > 4) then
    raise exception 'Nota fora da escala (0 a 4)';
  end if;
  final := coalesce(round(p_nota_ajustada, 2), original);
  insert into public.revisoes (avaliacao_id, revisor_id, nota_original, nota_ajustada, comentario)
  values (p_avaliacao, public.eu(), original, final, p_comentario);
  update public.avaliacoes set status = 'concluida', concluida_em = now() where id = p_avaliacao;
  return jsonb_build_object('ok', true, 'faixa_original', public._faixa_de(a.rodada_id, original), 'faixa_final', public._faixa_de(a.rodada_id, final));
end $$;
