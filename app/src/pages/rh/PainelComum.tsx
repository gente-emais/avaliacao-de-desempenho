import { useEffect, useMemo, useState, type RefObject } from 'react'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { rpc } from '../../lib/supabase'
import { baixarCsv, data } from '../../lib/format'
import { carregarLideres, listaDiretorias, montarDiretoriaDe, type Diretoria } from '../../lib/diretorias'

// Base comum das duas telas do painel estratégico (Rodadas e Desenvolvimento):
// carga dos dados, filtros (ano, diretoria e gestor), cálculo dos indicadores e a gaveta de detalhamento.
// Todo cartão é clicável e abre o detalhamento (com exportação).

interface P { id: string; nome: string; area: string | null; cargo: string | null; gestor_id: string | null; perfil: string | null }
interface Av { tipo: string; grupo: string; status: string; avaliado: string; avaliador: string; aceite: boolean }
export interface Dados {
  ano: number; anos: number[]
  rodadas: { id: string; tipo: string; nome: string; status: string; liberado: boolean }[]
  pessoas: P[]; avaliacoes: Av[]
  feedback: { pessoa: string; prazo: string | null; concorda: string | null }[]
  lideranca: { gestor: string; respondentes: number; media: number | null }[]
  resultados: { ano: number; pessoa: string; faixa: string | null; nota: number | null; auto: number | null; liberado: boolean }[]
  faixas: { nome: string; minimo: number; maximo: number }[]
  encontros: { gestor: string; liderado: string; data: string }[]
  combinados: { responsavel: string; prazo: string; status: string }[]
  pdi: { pessoa: string; status: string; horas: number | null; fim: string }[]
  diario?: { pessoa_id: string; registros: number; compartilhados: number; comentados: number; usados: number }[]
}
export type Cel = string | number
export interface Detalhe { titulo: string; sub?: string; acoes?: string[]; colunas: string[]; linhas: Cel[][] }

// Matriz 9box oficial Emais: [resultados][competências] com número, nome e encaminhamento de cada box
interface Box { num: number; nome: string; bg: string; fg: string; acoes: string[] }
export const BOX: Box[][] = [
  [
    { num: 1, nome: 'Resultado abaixo do esperado e competências a desenvolver', bg: '#9e3a55', fg: '#ffffff', acoes: ['Criar Plano de Recuperação (3 a 6 meses)', 'Planejar transição/substituição', 'Efetivar o desligamento'] },
    { num: 2, nome: 'Resultado abaixo do esperado e competências em desenvolvimento', bg: '#d2d8d8', fg: '#2f4858', acoes: ['Garantir que terá todas as ferramentas para suportar sua performance nos resultados', 'Entender suas dificuldades para o atingimento das metas', 'Novo colaborador: avaliar e dar maior suporte às pessoas com 6 meses de empresa e/ou na função', 'Criar Plano de Recuperação (6 meses)'] },
    { num: 4, nome: 'Resultado abaixo do esperado e referência em competências', bg: '#d2d8d8', fg: '#2f4858', acoes: ['Avaliar a motivação e verificar a necessidade de alocar esta pessoa em outra área', 'Entender as dificuldades para o atingimento das metas', 'Garantir que terá todas as ferramentas para suportar sua performance em resultados'] },
  ],
  [
    { num: 3, nome: 'Resultado próximo ao esperado e competências a desenvolver', bg: '#d7efe2', fg: '#2f4858', acoes: ['Verificar motivação na posição atual e possibilidade de transferência entre áreas (se identificada área mais aderente ao perfil do colaborador e interesse da parte dele)', 'Construir ações com foco no desenvolvimento dos comportamentos críticos/desejáveis', 'Criar Plano de Recuperação (6 meses)'] },
    { num: 5, nome: 'Resultado próximo ao esperado e competências em desenvolvimento', bg: '#a9dcc2', fg: '#2f4858', acoes: ['Incentivar sua participação em treinamentos e/ou projetos que fortaleçam suas habilidades', 'Planejar o que será necessário para alavancar sua performance (em termos de resultados e comportamentos esperados)'] },
    { num: 7, nome: 'Resultado próximo ao esperado e referência em competências', bg: '#4aa878', fg: '#ffffff', acoes: ['Avaliar possibilidade de mérito, enquadramento ou promoção', 'Acelerar seu nível de prontidão com ações de desenvolvimento técnico/resultados', 'Incluir no Plano de Sucessão'] },
  ],
  [
    { num: 6, nome: 'Resultado atingido e competências a desenvolver', bg: '#d7efe2', fg: '#2f4858', acoes: ['Entender a não aderência aos comportamentos desejados e o "como" este colaborador está atingindo suas metas', 'Construir ações com foco no desenvolvimento dos comportamentos desejáveis (Plano de Recuperação)', 'Aumentar responsabilidades e proporcionar a alocação em projetos de maior impacto'] },
    { num: 8, nome: 'Resultado atingido e competências em desenvolvimento', bg: '#4aa878', fg: '#ffffff', acoes: ['Avaliar possibilidade de mérito, enquadramento ou promoção', 'Envolver em projetos/atividades onde consiga atuar/praticar as competências que precisam ser desenvolvidas', 'Acelerar seu nível de prontidão com ações de desenvolvimento comportamentais', 'Incluir no Plano de Sucessão'] },
    { num: 9, nome: 'Resultado atingido e referência em competências', bg: '#2b5b45', fg: '#ffffff', acoes: ['Avaliar possibilidade de mérito, enquadramento ou promoção', 'Incluir no Plano de Sucessão', 'Procurar posições com maior impacto/complexidade para dar espaço ao seu crescimento'] },
  ],
]

