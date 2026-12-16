# Backup das avaliações e da base de colaboradores

O projeto está no plano free do Supabase, que não tem backup que dê para restaurar.
O backup é feito pelo **RH administrador**, em **Configuração > Backup > Baixar backup**.

## Frequência combinada

| Período | Frequência |
| --- | --- |
| Enquanto houver rodada aberta | Uma vez por semana |
| Depois que o ciclo avaliativo encerrar | Uma vez por mês |

A tela mostra quando foi o último backup e quem baixou. No Painel estratégico, o RH administrador vê um aviso
quando o último backup passa de 7 dias (ou se nunca foi feito). Se o projeto for para o plano pago do Supabase,
o backup diário dele passa a valer e este botão vira uma cópia extra, fora do Supabase.

## O que tem na planilha

Gerada pela função `exportar_backup` (só RH administrador; cada download fica registrado em `backups_registro`).
Cada aba tem um cartão explicativo no topo dizendo o que ela tem e de onde vêm os dados.

| Aba | Conteúdo |
| --- | --- |
| Leia-me | Data, quem gerou, o que tem em cada aba, legenda de cores e como restaurar |
| Colaboradores | Base completa (ativos e inativos), no formato da planilha de importação |
| Rodadas | Rodadas, etapas e prazos |
| Avaliações | Uma linha por avaliação, com situação, datas, revisão do gestor acima e aceite |
| Respostas | Uma linha por pergunta respondida: nota, texto da escala, opção, resposta e evidência |
| Resultados | Nota calculada, nota final, faixa e nota da autoavaliação |
| PDI | Objetivos e tarefas |
| One a One | Encontros e combinados (sem as notas privadas) |

**Atenção (LGPD):** a planilha tem CPF completo e as respostas das avaliações. Guarde na pasta restrita de
Gente e Gestão e não envie por e-mail.

## Como restaurar

- **Base de colaboradores:** em **Base de colaboradores > Subir planilha**, envie o próprio arquivo de backup.
  O sistema lê a aba Colaboradores e acha a linha do cabeçalho sozinho.
- **Respostas, resultados, PDI e One a One:** ficam guardados na planilha para consulta. Se o banco se perder,
  recria-se a estrutura a partir de `supabase/migrations/` e os dados podem ser reimportados com apoio técnico.
