// Backup em planilha: base de colaboradores, rodadas, avaliações, respostas, resultados, PDI e One a One.
// O conteúdo vem do banco (função exportar_backup, só RH administrador); a planilha é montada no navegador.
import { rpc } from './supabase'

type Linha = Record<string, string | number | null>
interface Backup {
  gerado_em: string
  gerado_por: string | null
  colaboradores: Linha[]; rodadas: Linha[]; avaliacoes: Linha[]; respostas: Linha[]
  resultados: Linha[]; pdi: Linha[]; one_a_one: Linha[]
}

const VERDE = 'FF006666'
const VERDE_CLARO = 'FF8ED973'
const VERDE_FUNDO = 'FFEAF7E4'
const CINZA_LINHA = 'FFD9E2E2'

// Ordem das colunas de cada aba (a planilha segue esta ordem, não a do banco).
interface Aba { chave: keyof Backup; nome: string; descricao: string; colunas: string[]; numericas?: string[]; texto?: string[] }
const ABAS: Aba[] = [
  {
    chave: 'colaboradores', nome: 'Colaboradores',
    descricao: 'Base de colaboradores do sistema, ativos e inativos. Fonte: tabela pessoas. As 13 primeiras colunas seguem a planilha modelo de importação: para restaurar a base, suba este arquivo em Configuração > Importações > Base de colaboradores.',
    colunas: ['CPF', 'Nome', 'E-mail', 'Cargo', 'Data de admissão', 'Área', 'Perfil de avaliação', 'CPF do gestor', 'Nome do gestor',
      'CPF do gestor secundário', 'Nome do gestor secundário', 'CPF do BP', 'Acesso assistido (S/N)', 'Papel no sistema', 'Situação', 'Tem login'],
    texto: ['CPF', 'CPF do gestor', 'CPF do gestor secundário', 'CPF do BP'],
  },
  {
    chave: 'rodadas', nome: 'Rodadas',
    descricao: 'Rodadas de Contratação de Desempenho, Ciclo Avaliativo e Ciclo de Feedback, com as etapas e os prazos. Fonte: tabelas rodadas e rodada_etapas.',
    colunas: ['Rodada', 'Tipo', 'Ano', 'Situação', 'Somente leitura', 'Etapas', 'Prazo do feedback', 'Resultado liberado em', 'Participantes', 'Criada em'],
    numericas: ['Ano', 'Participantes'],
  },
  {
    chave: 'avaliacoes', nome: 'Avaliações',
    descricao: 'Uma linha por avaliação (autoavaliação, gestor, avaliação do líder e pares), com a situação, as datas, o ajuste feito na revisão do gestor acima e o aceite do colaborador. Fonte: avaliacoes, revisoes e aceites.',
    colunas: ['Rodada', 'Ano', 'Grupo', 'CPF do avaliado', 'Avaliado', 'Avaliador', 'Formulário', 'Situação', 'Preenchido por',
      'Iniciada em', 'Enviada em', 'Concluída em', 'Nota original (revisão)', 'Nota ajustada (revisão)', 'Comentário da revisão', 'Revisor', 'Aceite em'],
    numericas: ['Ano', 'Nota original (revisão)', 'Nota ajustada (revisão)'], texto: ['CPF do avaliado'],
  },
  {
    chave: 'respostas', nome: 'Respostas',
    descricao: 'Uma linha por pergunta respondida: nota (1 a 4), o texto da escala, a opção escolhida, a resposta aberta e a evidência. Fonte: tabela respostas, com perguntas, blocos e competências.',
    colunas: ['Rodada', 'Ano', 'Grupo', 'CPF do avaliado', 'Avaliado', 'Avaliador', 'Bloco', 'Competência', 'Ordem', 'Pergunta',
      'Nota', 'Nota (texto)', 'Opção', 'Resposta', 'Evidência', 'Atualizada em'],
    numericas: ['Ano', 'Ordem', 'Nota'], texto: ['CPF do avaliado'],
  },
  {
    chave: 'resultados', nome: 'Resultados',
    descricao: 'Nota final por colaborador e rodada: média das respostas do gestor (nota calculada), nota depois da revisão (nota final), faixa e nota da autoavaliação (não entra na nota). Fonte: tabela resultados.',
    colunas: ['Rodada', 'Ano', 'CPF', 'Colaborador', 'Nota calculada', 'Nota final', 'Faixa', 'Nota da autoavaliação', 'Calculado em'],
    numericas: ['Ano', 'Nota calculada', 'Nota final', 'Nota da autoavaliação'], texto: ['CPF'],
  },
  {
    chave: 'pdi', nome: 'PDI',
    descricao: 'Objetivos do Plano de Desenvolvimento Individual, com as tarefas de cada um ([feita] ou [aberta]). Fonte: pdi_objetivos e pdi_tarefas.',
    colunas: ['CPF', 'Colaborador', 'Ano', 'Tipo', 'Objetivo', 'Descrição', 'Competência', 'Início', 'Fim', 'Carga horária', 'Situação', 'Tarefas', 'Criado por', 'Criado em'],
    numericas: ['Ano', 'Carga horária'], texto: ['CPF'],
  },
  {
    chave: 'one_a_one', nome: 'One a One',
    descricao: 'Encontros de One a One, uma linha por combinado. As notas privadas do gestor e do liderado não entram no backup. Fonte: encontros e encontro_combinados.',
    colunas: ['Data', 'Gestor', 'Liderado', 'Pauta', 'Anotações compartilhadas', 'Próximo encontro', 'Combinado', 'Responsável', 'Prazo', 'Situação do combinado', 'Atualização'],
  },
]

