# EMAIS Desempenho

Sistema próprio de gestão de desempenho da EMAIS Urbanismo, que substitui o módulo de Desempenho da Mindsight.
Cobre Contratação de Desempenho, Ciclo Avaliativo, Ciclo de Feedback, PDI e One a One.

| Pasta | O que tem |
| --- | --- |
| `app/` | Site (React + Vite) com as telas de RH, gestor e colaborador |
| `supabase/migrations/` | Banco: tabelas, regras de acesso (RLS), funções e os 10 formulários |
| `supabase/functions/` | Funções de servidor: primeiro administrador, criação de logins, código de primeiro acesso |
| `supabase/manual/` | Script de permissões para rodar uma vez no SQL Editor |
| `supabase/seed/` | Gerador da biblioteca de perguntas (edite aqui, não no SQL) |
| `supabase/tests/` | Teste de ponta a ponta com dados fictícios (Postgres local) |
| `n8n/` | Como configurar os e-mails |
| `docs/` | Regras e decisões; `docs/backup.md` explica o backup feito pelo RH administrador |

## Como colocar no ar

1. **Permissões:** rode `supabase/manual/01_permissoes.sql` no SQL Editor do Supabase.
2. **Código de acesso:** importe o fluxo do n8n e grave a URL dele no Supabase (ver `n8n/README.md`).
3. **Site:** publicado na **Vercel** (projeto `avd-emais`, time AVD Emais), ligado a este repositório.
   Cada push no `main` publica sozinho. Endereço: https://avd-emais.vercel.app
   - Diretório raiz: `app` · Comando: `npm run build` · Saída: `dist` · Rotas da SPA em `app/vercel.json`
   - Variáveis na Vercel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` e `VITE_BASE=/`
4. **Supabase > Authentication > URL Configuration:** coloque o endereço do site em *Site URL*.
5. **Primeiro administrador:** abra `https://SEU-SITE/configurar` e crie o seu login de RH (só funciona uma vez).
6. **Pessoas:** em *Base de colaboradores*, baixe a planilha modelo, suba a base, confira e grave.
   Depois comunique as pessoas: cada uma entra em *Primeiro acesso ou esqueci a senha*, digita o CPF,
   recebe um código no e-mail do cadastro e cria a senha (o login é criado nessa hora, se ainda não existir).
7. **Rodada:** em *Rodadas*, escolha o tipo, informe as datas e clique em *Abrir rodada*.

## Rodar no computador

```bash
cd app
cp .env.example .env   # preencha URL e chave publicável
npm install
npm run dev
```

## Como funciona o login

O colaborador entra com **CPF e senha**. No Supabase Auth o login técnico é `<cpf>@login.emais.app`
(esse endereço nunca recebe mensagens). Para criar ou trocar a senha, a pessoa clica em *Primeiro acesso ou esqueci a senha*,
digita o CPF e recebe um **código de 6 dígitos no e-mail do cadastro** (gerado pela função `enviar-codigo`, entregue pelo n8n).
Senha com pelo menos 10 caracteres, letras e números. Um código por minuto por CPF; a tela responde igual para qualquer CPF.
O Operacional Obras não tem login: o gestor preenche por ele.

## Testes

Com um Postgres local: `psql -f supabase/tests/stub_supabase.sql`, depois as migrações em ordem e
`supabase/tests/teste_fluxo.sql`. O teste usa só dados fictícios e cobre importação, abertura de rodada,
autoavaliação, trava de texto, revisão do gestor acima, cálculo de faixa, liberação, aceite e privacidade do One a One.
