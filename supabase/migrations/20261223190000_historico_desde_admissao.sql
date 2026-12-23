-- Só valem avaliações a partir da admissão. Na Mindsight o e-mail fica com a pessoa movimentada, então o
-- histórico importado pode trazer avaliações de outra pessoa de antes da admissão. Ciclo de ano Y só vale para
-- quem foi admitido até o fim de Y. Nada é apagado: o que é de antes da admissão vai para tabelas de arquivo
-- (só o RH administrador vê) e pode voltar se for o caso (ex.: recontratação).

create or replace function public._antes_da_admissao(p_pessoa uuid, p_rodada uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select extract(year from p.data_admissao)::int > r.ano
                     from public.pessoas p, public.rodadas r
                    where p.id = p_pessoa and r.id = p_rodada and p.data_admissao is not null), false)
$$;
revoke all on function public._antes_da_admissao(uuid, uuid) from public, anon, authenticated;

create table if not exists public.resultados_arquivados (like public.resultados);
alter table public.resultados_arquivados add column if not exists arquivado_em timestamptz not null default now();
alter table public.resultados_arquivados add column if not exists motivo text not null default 'antes da admissão';
create table if not exists public.historico_respostas_arquivadas (like public.historico_respostas);
alter table public.historico_respostas_arquivadas add column if not exists arquivado_em timestamptz not null default now();
alter table public.historico_respostas_arquivadas add column if not exists motivo text not null default 'antes da admissão';
do $$ declare t text; begin
  foreach t in array array['resultados_arquivados', 'historico_respostas_arquivadas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists admin_tudo on public.%I', t);
    execute format('create policy admin_tudo on public.%I for all to authenticated using (public.eh_admin()) with check (public.eh_admin())', t);
  end loop;
end $$;

-- move o que já existe
with m as (delete from public.resultados x where public._antes_da_admissao(x.pessoa_id, x.rodada_id) returning x.*)
insert into public.resultados_arquivados select m.*, now(), 'antes da admissão' from m;
with m as (delete from public.historico_respostas h where public._antes_da_admissao(h.avaliado_id, h.rodada_id) returning h.*)
insert into public.historico_respostas_arquivadas select m.*, now(), 'antes da admissão' from m;

-- e barra o que vier em importações futuras
create or replace function public._arquiva_resultado_antes_admissao()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public._antes_da_admissao(new.pessoa_id, new.rodada_id) then
    insert into public.resultados_arquivados select (new).*, now(), 'antes da admissão';
    return null;
  end if;
  return new;
end $$;
create or replace function public._arquiva_resposta_antes_admissao()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public._antes_da_admissao(new.avaliado_id, new.rodada_id) then
    insert into public.historico_respostas_arquivadas select (new).*, now(), 'antes da admissão';
    return null;
  end if;
  return new;
end $$;
revoke all on function public._arquiva_resultado_antes_admissao() from public, anon, authenticated;
revoke all on function public._arquiva_resposta_antes_admissao() from public, anon, authenticated;
drop trigger if exists arquiva_antes_admissao on public.resultados;
create trigger arquiva_antes_admissao before insert on public.resultados for each row execute function public._arquiva_resultado_antes_admissao();
drop trigger if exists arquiva_antes_admissao on public.historico_respostas;
create trigger arquiva_antes_admissao before insert on public.historico_respostas for each row execute function public._arquiva_resposta_antes_admissao();
