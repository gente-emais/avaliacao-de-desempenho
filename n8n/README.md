# Automações no n8n

O sistema não manda e-mail sozinho: ele registra o que precisa ser avisado e o n8n envia pelo e-mail corporativo.

## 1. Código de primeiro acesso e troca de senha (obrigatório para os colaboradores entrarem)

Mesmo padrão do Portal de Treinamentos. Na tela de entrada, a pessoa clica em *Primeiro acesso ou esqueci a senha*,
digita o CPF e recebe um código de 6 dígitos no e-mail do cadastro. Com o código, ela cria a senha.
O código é gerado no Supabase (função `enviar-codigo`); o n8n só entrega o e-mail.

1. No n8n: **Credentials > New > Header Auth** com o nome `Chave EMAIS Desempenho`.
   - Name: `x-chave-desempenho`
   - Value: a chave gravada no Supabase (peça ao administrador; ela fica na tabela `configuracao_privada`, linha `n8n_codigo_chave`, e nunca vai para este repositório).
2. Importe `fluxo_codigo_de_acesso.json` (**Workflows > Import from file**).
3. No nó **Envia e-mail com o código**, escolha a conta de e-mail (SMTP corporativo) e troque o remetente `TROQUE-PELO-REMETENTE@emais.com`.
4. Ative o fluxo e copie a **Production URL** do nó **Recebe pedido do sistema**.
5. No Supabase, SQL Editor, grave a URL (troque o endereço):

   ```sql
   insert into public.configuracao_privada (chave, valor)
   values ('n8n_codigo_url', 'https://SEU-N8N.app.n8n.cloud/webhook/emais-desempenho-codigo')
   on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();
   ```

Enquanto a URL não estiver gravada, a tela mostra "O envio do código ainda não foi ativado".
O sistema registra cada envio na tabela `notificacoes` (tipo `codigo_acesso`), e cada CPF pode pedir um código por minuto.

## 2. Avisos e lembretes das rodadas (fluxo `fluxo_avisos_das_rodadas.json`)

Roda **todo dia às 8h** (horário de Brasília) e gasta **1 execução por dia** no n8n.

1. Importe `fluxo_avisos_das_rodadas.json`.
2. Nos nós **Busca os avisos do dia** e **Registra o envio**, escolha a credencial **Chave EMAIS Desempenho** (a mesma do código de acesso).
3. No nó **Envia o aviso**, escolha a conta de e-mail (SMTP) e confira o remetente.
4. Ative o fluxo. Para testar na hora, use **Rodar agora (teste)**.

O que acontece em cada execução:
- A função `avisos-do-dia` (Supabase) monta os avisos do dia sem repetir o que já saiu e devolve a fila pronta.
- O n8n envia em lotes de 20, com 1 minuto de pausa entre os lotes (o Outlook limita envios em rajada).
- Cada envio volta para o sistema como enviado ou com erro (tabela `notificacoes`), e o RH vê o histórico em **Configuração > Avisos**.

| Aviso | Quando | Quem recebe |
| --- | --- | --- |
| Etapa aberta | Na manhã seguinte à abertura da etapa (enquanto estiver no prazo) | Quem tem tarefa na etapa |
| Prazo chegando | 7 e 2 dias antes do fim da etapa | Quem ainda tem pendência |
| Prazo vencido | 1 e 8 dias depois do fim da etapa | Quem ainda tem pendência |
| Prazo vencido (gestor) | 1 e 8 dias depois do fim da etapa | Gestor, com a lista da equipe pendente |
| Lembrete do RH | Na manhã seguinte ao clique em *Enviar lembrete* (Acompanhamento) | Pessoa escolhida |

Regras:
- Os avisos **começam desligados**. O RH liga em **Configuração > Avisos**. Com um **e-mail de teste** preenchido,
  todos os avisos vão só para ele, com uma faixa dizendo para quem iriam.
- No Operacional Obras (acesso assistido) não há tarefa da pessoa: a avaliação e o aceite são do gestor, e o aviso vai para ele.
- Pessoa sem e-mail real no cadastro: o aviso fica registrado como *ignorado*.
- O fluxo não guarda no n8n o conteúdo dos envios que deram certo (só os erros), para não espalhar dados das avaliações.