type Planilha = import('exceljs').Worksheet

function cartao(ws: Planilha, ncol: number, titulo: string, descricao: string) {
  const ultima = Math.max(ncol, 6)
  ws.mergeCells(1, 1, 1, ultima)
  ws.mergeCells(2, 1, 2, ultima)
  const t = ws.getCell(1, 1)
  t.value = titulo
  t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } }
  t.alignment = { vertical: 'middle', indent: 1 }
  ws.getRow(1).height = 28
  const d = ws.getCell(2, 1)
  d.value = descricao
  d.font = { size: 10, color: { argb: 'FF1D2F2C' } }
  d.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE_FUNDO } }
  d.alignment = { wrapText: true, vertical: 'top', indent: 1 }
  d.border = { bottom: { style: 'medium', color: { argb: VERDE_CLARO } } }
  ws.getRow(2).height = 48
}

function tabela(ws: Planilha, aba: Aba, linhas: Linha[]) {
  const LINHA_CAB = 4
  const cab = ws.getRow(LINHA_CAB)
  aba.colunas.forEach((c, i) => {
    const cel = cab.getCell(i + 1)
    cel.value = c
    cel.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } }
    cel.alignment = { vertical: 'middle', wrapText: true }
    cel.border = { bottom: { style: 'thin', color: { argb: VERDE_CLARO } } }
  })
  cab.height = 30
  linhas.forEach((l, n) => {
    const row = ws.getRow(LINHA_CAB + 1 + n)
    aba.colunas.forEach((c, i) => {
      const cel = row.getCell(i + 1)
      const v = l[c]
      if (v == null || v === '') return
      if (aba.numericas?.includes(c) && !isNaN(Number(v))) { cel.value = Number(v) }
      else { cel.value = String(v) }
      if (aba.texto?.includes(c)) cel.numFmt = '@'
      cel.alignment = { vertical: 'top', wrapText: String(v).length > 60 }
      cel.border = { bottom: { style: 'hair', color: { argb: CINZA_LINHA } } }
    })
  })
  // Largura das colunas pelo maior conteúdo (com limite), para abrir legível.
  aba.colunas.forEach((c, i) => {
    const maior = Math.max(c.length, ...linhas.slice(0, 500).map((l) => String(l[c] ?? '').length))
    ws.getColumn(i + 1).width = Math.min(Math.max(maior + 2, 10), 60)
  })
  ws.views = [{ state: 'frozen', ySplit: LINHA_CAB }]
  if (aba.colunas.length) ws.autoFilter = { from: { row: LINHA_CAB, column: 1 }, to: { row: LINHA_CAB, column: aba.colunas.length } }
}