export const COR_FAIXA = ['#ea7b5e', '#ffefab', '#4ed8b0', '#1e756a']
export const TXT_FAIXA = ['#130c0e', '#130c0e', '#130c0e', '#ffffff']
const GRUPO_AV: Record<string, string> = { auto: 'Pré-work e autoavaliação', gestor: 'Avaliação do gestor', lider: 'Avalia o gestor', par: 'Pares' }
const GRUPO_FB: Record<string, string> = { gestor: 'Registro do gestor', auto: 'Resposta do colaborador' }
const STATUS_TXT: Record<string, string> = { pendente: 'Não iniciada', em_andamento: 'Em andamento', enviada: 'Aguardando revisão', concluida: 'Concluída' }
const feito = (s: string) => s === 'concluida' || s === 'enviada'
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null)
export const sem = (p: number | null) => (p == null ? 'n' : p >= 80 ? 'v' : p >= 50 ? 'a' : 'l')
export const fmt = (n: number | null | undefined, c = 2) => (n == null ? '—' : Number(n).toFixed(c).replace('.', ','))
const DIAS = (d: string) => Math.floor((Date.now() - new Date(d + 'T12:00:00').getTime()) / 86400000)

// Gaveta de detalhamento: busca por nome (ou qualquer texto) e filtros pelas colunas com poucas opções
const semAcento = (t: Cel) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function GavetaDetalhe({ det, onFechar }: { det: Detalhe; onFechar: () => void }) {
  const [busca, setBusca] = useState('')
  const [filtros, setFiltros] = useState<Record<number, string>>({})
  const opcoes = det.colunas.map((_, j) => {
    const v = [...new Set(det.linhas.map((l) => String(l[j] ?? '')))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'))
    return v.length >= 2 && v.length <= 40 && v.length < det.linhas.length ? v : null
  })
  const b = semAcento(busca.trim())
  const linhas = det.linhas.filter((l) =>
    (!b || l.some((x) => semAcento(x).includes(b))) &&
    Object.entries(filtros).every(([j, v]) => !v || String(l[Number(j)] ?? '') === v))
  const filtrando = !!b || Object.values(filtros).some(Boolean)
  const pag = usePagina(linhas, [busca, JSON.stringify(filtros)])
  return (
    <div className="gaveta-fundo" onClick={onFechar}>
      <aside className="gaveta" role="dialog" aria-modal="true" aria-label={det.titulo} onClick={(e) => e.stopPropagation()}>
        <div className="linha entre">
          <div><h2>{det.titulo}</h2>{det.sub && <span className="muted">{det.sub}</span>}</div>
          <div className="linha">
            <button className="pequeno" onClick={() => baixarCsv(`${det.titulo}.csv`, [det.colunas, ...linhas])}>Exportar</button>
            <button className="pequeno" onClick={onFechar} aria-label="Fechar">Fechar</button>
          </div>
        </div>
        {det.acoes && (
          <div className="aviso info encaminhamento">
            <strong>Encaminhamento</strong>
            <ul>{det.acoes.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        <div className="gaveta-filtros">
          <input type="search" placeholder="Buscar por nome, área, gestor…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" autoFocus />
          {opcoes.map((ops, j) => ops && (
            <select key={j} value={filtros[j] ?? ''} onChange={(e) => setFiltros({ ...filtros, [j]: e.target.value })} aria-label={det.colunas[j]}>
              <option value="">{det.colunas[j]}: todos</option>
              {ops.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ))}
          {filtrando && <button className="pequeno" onClick={() => { setBusca(''); setFiltros({}) }}>Limpar filtros</button>}
        </div>
        <p className="muted">{filtrando ? `${linhas.length} de ${det.linhas.length} linhas` : `${det.linhas.length} ${det.linhas.length === 1 ? 'linha' : 'linhas'}`}</p>
        <div className="tabela-box"><table>
          <thead><tr>{det.colunas.map((x) => <th key={x}>{x}</th>)}</tr></thead>
          <tbody>
            {pag.fatia.map((l, i) => <tr key={i}>{l.map((x, j) => <td key={j}>{x}</td>)}</tr>)}
            {linhas.length === 0 && <tr><td colSpan={det.colunas.length} className="muted">Nada encontrado com esses filtros.</td></tr>}
          </tbody>
        </table></div>
        <Paginacao total={linhas.length} pagina={pag.pagina} onPagina={pag.setPagina} nome="linhas" />
      </aside>
    </div>
  )
}

export function Barra({ p, alto }: { p: number | null; alto?: boolean }) {
  return <div className={`barra${alto ? ' alta' : ''}`}><i className={sem(p)} style={{ width: `${p ?? 0}%` }} /></div>
}

export function calcular(d: Dados, dirDe: (id: string) => Diretoria, dir: string, gestorSel: string) {
  const todos = new Map(d.pessoas.map((p) => [p.id, p]))
  const nome = (id: string | null | undefined) => (id ? todos.get(id)?.nome ?? '—' : '—')
  const pessoas = d.pessoas.filter((p) => (!dir || dirDe(p.id).id === dir) && (!gestorSel || p.gestor_id === gestorSel))
  const ids = new Set(pessoas.map((p) => p.id))
  const dono = (a: Av) => (a.grupo === 'lider' ? a.avaliador : a.avaliado)
  const av = d.avaliacoes.filter((a) => ids.has(dono(a)))
  const P = (id: string) => todos.get(id)
  const linhaPessoa = (id: string) => [nome(id), P(id)?.area ?? '—', nome(P(id)?.gestor_id)]
  const rodada = (t: string) => d.rodadas.find((r) => r.tipo === t)
  const hoje = new Date().toISOString().slice(0, 10)

  // Jornada
  const contr = av.filter((a) => a.tipo === 'contratacao' && a.grupo === 'gestor')
  const contrOk = contr.filter((a) => a.status === 'concluida' && a.aceite).length
  const gestoresIds = [...new Set(pessoas.map((p) => p.gestor_id).filter(Boolean))] as string[]
  const enc = d.encontros
  const ultimo = (g: string) => enc.filter((e) => e.gestor === g).map((e) => e.data).sort().pop()
  const gestoresMes = gestoresIds.filter((g) => { const u = ultimo(g); return u && DIAS(u) <= 30 }).length
  const fb = av.filter((a) => a.tipo === 'feedback')
  const ava = av.filter((a) => a.tipo === 'avaliativo')
  const rAva = rodada('avaliativo')
  const resAno = d.resultados.filter((r) => r.ano === d.ano && ids.has(r.pessoa))
  const pdiPessoas = new Set(d.pdi.map((x) => x.pessoa))
  const comPdi = pessoas.filter((p) => pdiPessoas.has(p.id)).length

  const detAv = (titulo: string, lista: Av[], rot: Record<string, string>): Detalhe => ({
    titulo, colunas: ['Avaliado', 'Área', 'Etapa', 'Quem preenche', 'Situação'],
    linhas: lista.sort((a, b) => Number(feito(a.status)) - Number(feito(b.status)) || nome(a.avaliado).localeCompare(nome(b.avaliado)))
      .map((a) => [nome(a.avaliado), P(dono(a))?.area ?? '—', rot[a.grupo] ?? a.grupo, nome(a.avaliador), STATUS_TXT[a.status] ?? a.status]),
  })

  // Ordem fixa da jornada: Contratação → Ciclo Avaliativo (com a devolutiva) → Ciclo de Feedback; One a One e PDI são contínuos
  const jornada = [
    { chave: 'contr', quando: '', desc: 'Gestor registra os acordos e o colaborador dá o aceite', nome: 'Contratação de Desempenho', pct: rodada('contratacao') ? pct(contrOk, contr.length) : null,
      resumo: rodada('contratacao') ? `${contrOk} de ${contr.length} aceites` : 'ainda não aberto',
      detalhe: { titulo: 'Contratação de Desempenho', colunas: ['Colaborador', 'Área', 'Gestor', 'Situação'],
        linhas: contr.map((a) => [...linhaPessoa(a.avaliado), a.status !== 'concluida' ? 'Gestor não registrou' : a.aceite ? 'Aceite dado' : 'Aguardando aceite'] as Cel[]).sort((a, b) => String(a[3]).localeCompare(String(b[3]))) } },
    { chave: 'av', quando: '', desc: 'Pré-work, autoavaliação, gestor, time, pares e devolutiva', nome: 'Ciclo Avaliativo', pct: rAva ? pct(ava.filter((a) => feito(a.status)).length, ava.length) : null,
      resumo: rAva ? `${ava.filter((a) => feito(a.status)).length} de ${ava.length}${rAva.liberado ? ' · devolutiva liberada' : resAno.length ? ' · resultado calculado' : ''}` : 'ainda não aberto', detalhe: detAv('Ciclo Avaliativo', ava, GRUPO_AV) },
    { chave: 'fb', quando: '', desc: 'Gestor registra o feedback e o colaborador responde', nome: 'Ciclo de Feedback', pct: rodada('feedback') ? pct(fb.filter((a) => feito(a.status)).length, fb.length) : null,
      resumo: rodada('feedback') ? `${fb.filter((a) => feito(a.status)).length} de ${fb.length}` : 'ainda não aberto', detalhe: detAv('Ciclo de Feedback', fb, GRUPO_FB) },
  ]
  const diarioP = (d.diario ?? []).filter((x) => ids.has(x.pessoa_id))
  const comDiario = new Set(diarioP.map((x) => x.pessoa_id))
  const continuos = [
    { chave: 'one', quando: 'Contínuo', desc: '', nome: 'One a One', pct: pct(gestoresMes, gestoresIds.length), resumo: `${gestoresMes} de ${gestoresIds.length} gestores no mês`,
      detalhe: { titulo: 'One a One · encontros por gestor', sub: 'Gestores com time nos filtros atuais', colunas: ['Gestor', 'Time', 'Encontros (90 dias)', 'Último encontro'],
        linhas: gestoresIds.map((g) => [nome(g), pessoas.filter((p) => p.gestor_id === g).length, enc.filter((e) => e.gestor === g && DIAS(e.data) <= 90).length, ultimo(g) ? data(ultimo(g)) : 'nunca'] as Cel[]).sort((a, b) => Number(a[2]) - Number(b[2])) } },
    { chave: 'pdi', quando: 'Contínuo', desc: '', nome: 'PDI', pct: pct(comPdi, pessoas.length), resumo: `${comPdi} de ${pessoas.length} com PDI`,
      detalhe: { titulo: `PDI ${d.ano} por pessoa`, colunas: ['Colaborador', 'Área', 'Gestor', 'Objetivos', 'Concluídos'],
        linhas: pessoas.map((p) => { const o = d.pdi.filter((x) => x.pessoa === p.id); return [p.nome, p.area ?? '—', nome(p.gestor_id), o.length, o.filter((x) => x.status === 'concluido').length] as Cel[] }).sort((a, b) => Number(a[3]) - Number(b[3])) } },
    { chave: 'diario', quando: 'Contínuo', desc: '', nome: 'Diário de bordo', pct: pct(comDiario.size, pessoas.length), resumo: `${comDiario.size} de ${pessoas.length} com registro no ano`,
      detalhe: { titulo: `Diário de bordo ${d.ano} · por pessoa`, sub: 'Só números: o conteúdo é do colaborador e do gestor', colunas: ['Colaborador', 'Área', 'Gestor', 'Registros', 'Compartilhados', 'Comentados pelo gestor', 'Usados como evidência'],
        linhas: pessoas.map((p) => { const x = diarioP.find((y) => y.pessoa_id === p.id); return [p.nome, p.area ?? '—', nome(p.gestor_id), x?.registros ?? 0, x?.compartilhados ?? 0, x?.comentados ?? 0, x?.usados ?? 0] as Cel[] }).sort((a, b) => Number(a[3]) - Number(b[3])) } }
  ]

  // KPIs
  const fbResp = d.feedback.filter((f) => ids.has(f.pessoa))
  const noPrazo = fbResp.filter((f) => f.prazo === 'Recebi o feedback dentro do prazo').length
  const concTot = fbResp.filter((f) => f.concorda === 'Concordo totalmente').length
  const anosRes = [...new Set(d.resultados.map((r) => r.ano))].filter((a) => a <= d.ano).sort((a, b) => b - a)
  const anoGap = anosRes.find((a) => d.resultados.some((r) => r.ano === a && r.auto != null && ids.has(r.pessoa)))
  const gaps = d.resultados.filter((r) => r.ano === anoGap && r.auto != null && r.nota != null && ids.has(r.pessoa))
  const gapMedio = gaps.length ? gaps.reduce((s, r) => s + (Number(r.auto) - Number(r.nota)), 0) / gaps.length : null
  const lid = d.lideranca.filter((l) => l.media != null && (gestorSel ? l.gestor === gestorSel : gestoresIds.includes(l.gestor) || !dir))
  const indice = lid.length ? lid.reduce((s, l) => s + Number(l.media) * l.respondentes, 0) / lid.reduce((s, l) => s + l.respondentes, 0) : null
  const pend = av.filter((a) => !feito(a.status))
  const detFb = (titulo: string): Detalhe => ({ titulo, colunas: ['Colaborador', 'Área', 'Gestor', 'Recebeu no prazo?', 'Concorda?'],
    linhas: fbResp.map((f) => [...linhaPessoa(f.pessoa), f.prazo ?? '—', f.concorda ?? '—'] as Cel[]) })

  const kpis = [
    { t: 'Adesão geral', v: `${pct(av.filter((a) => feito(a.status)).length, av.length) ?? 0}%`, d: `formulários entregues em ${d.ano} · meta 90%`,
      detalhe: { titulo: 'Formulários pendentes', sub: 'Todas as rodadas do ano', colunas: ['Avaliado', 'Área', 'Rodada', 'Etapa', 'Quem preenche', 'Situação'],
        linhas: pend.map((a) => [nome(a.avaliado), P(dono(a))?.area ?? '—', a.tipo === 'avaliativo' ? 'Ciclo Avaliativo' : a.tipo === 'feedback' ? 'Ciclo de Feedback' : 'Contratação',
          (a.tipo === 'feedback' ? GRUPO_FB : GRUPO_AV)[a.grupo] ?? a.grupo, nome(a.avaliador), STATUS_TXT[a.status]] as Cel[]) } },
    { t: 'Feedback no prazo', v: fbResp.length ? `${pct(noPrazo, fbResp.length)}%` : '—', d: `segundo o colaborador · ${fbResp.length} respostas`, detalhe: detFb('Feedback recebido no prazo') },
    { t: 'Concordância', v: fbResp.length ? `${pct(concTot, fbResp.length)}%` : '—', d: 'concordam totalmente com o feedback', detalhe: detFb('Concordância com o feedback') },
    { t: 'Auto × gestor', v: gapMedio == null ? '—' : `${gapMedio > 0 ? '+' : ''}${fmt(gapMedio)}`, d: anoGap ? `autoavaliação menos nota final · ${anoGap}` : 'sem autoavaliações',
      detalhe: { titulo: `Autoavaliação × nota do gestor · ${anoGap ?? ''}`, colunas: ['Colaborador', 'Área', 'Gestor', 'Nota final', 'Autoavaliação', 'Diferença'],
        linhas: gaps.map((r) => [...linhaPessoa(r.pessoa), fmt(r.nota), fmt(r.auto), fmt(Number(r.auto) - Number(r.nota))] as Cel[]).sort((a, b) => Number(String(b[5]).replace(',', '.')) - Number(String(a[5]).replace(',', '.'))) } },
    { t: 'Índice de liderança', v: indice == null ? '—' : `${fmt(indice, 1)}/4`, d: 'avaliação do gestor pelo time',
      detalhe: { titulo: 'Índice de liderança por gestor', sub: 'Só aparece com 3 respostas ou mais, para preservar o anonimato', colunas: ['Gestor', 'Respostas', 'Índice'],
        linhas: d.lideranca.filter((l) => !gestorSel || l.gestor === gestorSel).map((l) => [nome(l.gestor), l.respondentes, l.media == null ? 'menos de 3' : fmt(l.media, 1)] as Cel[]) } },
  ]

  // Funil do Ciclo Avaliativo
  const funil = rAva ? (['auto', 'gestor', 'lider', 'par'] as const).map((g) => {
    const l = ava.filter((a) => a.grupo === g)
    return l.length ? { nome: GRUPO_AV[g], pct: pct(l.filter((a) => feito(a.status)).length, l.length), detalhe: detAv(GRUPO_AV[g], l, GRUPO_AV) } : null
  }).filter(Boolean) as { nome: string; pct: number | null; detalhe: Detalhe }[] : []
  const envGestor = ava.filter((a) => a.grupo === 'gestor' && feito(a.status))
  if (envGestor.length) funil.push({ nome: 'Revisão do gestor acima', pct: pct(envGestor.filter((a) => a.status === 'concluida').length, envGestor.length),
    detalhe: { titulo: 'Revisão do gestor acima', colunas: ['Avaliado', 'Área', 'Avaliado por', 'Situação'],
      linhas: envGestor.map((a) => [nome(a.avaliado), P(a.avaliado)?.area ?? '—', nome(a.avaliador), a.status === 'enviada' ? 'Aguardando revisão' : 'Concluída'] as Cel[]) } })
  const pior = [...funil].sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0))[0]
  const zerados = gestoresIds.filter((g) => { const l = ava.filter((a) => a.grupo === 'gestor' && a.avaliador === g); return l.length && !l.some((a) => feito(a.status)) }).length
  const gargalo = pior ? `Gargalo: ${pior.nome.toLowerCase()} (${pior.pct ?? 0}%).${zerados ? ` ${zerados} ${zerados === 1 ? 'gestor ainda não enviou' : 'gestores ainda não enviaram'} nenhuma avaliação.` : ''}` : ''

  // Faixas
  const iFaixa = (n: string | null) => d.faixas.findIndex((f) => f.nome === n)
  const anosEvol = [...anosRes].reverse().slice(-4)
  const evolucao = anosEvol.map((a) => {
    const rs = d.resultados.filter((r) => r.ano === a && ids.has(r.pessoa))
    return { ano: a, partes: d.faixas.map((f, i) => {
      const l = rs.filter((r) => r.faixa === f.nome)
      return { faixa: f.nome, i, n: l.length, detalhe: { titulo: `${f.nome} · ${a}`, colunas: ['Colaborador', 'Área', 'Gestor', 'Nota'], linhas: l.map((r) => [...linhaPessoa(r.pessoa), fmt(r.nota)] as Cel[]) } }
    }) }
  })
  const anoArea = anosRes[0]
  const rsArea = d.resultados.filter((r) => r.ano === anoArea && ids.has(r.pessoa))
  const dirsRes = [...new Set(rsArea.map((r) => dirDe(r.pessoa).titulo))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const porDir = { ano: anoArea, linhas: dirsRes.map((dt) => {
    const l = rsArea.filter((r) => dirDe(r.pessoa).titulo === dt)
    return { dir: dt, n: d.faixas.map((f) => l.filter((r) => r.faixa === f.nome).length),
      detalhe: { titulo: `${dt} · ${anoArea}`, colunas: ['Colaborador', 'Área', 'Gestor', 'Faixa', 'Nota'], linhas: l.map((r) => [...linhaPessoa(r.pessoa), r.faixa ?? '—', fmt(r.nota)] as Cel[]) } }
  }) }

  // Liderança por gestor
  const gestores = gestoresIds.map((g) => {
    const time = pessoas.filter((p) => p.gestor_id === g)
    const tIds = new Set(time.map((p) => p.id))
    const cG = contr.filter((a) => tIds.has(a.avaliado))
    const cOk = cG.filter((a) => a.status === 'concluida' && a.aceite).length
    const fbG = fb.filter((a) => a.grupo === 'gestor' && a.avaliador === g)
    const respG = fbResp.filter((f) => tIds.has(f.pessoa))
    const avG = ava.filter((a) => a.grupo === 'gestor' && a.avaliador === g)
    const resG = d.resultados.filter((r) => r.ano === anoArea && tIds.has(r.pessoa))
    const faixasG = [...new Set(resG.map((r) => r.faixa))]
    const l = d.lideranca.find((x) => x.gestor === g)
    return {
      id: g, nome: nome(g), time: time.length,
      contr: { p: cG.length ? pct(cOk, cG.length) : null, t: cG.length ? `${cOk}/${cG.length}` : '—' },
      one: enc.filter((e) => e.gestor === g && DIAS(e.data) <= 90).length,
      fb: { p: fbG.length ? pct(fbG.filter((a) => feito(a.status)).length, fbG.length) : null, t: fbG.length ? `${fbG.filter((a) => feito(a.status)).length}/${fbG.length}` : '—' },
      conc: { p: respG.length >= 3 ? pct(respG.filter((f) => f.concorda === 'Concordo totalmente').length, respG.length) : null },
      av: { p: avG.length ? pct(avG.filter((a) => feito(a.status)).length, avG.length) : null, t: avG.length ? `${avG.filter((a) => feito(a.status)).length}/${avG.length}` : '—' },
      faixas: resG.length >= 3 && faixasG.length === 1 ? { alerta: true, t: `todos ${faixasG[0]}` } : { alerta: false, t: resG.length ? 'variadas' : '—' },
      indice: l?.media ?? null, respondentes: l?.respondentes ?? 0,
      detalhe: { titulo: `Time de ${nome(g)}`, colunas: ['Colaborador', 'Contratação', 'Feedback', 'Avaliação do gestor', `Faixa ${anoArea ?? ''}`],
        linhas: time.map((p) => {
          const c1 = cG.find((a) => a.avaliado === p.id); const f1 = fbG.find((a) => a.avaliado === p.id); const a1 = avG.find((a) => a.avaliado === p.id)
          return [p.nome, c1 ? (c1.status !== 'concluida' ? 'não registrada' : c1.aceite ? 'aceite dado' : 'aguardando aceite') : '—',
            f1 ? STATUS_TXT[f1.status] : '—', a1 ? STATUS_TXT[a1.status] : '—', resG.find((r) => r.pessoa === p.id)?.faixa ?? '—'] as Cel[]
        }) },
    }
  }).sort((a, b) => (a.av.p ?? 101) - (b.av.p ?? 101))

  // PDI × faixas (só para o ponto de atenção de quem está na primeira faixa sem PDI)
  const anoPdi = anosRes[0]
  const rsPdi = d.resultados.filter((r) => r.ano === anoPdi && ids.has(r.pessoa))

  // Matriz 9box: competências = faixa no último ciclo; resultados = evolução em relação ao ciclo anterior
  const [aT, aAnt] = anosRes
  const ordem = (r?: { faixa: string | null }) => (r ? iFaixa(r.faixa) : -1)
  const topo = d.faixas.length - 1
  const comAtual = aT ? pessoas.map((p) => ({ p, at: d.resultados.find((r) => r.ano === aT && r.pessoa === p.id), an: aAnt ? d.resultados.find((r) => r.ano === aAnt && r.pessoa === p.id) : undefined })).filter((x) => x.at) : []
  const pares = comAtual.filter((x) => x.an)
  const poten = (x: (typeof pares)[number]) => { const a = ordem(x.at), b = ordem(x.an); return a > b || (a === topo && b === topo) ? 2 : a === b ? 1 : 0 }
  // Matriz 9box oficial Emais.
  // Competências (colunas): A desenvolver | Em desenvolvimento | Desenvolvido e Referência (Desenvolvido + Consolidado).
  // Resultados (linhas): abaixo do esperado | próximo ao esperado | atingido.
  const colunaComp = (x: (typeof pares)[number]) => { const o = ordem(x.at); return o >= topo - 1 ? 2 : o === 1 ? 1 : 0 }
  const celulas = [2, 1, 0].flatMap((pt) => [0, 1, 2].map((ds) => {
    const q = BOX[pt][ds]
    const l = pares.filter((x) => poten(x) === pt && colunaComp(x) === ds)
    return { id: `${pt}${ds}`, num: q.num, nome: q.nome, desc: q.nome, bg: q.bg, fg: q.fg, n: l.length,
      detalhe: { titulo: `Box ${q.num} · ${q.nome}`, sub: `Competências pela faixa de ${aT}; resultados pela evolução de ${aAnt} para ${aT}.`, acoes: q.acoes,
        colunas: ['Colaborador', 'Área', 'Gestor', String(aAnt ?? ''), String(aT ?? '')],
        linhas: l.map((x) => [...linhaPessoa(x.p.id), x.an!.faixa ?? '—', x.at!.faixa ?? '—'] as Cel[]) } }
  }))
  const nine = { ano: pares.length ? aT : undefined, anterior: aAnt, celulas, semHistorico: comAtual.length - pares.length }

  // Pontos de atenção
  // tela: 'rodadas' (contratação, feedback e prazos das rodadas abertas) ou 'desenv' (PDI, liderança, One a One)
  const alertas: { tela: 'rodadas' | 'desenv'; tag: string; nivel: string; texto: string; detalhe: Detalhe }[] = []
  const semPdi = rsPdi.filter((r) => iFaixa(r.faixa) === 0 && !pdiPessoas.has(r.pessoa))
  if (semPdi.length) alertas.push({ tela: 'desenv', tag: 'PDI', nivel: 'l', texto: `${semPdi.length} em ${d.faixas[0]?.nome} sem PDI em ${d.ano}`,
    detalhe: { titulo: `${d.faixas[0]?.nome} sem PDI`, colunas: ['Colaborador', 'Área', 'Gestor'], linhas: semPdi.map((r) => linhaPessoa(r.pessoa)) } })
  gestores.filter((g) => g.faixas.alerta).forEach((g) => alertas.push({ tela: 'desenv', tag: 'Liderança', nivel: 'l', texto: `${g.nome}: ${g.faixas.t} no time`, detalhe: g.detalhe }))
  gestores.filter((g) => g.conc.p != null && g.conc.p < 50).forEach((g) => alertas.push({ tela: 'rodadas', tag: 'Feedback', nivel: 'a', texto: `${g.nome}: só ${g.conc.p}% do time concorda totalmente com o feedback`, detalhe: g.detalhe }))
  const semEncontro = pessoas.filter((p) => p.gestor_id && !enc.some((e) => e.liderado === p.id && DIAS(e.data) <= 60))
  if (semEncontro.length) alertas.push({ tela: 'desenv', tag: 'One a One', nivel: 'a', texto: `${semEncontro.length} liderados sem encontro há mais de 60 dias`,
    detalhe: { titulo: 'Sem One a One há mais de 60 dias', colunas: ['Colaborador', 'Área', 'Gestor'], linhas: semEncontro.map((p) => linhaPessoa(p.id)) } })
  const vencidos = d.combinados.filter((x) => x.prazo < hoje && ids.has(x.responsavel))
  if (vencidos.length) alertas.push({ tela: 'desenv', tag: 'Combinados', nivel: 'a', texto: `${vencidos.length} combinados do One a One vencidos`,
    detalhe: { titulo: 'Combinados vencidos', colunas: ['Responsável', 'Área', 'Gestor', 'Prazo'], linhas: vencidos.map((x) => [...linhaPessoa(x.responsavel), data(x.prazo)]) } })
  const semAceite = contr.filter((a) => a.status === 'concluida' && !a.aceite)
  if (semAceite.length) alertas.push({ tela: 'rodadas', tag: 'Contratação', nivel: 'a', texto: `${semAceite.length} contratações aguardando aceite`,
    detalhe: { titulo: 'Contratações aguardando aceite', colunas: ['Colaborador', 'Área', 'Gestor'], linhas: semAceite.map((a) => linhaPessoa(a.avaliado)) } })
  if (rAva?.status === 'aberta') {
    const drs = [...new Set(pessoas.map((p) => dirDe(p.id).titulo))]
    drs.forEach((dt) => {
      const l = ava.filter((a) => dirDe(dono(a)).titulo === dt)
      if (l.length && !l.some((a) => feito(a.status))) alertas.push({ tela: 'rodadas', tag: 'Prazo', nivel: 'l', texto: `${dt} com 0% no Ciclo Avaliativo`, detalhe: detAv(`Ciclo Avaliativo · ${dt}`, l, GRUPO_AV) })
    })
  }

  return { nome, jornada, continuos, kpis, funil, gargalo, evolucao, porDir, gestores, nine, alertas }
}


// Carga e filtros compartilhados pelas duas telas
export function usePainel() {
  const [ano, setAno] = useState(new Date().getFullYear())
  const [d, setD] = useState<Dados | null>(null)
  const [lideres, setLideres] = useState<Record<string, string>>({})
  const [erro, setErro] = useState('')
  const [dir, setDir] = useState('')
  const [gestor, setGestor] = useState('')
  const [det, setDet] = useState<Detalhe | null>(null)

  useEffect(() => {
    setD(null); setErro('')
    Promise.all([
      rpc<Dados>('painel_estrategico', { p_ano: ano }),
      rpc<Dados['diario']>('diario_indicadores', { p_ano: ano }).catch(() => []),
      carregarLideres().catch(() => ({})),
    ]).then(([x, di, li]) => { setLideres(li); setD({ ...x, diario: di ?? [] }) }).catch((e) => setErro((e as Error).message))
  }, [ano])

  const dirDe = useMemo(() => montarDiretoriaDe(d?.pessoas ?? [], lideres), [d, lideres])
  const diretorias = useMemo(() => listaDiretorias(d?.pessoas ?? [], lideres), [d, lideres])
  const c = useMemo(() => (d ? calcular(d, dirDe, dir, gestor) : null), [d, dirDe, dir, gestor])
  const gestores = useMemo(() => {
    if (!d || !c) return []
    const ids = [...new Set(d.pessoas.filter((p) => !dir || dirDe(p.id).id === dir).map((p) => p.gestor_id).filter(Boolean))] as string[]
    return ids.map((g) => ({ id: g, nome: c.nome(g) })).sort((a, b) => a.nome.localeCompare(b.nome))
  }, [d, c, dir, dirDe])
  useEffect(() => { if (gestor && gestores.length && !gestores.some((g) => g.id === gestor)) setGestor('') }, [gestores, gestor])

  return { ano, setAno, d, c, erro, dir, setDir, gestor, setGestor, det, setDet, dirDe, diretorias, gestores }
}
export type Painel = ReturnType<typeof usePainel>

export function CabecalhoPainel({ pn, titulo, sub, raiz }: { pn: Painel; titulo: string; sub: string; raiz: RefObject<HTMLDivElement | null> }) {
  const { d, ano, setAno, dir, setDir, gestor, setGestor, diretorias, gestores } = pn
  return (
    <div className="cabecalho">
      <div><div className="migalha">Painel estratégico</div><h1>{titulo}</h1><span className="muted">{sub}</span></div>
      <div className="linha">
        <select value={ano} onChange={(e) => setAno(Number(e.target.value))} aria-label="Ano">
          {(d?.anos.length ? d.anos : [ano]).map((a) => <option key={a} value={a}>Ano: {a}</option>)}
        </select>
        {d && <select value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Diretoria"><option value="">Diretoria: todas</option>{diretorias.map((x) => <option key={x.id} value={x.id}>{x.titulo}</option>)}</select>}
        {d && <select value={gestor} onChange={(e) => setGestor(e.target.value)} aria-label="Gestor"><option value="">Gestor: todos</option>{gestores.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select>}
        <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : raiz.current?.requestFullscreen())}>Modo TV</button>
      </div>
    </div>
  )
}
