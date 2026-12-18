import { Fragment, useState } from 'react'
import * as XLSX from 'xlsx'
import { rpc } from '../lib/supabase'
import { data } from '../lib/format'
import Paginacao, { usePagina } from './Paginacao'
import { SITUACAO, type StatusPdi } from './PdiComum'

// Importação do PDI exportado da Mindsight: arquivo de objetivos e arquivo de tarefas.
// Padrão para todas as rodadas: o sistema reconhece as colunas pelo nome.
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')

const COL_OBJ: Record<string, string> = {
  codigodoparticipante: 'cpf', nomedoparticipante: 'nome_participante', codigo: 'codigo', nome: 'nome', descricao: 'descricao',
  datadeinicio: 'inicio', datafinal: 'fim', status: 'status', codigodoautor: 'cpf_autor', nomedoautor: 'nome_autor', tipo: 'tipo', ano: 'ano',
}
const COL_TAR: Record<string, string> = {
  codigodoparticipante: 'cpf', nomedoparticipante: 'nome_participante', codigo: 'codigo', nome: 'nome_objetivo', descricao: 'descricao_objetivo',
  datadeinicio: 'inicio_objetivo', datafinal: 'fim_objetivo', codigodatarefa: 'codigo_tarefa', nomedatarefa: 'nome', descricaodatarefa: 'descricao',
  statusdatarefa: 'status', datadeiniciodatarefa: 'inicio', datafinaldatarefa: 'fim', ordenacaodatarefa: 'ordem',
  codigodoautor: 'cpf_autor', nomedoautor: 'nome_autor',
}

type Linha = Record<string, string>
interface Arquivo { nome: string; aba: string; tipo: 'objetivos' | 'tarefas'; linhas: Linha[] }
interface PorPessoa {
  nome: string; cpf: string; na_base: boolean; ativo: boolean | null; objetivos: number; concluidos: number; tarefas: number; tarefas_concluidas: number
  itens: { nome: string; inicio: string; fim: string; status: StatusPdi; tarefas: number }[]
}
interface Previa {
  objetivos: number; objetivos_recriados: number; tarefas: number; pessoas: number
  status_objetivos: Record<string, number>; status_tarefas: Record<string, number>
  status_origem_objetivos: Record<string, number>; status_origem_tarefas: Record<string, number>
  fora_da_base: { nome: string; cpf: string }[]; inativos_na_base: string[]; cpf_invalido: string[]
  datas_invertidas: { pessoa: string; item: string; tipo: string }[]; autor_diferente: number; ja_importados: number
  por_pessoa: PorPessoa[]
  gravado?: boolean; pessoas_novas?: number; objetivos_novos?: number; objetivos_atualizados?: number; tarefas_novas?: number; tarefas_atualizadas?: number
}

function texto(v: unknown): string {
  if (v == null) return ''
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
  return String(v)
}

async function lerArquivo(f: File): Promise<Arquivo[]> {
  const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true })
  const achados: Arquivo[] = []
  for (const aba of wb.SheetNames) {
    const brutas = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[aba], { defval: '', raw: true })
    if (!brutas.length) continue
    const cols = Object.keys(brutas[0]).map(normal)
    if (!cols.includes('codigodoparticipante') || !cols.includes('codigo')) continue
    const tipo = cols.includes('codigodatarefa') ? 'tarefas' : cols.includes('status') ? 'objetivos' : null
    if (!tipo) continue
    const mapa = tipo === 'tarefas' ? COL_TAR : COL_OBJ
    const linhas = brutas.map((b) => {
      const o: Linha = {}
      for (const [k, v] of Object.entries(b)) { const c = mapa[normal(k)]; if (c) o[c] = texto(v).trim() }
      return o
    }).filter((l) => l.codigo)
    achados.push({ nome: f.name, aba, tipo, linhas })
  }
  return achados
}

const ROT: Record<string, string> = { concluido: 'Concluído', em_andamento: 'Em andamento', nao_iniciado: 'Não iniciado' }

