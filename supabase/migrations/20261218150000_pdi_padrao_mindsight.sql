-- PDI no padrão da Mindsight (validado com o Filipe em 18/12/2026)
-- 1. Cada tarefa (ação) do PDI passa a ter descrição, data de início, data final e status
--    (Não iniciado, Em andamento, Concluído).
-- 2. "Em atraso" não é gravado: o portal calcula (data final já passou e não está concluído),
--    tanto para a tarefa quanto para o objetivo.
-- 3. A coluna "concluida" continua existindo e acompanha o status, para as telas e o backup
--    que já usam essa marcação.

alter table public.pdi_tarefas
  add column if not exists descricao text,
  add column if not exists inicio date,
  add column if not exists fim date,
  add column if not exists status public.status_pdi not null default 'nao_iniciado';

update public.pdi_tarefas set status = case when concluida then 'concluido'::public.status_pdi else 'nao_iniciado'::public.status_pdi end;

alter table public.pdi_tarefas drop constraint if exists pdi_tarefas_descricao_tamanho;
alter table public.pdi_tarefas add constraint pdi_tarefas_descricao_tamanho check (char_length(descricao) <= 4000);
alter table public.pdi_tarefas drop constraint if exists pdi_tarefas_fim_depois;
alter table public.pdi_tarefas add constraint pdi_tarefas_fim_depois check (fim is null or inicio is null or fim >= inicio);

-- Mantém "concluida" e "status" sempre de acordo
create or replace function public.tg_pdi_tarefa_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.concluida is distinct from old.concluida and new.status is not distinct from old.status then
    -- quem marcou só a caixinha (tela antiga)
    new.status := case when new.concluida then 'concluido'::public.status_pdi
                       when old.status = 'concluido' then 'em_andamento'::public.status_pdi
                       else old.status end;
  elsif tg_op = 'INSERT' and new.concluida and new.status = 'nao_iniciado' then
    new.status := 'concluido';
  end if;
  new.concluida := new.status = 'concluido';
  new.concluida_em := case when new.concluida then coalesce(new.concluida_em, now()) else null end;
  return new;
end $$;

drop trigger if exists pdi_tarefa_status on public.pdi_tarefas;
create trigger pdi_tarefa_status before insert or update on public.pdi_tarefas
  for each row execute function public.tg_pdi_tarefa_status();
