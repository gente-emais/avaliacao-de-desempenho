# EMAIS Desempenho

Sistema próprio de gestão de desempenho da EMAIS Urbanismo, que substitui o módulo de Desempenho da Mindsight.
Cobre Contratação de Desempenho, Ciclo Avaliativo, Ciclo de Feedback, PDI e One a One.

| Pasta | O que tem |
| --- | --- |
| `app/` | Site (React + Vite) com as telas de RH, gestor e colaborador |
| `supabase/migrations/` | Banco: tabelas, regras de acesso (RLS), funções e os 10 formulários |
| `supabase/functions/` | Funções de servidor: criação de logins, código de primeiro acesso e avisos do dia |
| `supabase/manual/` | Script de permissões para rodar uma vez no SQL Editor |
| `supabase/seed/` | Gerador da biblioteca de perguntas (edite aqui, não no SQL) |
| `supabase/tests/` | Teste de ponta a ponta com dados fictícios (Postgres local) |
| `n8n/` | Como configurar os e-mails |
| `docs/` | Regras e decisões; `docs/backup.md` explica o backup feito pelo RH administrador |

## Como colocar no ar

1. **Permissões:** rode `supabase/manual/01_permissoes.sql` no SQL Editor do Supabase.
2. **Código de acesso:** importe o fluxo do n8n e grave a URL dele no Supabase (ver `n8n/README.md`).
3. **Site:** publicado no **GitHub Pages** pela rotina `.github/workflows/publicar-site.yml`
   (cada push em `app/` no `main` publica sozinho). Endereço: https://gente-emais.github.io/avaliacao-de-desempenho/
   - O repositório precisa ser público para o GitHub Pages funcionar no plano gratuito.
   - Em Settings > Pages: *Deploy from a branch*, ramo `gh-pages`, pasta `/ (root)`.
4. **Supabase > Authentication > URL Configuration:** coloque o endereço do site em *Site URL*.
5. **Administradores do RH:** o papel `admin_rh` é dado na base de colaboradores por quem já é administrador. A tela de criar o primeiro administrador foi retirada em 18/12/2026 por segurança.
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
Senha com pelo menos 10 caracteres, letras e números. Um código por minuto e até 5 por dia para cada CPF, e no máximo 60 códigos por hora no total; o código vale 10 minutos e a tela responde igual para qualquer CPF. O cadastro aberto de contas no Supabase fica desligado: o login só nasce pela função `enviar-codigo`.
O Operacional Obras não tem login: o gestor preenche por ele.

## Testes

Com um Postgres local: `psql -f supabase/tests/stub_supabase.sql`, depois as migrações em ordem e
`supabase/tests/teste_fluxo.sql`. O teste usa só dados fictícios e cobre importação, abertura de rodada,
autoavaliação, trava de texto, revisão do gestor acima, cálculo de faixa, liberação, aceite e privacidade do One a One.
