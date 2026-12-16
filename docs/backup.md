# Backup do banco

O projeto está no plano free do Supabase, que não tem backup que dê para restaurar.
Por isso o GitHub Actions faz uma exportação completa (rotina **Backup do banco**, `.github/workflows/backup-banco.yml`):

- **O que vai no arquivo:** funções e permissões (`roles.sql`), estrutura (`schema.sql`) e dados, inclusive os logins (`data.sql`).
- **Proteção:** o arquivo é criptografado com senha (AES-256). O repositório é público; sem a senha o arquivo não abre.
- **Onde fica:** aba **Actions > Backup do banco**, em cada execução, por 90 dias.
- **Registro:** `backups/registro.md` guarda só a data e o tamanho de cada backup.

## Frequência

| Período | Frequência | Como deixar assim |
| --- | --- | --- |
| Durante as rodadas de avaliação | Semanal (domingo, ~3h20) | Padrão. Não precisa fazer nada. |
| Depois que o ciclo avaliativo encerrar | Mensal (1º domingo do mês) | Em **Settings > Secrets and variables > Actions > Variables**, crie `FREQUENCIA_BACKUP` com o valor `mensal`. |

Para voltar ao semanal, troque o valor para `semanal` (ou apague a variável).
Se o projeto for para o plano pago do Supabase, o backup diário dele passa a valer e esta rotina pode ficar mensal, como cópia fora do Supabase.

## Configuração (uma vez)

Em **Settings > Secrets and variables > Actions > Secrets**, crie:

1. `SUPABASE_DB_URL`: no Supabase, botão **Connect** > **Session pooler** > copie a URI e troque `[YOUR-PASSWORD]` pela senha do banco.
   Use o *Session pooler* (não o *Direct connection*), porque o GitHub não alcança a conexão direta.
   Se ninguém souber a senha do banco, gere uma nova em **Project Settings > Database > Reset database password**
   (o sistema não usa essa senha; só este backup).
2. `BACKUP_SENHA`: uma senha longa, criada por vocês. Guarde no cofre de senhas da empresa.
   **Sem ela nenhum backup abre**, e ela não pode ser recuperada.

Depois, em **Actions > Backup do banco > Run workflow**, rode uma vez para testar.

## Como restaurar

1. Baixe o arquivo em **Actions > Backup do banco > (execução escolhida) > Artifacts**.
2. Descompacte o zip do GitHub e abra o backup com a senha:

   ```bash
   gpg -d backup-avaliacao-AAAA-MM-DD.tar.gz.gpg | tar -xz
   ```

3. Num projeto Supabase novo (ou o mesmo, vazio), com a URI do *Session pooler* desse projeto:

   ```bash
   psql \
     --single-transaction \
     --variable ON_ERROR_STOP=1 \
     --file roles.sql \
     --file schema.sql \
     --command 'SET session_replication_role = replica' \
     --file data.sql \
     --dbname "postgresql://..."
   ```

4. Publique de novo as funções de `supabase/functions/` e grave em `configuracao_privada` a URL do n8n
   (ver `n8n/README.md`), caso o projeto seja outro. Se o endereço do projeto mudar, troque também a URL e a
   chave publicável em `.github/workflows/publicar-site.yml` e `manter-supabase-ativo.yml`.
