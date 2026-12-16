-- =====================================================================
-- Primeiro acesso por código (16/12/2026), no mesmo padrão do Portal de Treinamentos.
-- A pessoa digita o CPF, recebe um código no e-mail do cadastro (enviado pelo n8n)
-- e cria a senha. Substitui o link de acesso.
-- =====================================================================

-- Controle de frequência: um código por minuto para cada CPF.
create table if not exists public.codigos_acesso_envios (
  cpf text primary key,
  enviado_em timestamptz not null default now()
);
comment on table public.codigos_acesso_envios is 'Último pedido de código de acesso por CPF (limite de um por minuto). Só a função enviar-codigo lê.';
alter table public.codigos_acesso_envios enable row level security;
revoke all on public.codigos_acesso_envios from anon, authenticated;

-- Configurações que só as funções do servidor leem (endereço e chave do n8n).
-- Os valores são gravados direto no banco, nunca no repositório.
create table if not exists public.configuracao_privada (
  chave text primary key,
  valor text not null,
  atualizado_em timestamptz not null default now()
);
comment on table public.configuracao_privada is 'Endereço e chave do webhook do n8n. Só as funções do servidor leem.';
alter table public.configuracao_privada enable row level security;
revoke all on public.configuracao_privada from anon, authenticated;