export default function ImportarPdi({ onFechar, onImportou }: { onFechar?: () => void; onImportou?: () => void }) {
  const [arquivos, setArquivos] = useState<Arquivo[]>([])
  const [ano, setAno] = useState<number>(new Date().getFullYear())
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [busca, setBusca] = useState('')
  const [aberta, setAberta] = useState<string | null>(null)

  const objetivos = arquivos.filter((a) => a.tipo === 'objetivos').flatMap((a) => a.linhas)
  const tarefas = arquivos.filter((a) => a.tipo === 'tarefas').flatMap((a) => a.linhas)

  async function escolher(files: FileList | null) {
    if (!files?.length) return
    setMsg(null); setPrevia(null)
    try {
      const lidos = (await Promise.all([...files].map(lerArquivo))).flat()
      if (!lidos.length) return setMsg({ t: 'Nenhuma planilha no padrão da Mindsight (colunas "Código do participante" e "Código") foi encontrada.', c: 'erro' })
      const todos = [...arquivos.filter((a) => !lidos.some((l) => l.tipo === a.tipo)), ...lidos]
      setArquivos(todos)
      // ano sugerido: coluna ANO, nome do arquivo ou ano de início mais comum
      const anoCol = todos.flatMap((a) => a.linhas.map((l) => l.ano)).find((x) => /^20\d{2}$/.test(x ?? ''))
      const anoNome = todos.map((a) => `${a.nome} ${a.aba}`.match(/20\d{2}/)?.[0]).find(Boolean)
      const cont: Record<string, number> = {}
      todos.flatMap((a) => a.linhas).forEach((l) => { const y = (l.inicio_objetivo || l.inicio || '').slice(0, 4); if (/^20\d{2}$/.test(y)) cont[y] = (cont[y] ?? 0) + 1 })
      const anoInicio = Object.entries(cont).sort((a, b) => b[1] - a[1])[0]?.[0]
      setAno(Number(anoCol ?? anoNome ?? anoInicio ?? new Date().getFullYear()))
    } catch (e) { setMsg({ t: `Não consegui ler o arquivo: ${(e as Error).message}`, c: 'erro' }) }
  }

  async function chamar(gravar: boolean) {
    setOcupado(true); setMsg(null)
    try {
      const r = await rpc<Previa>('importar_pdi', { p_ano: ano, p_objetivos: objetivos, p_tarefas: tarefas, p_gravar: gravar })
      setPrevia(r)
      if (gravar) {
        setMsg({ t: `PDI ${ano} importado: ${r.objetivos_novos} objetivos novos e ${r.objetivos_atualizados} atualizados, ${r.tarefas_novas} tarefas novas e ${r.tarefas_atualizadas} atualizadas${r.pessoas_novas ? `, ${r.pessoas_novas} pessoa(s) fora da base entraram como inativas` : ''}.`, c: 'ok' })
        onImportou?.()
      }
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) } finally { setOcupado(false) }
  }

  const pessoas = (previa?.por_pessoa ?? []).filter((p) => !busca || normal(p.nome).includes(normal(busca)))
  const pag = usePagina(pessoas, [busca, previa])

  return (
    <section className="card">
      <div className="linha entre">
        <div><h2>Importar PDI da Mindsight</h2>
          <span className="muted">Envie a exportação de objetivos e a de tarefas da mesma rodada. As colunas são reconhecidas pelo nome. Nada é gravado antes de você conferir. Importar de novo o mesmo arquivo atualiza, sem duplicar. Depois de gravar, o acompanhamento fica em PDI dos colaboradores.</span></div>
        {onFechar && <button className="pequeno" onClick={onFechar}>Fechar</button>}
      </div>
      {msg && <div className={`aviso ${msg.c}`} role="status">{msg.t}</div>}

      <div className="grade" style={{ ['--min' as string]: '220px' }}>
        <label className="campo">Arquivos (.xlsx)<input type="file" accept=".xlsx,.xls" multiple onChange={(e) => { escolher(e.target.files); e.currentTarget.value = '' }} /></label>
        <label className="campo">Rodada de PDI (ano)<input type="number" min={2000} max={2100} value={ano} onChange={(e) => { setAno(Number(e.target.value)); setPrevia(null) }} /></label>
      </div>
      {arquivos.length > 0 && (
        <div className="linha">
          {arquivos.map((a) => <span key={a.tipo} className="pill info">{a.tipo === 'objetivos' ? 'Objetivos' : 'Tarefas'}: {a.nome}{a.aba && !/^sheet\d*$/i.test(a.aba) ? ` (aba ${a.aba})` : ''} · {a.linhas.length} linhas</span>)}
          {!arquivos.some((a) => a.tipo === 'objetivos') && <span className="pill pend">Falta o arquivo de objetivos: os objetivos serão recriados a partir das tarefas</span>}
          {!arquivos.some((a) => a.tipo === 'tarefas') && <span className="pill pend">Sem arquivo de tarefas: entram só os objetivos</span>}
        </div>
      )}
      <div className="linha"><button onClick={() => chamar(false)} disabled={ocupado || !arquivos.length}>{ocupado && !previa ? 'Conferindo…' : 'Conferir'}</button></div>

      {previa && <>
        <h3 style={{ margin: 0 }}>Conferência do PDI {ano}{previa.gravado ? ' (gravado)' : ''}</h3>
        <div className="grade" style={{ ['--min' as string]: '150px' }}>
          <div className="kpi-filtro"><span className="muted">Pessoas</span><b>{previa.pessoas}</b></div>
          <div className="kpi-filtro"><span className="muted">Objetivos</span><b>{previa.objetivos}</b>{previa.objetivos_recriados > 0 && <span className="muted">{previa.objetivos_recriados} recriados pelas tarefas</span>}</div>
          <div className="kpi-filtro"><span className="muted">Tarefas</span><b>{previa.tarefas}</b></div>
          <div className="kpi-filtro"><span className="muted">Já importados antes</span><b>{previa.ja_importados}</b><span className="muted">serão atualizados</span></div>
        </div>
        <div className="tabela-box"><table>
          <thead><tr><th>Status na Mindsight</th><th className="c">Objetivos</th><th className="c">Tarefas</th><th>Como entra no portal</th></tr></thead>
          <tbody>{[...new Set([...Object.keys(previa.status_origem_objetivos), ...Object.keys(previa.status_origem_tarefas)])].map((s) => {
            const n = normal(s)
            const vira = /conclu|fechad|finaliz/.test(n) ? 'concluido' : /andamento|abert|atras/.test(n) ? 'em_andamento' : 'nao_iniciado'
            return <tr key={s}><td>{s}</td><td className="c">{previa.status_origem_objetivos[s] ?? 0}</td><td className="c">{previa.status_origem_tarefas[s] ?? 0}</td>
              <td>{ROT[vira]}{/atras/.test(n) && <span className="muted"> (o portal mostra "Em atraso" pela data final)</span>}</td></tr>
          })}</tbody>
        </table></div>
        {previa.fora_da_base.length > 0 && <div className="aviso pend">{previa.fora_da_base.length} pessoa(s) fora da base entram como inativas, só para guardar o histórico: {previa.fora_da_base.map((p) => p.nome).join(', ')}.</div>}
        {previa.inativos_na_base.length > 0 && <div className="aviso pend">{previa.inativos_na_base.length} pessoa(s) estão inativas na base e o PDI entra como histórico: {previa.inativos_na_base.join(', ')}.</div>}
        {previa.cpf_invalido.length > 0 && <div className="aviso erro">{previa.cpf_invalido.length} pessoa(s) com CPF inválido ficam de fora: {previa.cpf_invalido.join(', ')}.</div>}
        {previa.datas_invertidas.length > 0 && <div className="aviso pend">Data final antes do início (as datas foram invertidas): {previa.datas_invertidas.map((d) => `${d.pessoa}, ${d.tipo} "${d.item}"`).join('; ')}.</div>}
        {previa.autor_diferente > 0 && <div className="aviso info">{previa.autor_diferente} objetivo(s) foram criados por outra pessoa (o gestor, por exemplo). O "Criado por" mantém o autor da Mindsight.</div>}

        <div className="linha entre"><strong>Por pessoa</strong><input type="search" placeholder="Buscar pessoa" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar pessoa" style={{ maxWidth: 280 }} /></div>
        <div className="tabela-box"><table>
          <thead><tr><th>Pessoa</th><th className="c">Objetivos</th><th className="c">Concluídos</th><th className="c">Tarefas</th><th className="c">Tarefas concluídas</th><th /></tr></thead>
          <tbody>{pag.fatia.map((p) => (<Fragment key={p.cpf}>
            <tr>
              <td><strong>{p.nome}</strong>{!p.na_base ? <span className="pill pend" style={{ marginLeft: 6 }}>Fora da base</span> : p.ativo === false ? <span className="pill neutro" style={{ marginLeft: 6 }}>Inativo</span> : null}</td>
              <td className="c">{p.objetivos}</td><td className="c">{p.concluidos}</td><td className="c">{p.tarefas}</td><td className="c">{p.tarefas_concluidas}</td>
              <td style={{ textAlign: 'right' }}><button className="pequeno" onClick={() => setAberta(aberta === p.cpf ? null : p.cpf)}>{aberta === p.cpf ? 'Fechar' : 'Ver objetivos'}</button></td>
            </tr>
            {aberta === p.cpf && <tr><td colSpan={6}>
              <ul className="lista-curta">{p.itens.map((i, k) => <li key={k}><strong>{i.nome}</strong> · {data(i.inicio)} a {data(i.fim)} · {SITUACAO[i.status].rotulo} · {i.tarefas} tarefa(s)</li>)}</ul>
            </td></tr>}
          </Fragment>))}</tbody>
        </table></div>
        <Paginacao total={pessoas.length} pagina={pag.pagina} onPagina={pag.setPagina} nome="pessoas" />
        {!previa.gravado && <div className="linha"><button className="primario" disabled={ocupado} onClick={() => chamar(true)}>{ocupado ? 'Gravando…' : `Gravar PDI ${ano}`}</button></div>}
      </>}
    </section>
  )
}
