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

## 2. Avisos e lembretes das rodadas (próxima etapa)

O n8n roda todo dia às 8h, consulta o Supabase e envia:

| Gatilho | Quem recebe |
| --- | --- |
| Abertura de etapa | Participantes com login e gestores |
| 7 e 2 dias antes do fim da etapa | Quem tem pendência |
| Prazo vencido | Quem tem pendência e o gestor |
| Operacional Obras com pendência | Só o gestor |
| Contratação sem aceite | Colaborador |
| Feedback registrado | Colaborador |
| Combinado de One a One vencendo | Responsável |
| Resultado liberado | Colaborador e gestor |
| Resumo semanal | RH |

Lembretes pedidos pela tela de Acompanhamento entram na tabela `notificacoes` com status `pendente`;
o fluxo lê essa fila, envia e marca `enviado`. Para pessoas com acesso assistido, o aviso vai ao gestor.
Os fluxos exportados ficam nesta pasta quando forem criados.
