import { useEffect, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { Link } from 'react-router-dom'
import Paginacao, { usePagina } from '../../../components/Paginacao'
import { supabase, rpc, PESSOA_COLS, type Pessoa } from '../../../lib/supabase'

// Importação da base de colaboradores por planilha (Configuração > Importações).
// Compara pelo CPF, mostra o que muda e pede a validação campo a campo antes de gravar.
interface Diferenca { campo: string; rotulo: string; portal: string | null; planilha: string | null }
interface Linha { linha: number; situacao: string; mensagem: string | null; nome: string; cpf: string; diferencas?: Diferenca[] }
// Validação campo a campo: ficar com a planilha, manter o que está no portal ou editar o valor
type Modo = 'planilha' | 'portal' | 'editar'
type Decisao = { modo: Modo; valor?: string }
interface Previa { importacao_id: string; gravado: boolean; lidas: number; rejeitadas: number; rodadas_ajustadas?: number; resumo: Record<string, number>; linhas: Linha[] }
type PessoaLista = Pessoa & { user_id: string | null }

const COLUNAS: [string, string][] = [
  ['cpf', 'CPF'], ['nome', 'Nome'], ['email', 'E-mail'], ['cargo', 'Cargo'], ['data_admissao', 'Data de admissão'], ['area', 'Área'],
  ['perfil', 'Perfil de avaliação'], ['cpf_gestor', 'CPF do gestor'], ['gestor_nome', 'Nome do gestor'],
  ['cpf_gestor_secundario', 'CPF do gestor secundário'], ['gestor2_nome', 'Nome do gestor secundário'],
  ['cpf_bp', 'CPF do BP'], ['acesso_assistido', 'Acesso assistido (S/N)'],
]
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')
const SINONIMOS: Record<string, string> = Object.fromEntries([
  ...COLUNAS.map(([k, r]) => [normal(r), k]),
  ['email', 'email'], ['perfil', 'perfil'], ['cpfgestor', 'cpf_gestor'], ['gestor', 'cpf_gestor'],
  ['gestorsecundario', 'cpf_gestor_secundario'], ['cpfgestornivel', 'cpf_gestor_secundario'], ['cpfdogestornivel', 'cpf_gestor_secundario'],
  ['nomedogestor', 'gestor_nome'], ['nomegestor', 'gestor_nome'], ['gestordireto', 'gestor_nome'], ['nomedogestordireto', 'gestor_nome'],
  ['nomedogestorsecundario', 'gestor2_nome'], ['nomegestorsecundario', 'gestor2_nome'], ['gestornivel', 'gestor2_nome'], ['nomedogestornivel', 'gestor2_nome'], ['bp', 'cpf_bp'], ['acessoassistido', 'acesso_assistido'], ['assistido', 'acesso_assistido'], ['papel', 'papel'], ['dataadmissao', 'data_admissao'], ['admissao', 'data_admissao'], ['dtadmissao', 'data_admissao'],
])
// Data de admissão: célula de data do Excel vira AAAA-MM-DD; texto DD/MM/AAAA segue como está (o banco entende)
function dataIso(cru: unknown, texto: string) {
  if (cru instanceof Date && !isNaN(cru.getTime())) {
    return `${cru.getFullYear()}-${String(cru.getMonth() + 1).padStart(2, '0')}-${String(cru.getDate()).padStart(2, '0')}`
  }
  return texto.trim()
}
const SITUACAO: Record<string, [string, string]> = {
  novo: ['Novo', 'info'], alterado: ['Alterado', 'info'], aviso: ['Aviso', 'pend'], erro: ['Erro', 'erro'], inativar: ['Não veio na planilha', 'pend'],
}

export default function ImportarBase() {
  const [arquivo, setArquivo] = useState<string>('')
  const [linhas, setLinhas] = useState<Record<string, string>[]>([])
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [decisoes, setDecisoes] = useState<Record<number, Record<string, Decisao>>>({})
  const [validadas, setValidadas] = useState<Set<number>>(new Set())
  const [inativar, setInativar] = useState(false)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [base, setBase] = useState<PessoaLista[]>([])
  const [perfis, setPerfis] = useState<{ id: number; nome: string }[]>([])
  const input = useRef<HTMLInputElement>(null)

  async function carregarBase() {
    const { data } = await supabase.from('pessoas').select(`${PESSOA_COLS}, user_id`).order('nome')
    setBase((data as unknown as PessoaLista[]) ?? [])
  }
  useEffect(() => {
    carregarBase()
    supabase.from('perfis').select('id, nome').order('ordem').then(({ data }) => setPerfis((data as { id: number; nome: string }[]) ?? []))
  }, [])

  function baixarModelo() {
    const ws = XLSX.utils.aoa_to_sheet([COLUNAS.map(([, r]) => r), ['12345678909', 'Nome Sobrenome', 'nome@emais.com.br', 'Analista', '01/03/2024', 'Engenharia', 'Tático', '', 'Fulano de Tal', '', '', '', 'N']])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Pessoas')
    XLSX.writeFile(wb, 'modelo_pessoas_emais.xlsx')
  }

  async function lerArquivo(f: File) {
    setMsg(null); setPrevia(null); setDecisoes({}); setValidadas(new Set())
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true })
    // Aceita também o arquivo de backup: usa a aba Colaboradores, se existir, e acha a linha do cabeçalho (a que tem CPF).
    const nomeAba = wb.SheetNames.find((n) => normal(n) === 'colaboradores') ?? wb.SheetNames[0]
    const aba = wb.Sheets[nomeAba]
    const grade = XLSX.utils.sheet_to_json<unknown[]>(aba, { header: 1, defval: '', raw: false })
    const linhaCab = Math.max(0, grade.findIndex((r) => r.some((c) => normal(String(c)) === 'cpf')))
    const bruto = XLSX.utils.sheet_to_json<Record<string, unknown>>(aba, { defval: '', raw: false, range: linhaCab })
    const crus = XLSX.utils.sheet_to_json<Record<string, unknown>>(aba, { defval: '', raw: true, range: linhaCab })
    const mapeadas = bruto.map((l, i) => {
      const o: Record<string, string> = {}
      Object.entries(l).forEach(([k, v]) => {
        const chave = SINONIMOS[normal(k)]
        if (!chave) return
        o[chave] = chave === 'data_admissao' ? dataIso(crus[i]?.[k], String(v ?? '')) : String(v ?? '').trim()
      })
      // Se veio nome (letras) na coluna de CPF do gestor, trata como nome
      if (/[a-zA-Z]/.test(o.cpf_gestor ?? '')) { o.gestor_nome = o.gestor_nome || o.cpf_gestor; o.cpf_gestor = '' }
      if (/[a-zA-Z]/.test(o.cpf_gestor_secundario ?? '')) { o.gestor2_nome = o.gestor2_nome || o.cpf_gestor_secundario; o.cpf_gestor_secundario = '' }
      // E o contrário: só números na coluna de nome vira CPF
      if (o.gestor_nome && !/[a-zA-Z]/.test(o.gestor_nome) && !o.cpf_gestor) { o.cpf_gestor = o.gestor_nome; o.gestor_nome = '' }
      if (o.gestor2_nome && !/[a-zA-Z]/.test(o.gestor2_nome) && !o.cpf_gestor_secundario) { o.cpf_gestor_secundario = o.gestor2_nome; o.gestor2_nome = '' }
      return o
    }).filter((o) => Object.values(o).some(Boolean))
    if (!mapeadas.length || !('cpf' in mapeadas[0])) { setMsg({ t: 'Não encontrei a coluna CPF. Use a planilha modelo.', c: 'erro' }); return }
    setArquivo(f.name); setLinhas(mapeadas)
    try { setPrevia(await rpc<Previa>('importar_pessoas', { p_linhas: mapeadas, p_arquivo: f.name, p_confirmar: false, p_inativar_ausentes: false })) }
    catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) }
  }

  async function gravar() {
    const qtdInativar = previa?.resumo?.inativar ?? 0
    if (inativar && qtdInativar > 0 && !window.confirm(`Confirma inativar ${qtdInativar} pessoas que não vieram na planilha? Elas saem das próximas rodadas.`)) return
    try {
      const r = await rpc<Previa>('importar_pessoas', { p_linhas: aplicarDecisoes(), p_arquivo: arquivo, p_confirmar: true, p_inativar_ausentes: inativar })
      setMsg({ t: `Base atualizada: ${r.lidas - r.rejeitadas} ${r.lidas - r.rejeitadas === 1 ? 'pessoa gravada' : 'pessoas gravadas'}${r.rejeitadas ? `, ${r.rejeitadas} com erro ficaram de fora` : ''}${inativar && qtdInativar ? `, ${qtdInativar} inativadas` : ''}${r.rodadas_ajustadas ? `. Rodadas abertas ajustadas para quem mudou (${r.rodadas_ajustadas})` : ''}.`, c: 'ok' })
      setPrevia(null); setLinhas([]); setArquivo(''); setInativar(false); setDecisoes({}); setValidadas(new Set()); if (input.current) input.current.value = ''; carregarBase()
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) }
  }

  // Planilha final: aplica o que o RH decidiu na validação de cada diferença
  function aplicarDecisoes() {
    return linhas.map((orig, i) => {
      const ds = decisoes[i + 1]
      if (!ds) return orig
      const row: Record<string, unknown> = { ...orig }
      const manter: string[] = []
      Object.entries(ds).forEach(([campo, d]) => {
        if (d.modo === 'portal') { manter.push(campo); return }
        if (d.modo !== 'editar') return
        const v = d.valor ?? ''
        if (campo === 'gestor' || campo === 'gestor2') {
          const [kId, kCpf, kNome] = campo === 'gestor' ? ['gestor_id', 'cpf_gestor', 'gestor_nome'] : ['gestor2_id', 'cpf_gestor_secundario', 'gestor2_nome']
          row[kCpf] = ''; row[kId] = v; row[kNome] = v ? '' : 'nenhum'
        } else if (campo === 'acesso_assistido') row.acesso_assistido = v === 'Sim' ? 'S' : 'N'
        else row[campo] = v
      })
      if (manter.length) row._manter = manter
      return row
    })
  }
  const comDif = (previa?.linhas ?? []).filter((l) => l.linha > 0 && l.situacao !== 'erro' && (l.diferencas?.length ?? 0) > 0)
  const faltam = comDif.filter((l) => !validadas.has(l.linha)).length
  const decidir = (linha: number, campo: string, d: Decisao) => {
    setDecisoes((x) => ({ ...x, [linha]: { ...(x[linha] ?? {}), [campo]: d } }))
    setValidadas((v) => { const n = new Set(v); n.delete(linha); return n })
  }


  const pagPrevia = usePagina(previa?.linhas ?? [], [previa])
  const r = previa?.resumo ?? {}
  const validas = previa ? previa.lidas - previa.rejeitadas : 0

  return (
    <>
      {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}
      <div className="linha entre">
        <span className="muted">Atualiza a base pelo CPF: inclui quem é novo, altera quem mudou e, se você marcar, inativa quem não veio. Quem mudou de gestor já é ajustado nas rodadas abertas. Para ver e editar a base, use <Link to="/rh/pessoas">Base de colaboradores</Link>.</span>
        <button onClick={baixarModelo}>Baixar modelo</button>
      </div>
      {(
        <div className="grade" style={{ ['--min' as string]: '340px' }}>
          <section className="card">
            <h2>1. Envie a planilha</h2>
            <label className="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) lerArquivo(f) }}>
              <strong>Solte o arquivo .xlsx ou .csv aqui</strong>
              <span className="muted">ou clique para escolher</span>
              <input ref={input} type="file" accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files?.[0] && lerArquivo(e.target.files[0])} />
            </label>
            {arquivo && <div className="aviso ok">{arquivo} · {linhas.length} linhas lidas</div>}
            <div className="muted">Colunas: {COLUNAS.map(([, c]) => c).join(' · ')}</div>
            <div className="muted">Gestor e gestor secundário: informe o CPF <b>ou</b> o nome completo. Se vierem os dois, vale o CPF.</div>
          </section>
          <section className="card">
            <h2>2. Confira antes de gravar</h2>
            {!previa ? <p className="muted">Nada é gravado antes da sua confirmação. O sistema compara com a base atual pelo CPF.</p> : (
              <>
                <div className="grade" style={{ ['--min' as string]: '120px' }}>
                  <Numero n={r.sem_alteracao ?? 0} t="sem alteração" c="ok" />
                  <Numero n={(r.novo ?? 0) + (r.alterado ?? 0)} t="novos ou alterados" c="info" />
                  <Numero n={(r.aviso ?? 0) + (r.inativar ?? 0)} t="avisos" c="pend" />
                  <Numero n={r.erro ?? 0} t="erros (não entram)" c="erro" />
                </div>
                {(r.inativar ?? 0) > 0 && (
                  <label className="linha" style={{ fontSize: 14 }}>
                    <input type="checkbox" checked={inativar} onChange={(e) => setInativar(e.target.checked)} style={{ minHeight: 0, width: 20, height: 20 }} />
                    Inativar as {r.inativar} pessoas que não vieram na planilha
                  </label>
                )}
                <div className="linha">
                  <button className="primario" onClick={gravar} disabled={validas === 0 || faltam > 0} title={faltam ? 'Valide as diferenças com o portal antes de gravar' : undefined}>Gravar {validas} linhas válidas</button>
                  {faltam > 0 && <span className="pill pend">Faltam {faltam} {faltam === 1 ? 'pessoa' : 'pessoas'} para validar</span>}
                  <button onClick={() => { setPrevia(null); setLinhas([]); setArquivo('') }}>Cancelar</button>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {previa && previa.linhas.length > 0 && (
        <section className="card">
          <h2>O que vai mudar</h2>
          <div className="tabela-box"><table>
            <thead><tr><th>Situação</th><th>Linha</th><th>Colaborador</th><th>CPF</th><th>O que o sistema encontrou</th></tr></thead>
            <tbody>{pagPrevia.fatia.map((l, i) => (
              <tr key={i}><td><span className={`pill ${SITUACAO[l.situacao]?.[1]}`}>{SITUACAO[l.situacao]?.[0] ?? l.situacao}</span></td>
                <td>{l.linha || '—'}</td><td><strong>{l.nome}</strong></td><td className="muted">{l.cpf}</td><td>{l.mensagem ?? (l.situacao === 'novo' ? 'Pessoa nova' : l.diferencas?.length ? `Muda: ${l.diferencas.map((d) => d.rotulo.toLowerCase()).join(', ')}` : 'Dados atualizados')}</td></tr>
            ))}</tbody>
          </table></div>
          <Paginacao total={previa.linhas.length} pagina={pagPrevia.pagina} onPagina={pagPrevia.setPagina} nome="linhas" />
        </section>
      )}

      {previa && comDif.length > 0 && (
        <ValidarDiferencas linhas={comDif} decisoes={decisoes} validadas={validadas} perfis={perfis}
          pessoas={base.filter((p) => p.ativo)} onDecidir={decidir}
          onValidar={(ls) => setValidadas((v) => { const n = new Set(v); ls.forEach((l) => n.add(l)); return n })} />
      )}

    </>
  )
}

function Numero({ n, t, c }: { n: number; t: string; c: string }) {
  return <div style={{ borderRadius: 12, padding: 14, background: `var(--${c}-bg)`, color: `var(--${c})` }}><div style={{ fontSize: 26, fontWeight: 700 }}>{n}</div><div style={{ fontSize: 13 }}>{t}</div></div>
}

// Validação da importação: para cada pessoa que já está no portal e chega diferente na planilha,
// mostra campo a campo o que está no portal e o que vem na planilha. O RH escolhe ou edita e valida.
function ValidarDiferencas({ linhas, decisoes, validadas, perfis, pessoas, onDecidir, onValidar }: {
  linhas: Linha[]; decisoes: Record<number, Record<string, Decisao>>; validadas: Set<number>
  perfis: { id: number; nome: string }[]; pessoas: Pessoa[]
  onDecidir: (linha: number, campo: string, d: Decisao) => void; onValidar: (linhas: number[]) => void
}) {
  const [soPendentes, setSoPendentes] = useState(true)
  const lista = soPendentes ? linhas.filter((l) => !validadas.has(l.linha)) : linhas
  const pag = usePagina(lista, [soPendentes, lista.length])
  const fmt = (campo: string, v: string | null) => (v == null || v === '' ? '(vazio)' : campo === 'data_admissao' ? v.split('-').reverse().join('/') : v)
  const editor = (l: Linha, d: Diferenca, dec: Decisao) => {
    const valor = dec.valor ?? ''
    const set = (v: string) => onDecidir(l.linha, d.campo, { modo: 'editar', valor: v })
    if (d.campo === 'data_admissao') return <input type="date" value={valor} onChange={(e) => set(e.target.value)} aria-label={`${d.rotulo} de ${l.nome}`} />
    if (d.campo === 'perfil') return <select value={valor} onChange={(e) => set(e.target.value)} aria-label={`${d.rotulo} de ${l.nome}`}><option value="">Escolha o perfil</option>{perfis.map((p) => <option key={p.id} value={p.nome}>{p.nome}</option>)}</select>
    if (d.campo === 'acesso_assistido') return <select value={valor} onChange={(e) => set(e.target.value)} aria-label={`${d.rotulo} de ${l.nome}`}><option value="Não">Não</option><option value="Sim">Sim</option></select>
    if (d.campo === 'gestor' || d.campo === 'gestor2') return (
      <select value={valor} onChange={(e) => set(e.target.value)} aria-label={`${d.rotulo} de ${l.nome}`}>
        <option value="">Sem gestor</option>
        {pessoas.filter((p) => p.nome !== l.nome).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
      </select>
    )
    return <input value={valor} onChange={(e) => set(e.target.value)} maxLength={200} aria-label={`${d.rotulo} de ${l.nome}`} />
  }
  return (
    <section className="card">
      <div className="linha entre" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div><h2>3. Valide as diferenças com o portal</h2>
          <span className="muted">{linhas.length} {linhas.length === 1 ? 'pessoa chega' : 'pessoas chegam'} diferente do cadastro atual. Para cada campo, fique com a planilha, mantenha o portal ou edite. A gravação só libera depois de validar todas.</span></div>
        <div className="linha">
          <label className="linha" style={{ fontSize: 14 }}><input type="checkbox" checked={soPendentes} onChange={(e) => setSoPendentes(e.target.checked)} style={{ minHeight: 0, width: 18, height: 18 }} /> Só as que faltam validar</label>
          <button className="pequeno" onClick={() => onValidar(linhas.filter((l) => !validadas.has(l.linha)).map((l) => l.linha))}>Validar todas como estão</button>
        </div>
      </div>
      {lista.length === 0 && <div className="aviso ok">Todas as diferenças foram validadas. Pode gravar.</div>}
      {pag.fatia.map((l) => {
        const ds = decisoes[l.linha] ?? {}
        const incompleta = l.diferencas!.some((d) => ds[d.campo]?.modo === 'editar' && d.campo !== 'gestor' && d.campo !== 'gestor2' && !ds[d.campo]?.valor)
        return (
          <div key={l.linha} className={`validar-pessoa${validadas.has(l.linha) ? ' ok' : ''}`}>
            <div className="linha entre" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div><strong>{l.nome}</strong> <span className="muted">· linha {l.linha} · {l.cpf}</span></div>
              {validadas.has(l.linha)
                ? <span className="pill ok">Validada</span>
                : <button className="primario pequeno" disabled={incompleta} title={incompleta ? 'Preencha o valor editado' : undefined} onClick={() => onValidar([l.linha])}>Validar</button>}
            </div>
            <div className="tabela-box"><table>
              <thead><tr><th>Campo</th><th>No portal</th><th>Na planilha</th><th>Usar</th></tr></thead>
              <tbody>{l.diferencas!.map((d) => {
                const dec = ds[d.campo] ?? { modo: 'planilha' as Modo }
                return (
                  <tr key={d.campo}>
                    <td><strong>{d.rotulo}</strong></td>
                    <td className={dec.modo === 'portal' ? 'escolhido' : 'muted'}>{fmt(d.campo, d.portal)}</td>
                    <td className={dec.modo === 'planilha' ? 'escolhido' : 'muted'}>{fmt(d.campo, d.planilha)}</td>
                    <td>
                      <div className="seg" role="radiogroup" aria-label={`O que usar em ${d.rotulo}`}>
                        {(['planilha', 'portal', 'editar'] as Modo[]).map((m) => (
                          <button key={m} type="button" role="radio" aria-checked={dec.modo === m}
                            onClick={() => onDecidir(l.linha, d.campo, m === 'editar'
                              ? { modo: 'editar', valor: d.campo === 'gestor' || d.campo === 'gestor2' ? (pessoas.find((p) => p.nome === (d.planilha ?? d.portal))?.id ?? '') : d.campo === 'perfil' || d.campo === 'acesso_assistido' ? (d.planilha ?? d.portal ?? '') : (d.planilha ?? '') }
                              : { modo: m })}>
                            {m === 'planilha' ? 'Planilha' : m === 'portal' ? 'Portal' : 'Editar'}
                          </button>
                        ))}
                      </div>
                      {dec.modo === 'editar' && <div style={{ marginTop: 6 }}>{editor(l, d, dec)}</div>}
                    </td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          </div>
        )
      })}
      <Paginacao total={lista.length} pagina={pag.pagina} onPagina={pag.setPagina} nome="pessoas" />
    </section>
  )
}