function leiaMe(ws: Planilha, b: Backup) {
  cartao(ws, 4, 'Backup da Avaliação de Desempenho (AVD)',
    'Cópia de segurança gerada pelo botão Baixar backup, na Configuração do RH. Contém dados pessoais (inclusive CPF completo): guarde na pasta restrita de Gente e Gestão e não envie por e-mail.')
  const info: [string, string][] = [
    ['Gerado em', b.gerado_em],
    ['Gerado por', b.gerado_por ?? ''],
  ]
  info.forEach(([k, v], i) => {
    ws.getCell(4 + i, 1).value = k
    ws.getCell(4 + i, 1).font = { bold: true }
    ws.getCell(4 + i, 2).value = v
  })
  const inicio = 7
  const cab = ws.getRow(inicio)
  ;['Aba', 'O que tem', 'Linhas'].forEach((t, i) => {
    const c = cab.getCell(i + 1)
    c.value = t
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } }
  })
  ABAS.forEach((a, i) => {
    const r = ws.getRow(inicio + 1 + i)
    r.getCell(1).value = a.nome
    r.getCell(1).font = { bold: true }
    r.getCell(2).value = a.descricao
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' }
    r.getCell(3).value = (b[a.chave] as Linha[]).length
    r.getCell(3).alignment = { vertical: 'top' }
    r.height = 48
  })
  const leg = inicio + ABAS.length + 2
  ws.getCell(leg, 1).value = 'Legenda de cores'
  ws.getCell(leg, 1).font = { bold: true }
  const cores: [string, string][] = [[VERDE, 'Título da aba e cabeçalho das colunas'], [VERDE_FUNDO, 'Cartão explicativo: o que a aba tem e de onde vêm os dados'], [VERDE_CLARO, 'Linha que separa o cartão da tabela']]
  cores.forEach(([cor, txt], i) => {
    const c = ws.getCell(leg + 1 + i, 1)
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cor } }
    ws.getCell(leg + 1 + i, 2).value = txt
  })
  const rest = leg + 5
  ws.getCell(rest, 1).value = 'Como restaurar'
  ws.getCell(rest, 1).font = { bold: true }
  ws.mergeCells(rest + 1, 1, rest + 1, 4)
  const t = ws.getCell(rest + 1, 1)
  t.value = 'Base de colaboradores: em Configuração > Importações > Base de colaboradores, envie este arquivo (o sistema lê a aba Colaboradores e acha o cabeçalho sozinho). Respostas, resultados, PDI e One a One ficam guardados aqui para consulta e podem ser reimportados com apoio técnico.'
  t.alignment = { wrapText: true, vertical: 'top' }
  ws.getRow(rest + 1).height = 48
  ws.getColumn(1).width = 22
  ws.getColumn(2).width = 90
  ws.getColumn(3).width = 10
  ws.getColumn(4).width = 4
}

export async function baixarBackup(): Promise<Record<string, number>> {
  const b = await rpc<Backup>('exportar_backup', {})
  const { Workbook } = await import('exceljs') // carrega a biblioteca só quando o botão é clicado
  const wb = new Workbook()
  wb.creator = 'EMAIS Desempenho'
  wb.created = new Date()
  leiaMe(wb.addWorksheet('Leia-me', { properties: { tabColor: { argb: VERDE } } }), b)
  for (const aba of ABAS) {
    const ws = wb.addWorksheet(aba.nome, { properties: { tabColor: { argb: VERDE_CLARO } } })
    const linhas = b[aba.chave] as Linha[]
    cartao(ws, aba.colunas.length, aba.nome, `${aba.descricao} Linhas: ${linhas.length}.`)
    tabela(ws, aba, linhas)
  }
  const buf = await wb.xlsx.writeBuffer()
  const agora = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const nome = `backup_avaliacao_${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}_${p(agora.getHours())}${p(agora.getMinutes())}.xlsx`
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return Object.fromEntries(ABAS.map((x) => [x.nome, (b[x.chave] as Linha[]).length]))
}

export interface UltimoBackup { gerado_em: string; nome: string | null }
export const ultimoBackup = () => rpc<UltimoBackup | null>('ultimo_backup', {})
export const diasDesde = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
