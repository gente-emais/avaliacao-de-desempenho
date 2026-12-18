-- O papel BP do RH saiu do sistema: o acesso fica só Participante ou RH administrador.
-- O acesso de gestor continua automático (ter liderados ativos no organograma).
-- Ninguém usava o papel nem o campo bp_id; a trava impede que volte por cadastro ou importação.
update public.pessoas set papel = 'participante' where papel = 'bp_rh';
update public.pessoas set bp_id = null where bp_id is not null;
alter table public.pessoas drop constraint if exists pessoas_sem_bp_rh;
alter table public.pessoas add constraint pessoas_sem_bp_rh check (papel <> 'bp_rh');
