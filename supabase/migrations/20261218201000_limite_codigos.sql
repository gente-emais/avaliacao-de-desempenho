-- Tetos do código de acesso (18/12/2026): além de um por minuto, no máximo 5 pedidos por dia
-- para cada CPF (conta para qualquer CPF, exista ou não, para não revelar quem tem acesso).
-- O teto geral de 60 códigos por hora é contado na função enviar-codigo pela tabela notificacoes.
alter table public.codigos_acesso_envios
  add column if not exists dia date,
  add column if not exists pedidos_dia int not null default 0;
comment on table public.codigos_acesso_envios is 'Pedidos de código de acesso por CPF: último pedido (um por minuto) e quantos no dia (até 5). Só a função enviar-codigo lê.';
create index if not exists notificacoes_codigo_criado on public.notificacoes (criado_em) where tipo = 'codigo_acesso';
