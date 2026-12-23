import { useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import { rpc, supabase } from '../lib/supabase'

// Importações do Programa de Sucessão.
// cargos: planilha de mapeamento de cargos críticos (aba com CARGO, SETOR, NÍVEL AVD e os critérios 1 a 6). O salário não é lido.
// teste: resultado do teste Mindsight (SUCESSOR ou NOME, MATCH, FIT CULTURAL e os atributos). Casado pelo nome na base.
const normal = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()
const numero = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'))
  return isNaN(n) ? null : Math.round(n * 100) / 100
}
type Celula = string | number | null

interface Aba { nome: string; linhas: Record<string, unknown>[]; colunas: string[] }

// Acha a linha de cabeçalho (a primeira que tem as colunas exigidas) e devolve as linhas abaixo dela
function lerAbas(wb: XLSX.WorkBook, exige: (cols: string[]) => boolean): Aba[] {
  const r: Aba[] = []
  for (const nome of wb.SheetNames) {
    const m = XLSX.utils.sheet_to_json<Celula[]>(wb.Sheets[nome], { header: 1, defval: null, raw: true, blankrows: false })
    const i = m.findIndex((l) => exige(l.map(normal)))
    if (i < 0) continue
    const cab = m[i].map((c) => String(c ?? '').trim())
    const linhas = m.slice(i + 1).map((l) => Object.fromEntries(cab.map((c, j) => [c, l[j]])) as Record<string, unknown>)
    r.push({ nome, linhas, colunas: cab })
  }
  return r
}

interface PreviaCargos { linhas: number; novos: number; alterados: number; criticos: number; sem_cargo_na_base: string[]; gravado?: boolean }
interface PreviaTeste {
  linhas: number; gravado?: boolean; ambiguos: string[]; nao_encontrados: string[]
  encontrados: { nome: string; match: number | null; fit: number | null; antes_match: number | null; antes_fit: number | null; indicado: boolean }[]
}

export default function ImportarSucessao({ tipo }: { tipo: 'cargos' | 'teste' }) {
  const [abas, setAbas] = useState<Aba[]>([])
  const [abaSel, setAbaSel] = useState('')
  const [arquivo, setArquivo] = useState('')
  const [erro, setErro] = useState('')
  const [previa, setPrevia] = useState<PreviaCargos | PreviaTeste | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [anos, setAnos] = useState<number[]>([])
  const [ano, setAno] = useState(new Date().getFullYear())

  useEffect(() => {
    setAbas([]); setPrevia(null); setErro(''); setArquivo('')
    if (tipo === 'teste') supabase.from('rodadas').select('ano').eq('tipo', 'avaliativo').neq('status', 'historica').then(({ data }) => {
      const a = [...new Set([new Date().getFullYear(), ...((data as { ano: number }[]) ?? []).map((x) => x.ano)])].sort((x, y) => y - x)
      setAnos(a); setAno(a.find((x) => x <= new Date().getFullYear()) ?? a[0])
    })
  }, [tipo])

  async function ler(f: File) {
    setErro(''); setPrevia(null); setArquivo(f.name)
    try {
      const wb = XLSX.read(await f.arrayBuffer())
      const achadas = tipo === 'cargos'
        ? lerAbas(wb, (c) => c.includes('CARGO') && ['1', '2', '3', '4', '5', '6'].every((n) => c.includes(n)))
        : lerAbas(wb, (c) => c.some((x) => x === 'MATCH') && c.some((x) => x === 'SUCESSOR' || x === 'NOME' || x === 'NOME POTENCIAL SUCESSOR'))
      if (!achadas.length) throw new Error(tipo === 'cargos'
        ? 'Não achei uma aba com as colunas CARGO e os critérios 1 a 6 (como a aba "Base" da planilha de mapeamento).'
        : 'Não achei uma aba com as colunas SUCESSOR (ou NOME) e MATCH.')
      setAbas(achadas); setAbaSel(achadas[0].nome)
    } catch (e) { setErro((e as Error).message) }
  }

  function linhasParaEnviar() {
    const a = abas.find((x) => x.nome === abaSel); if (!a) return []
    const col = (pred: (n: string) => boolean) => a.colunas.find((c) => pred(normal(c)))
    if (tipo === 'cargos') {
      const cCargo = col((n) => n === 'CARGO')!, cSetor = col((n) => n === 'SETOR'), cNivel = col((n) => n.startsWith('NIVEL'))
      return a.linhas.filter((l) => normal(l[cCargo])).map((l) => ({
        cargo: String(l[cCargo]).trim(), setor: cSetor ? String(l[cSetor] ?? '').trim() : null, nivel: cNivel ? String(l[cNivel] ?? '').trim() : null,
        ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`c${i}`, numero(l[col((n) => n === String(i))!]) ?? 0])),
      }))
    }
    const cNome = col((n) => n === 'SUCESSOR' || n === 'NOME' || n === 'NOME POTENCIAL SUCESSOR')!
    const cMatch = col((n) => n === 'MATCH')!, cFit = col((n) => n.startsWith('FIT'))
    const fora = new Set([cNome, cMatch, cFit, col((n) => n.startsWith('PRONTID'))].filter(Boolean))
    return a.linhas
      .filter((l) => { const n = normal(l[cNome]); return n && !['HABILIDADE', 'MEDIA SUPERA'].includes(n) && numero(l[cMatch]) != null })
      .map((l) => ({
        nome: String(l[cNome]).trim(), match: numero(l[cMatch]), fit: cFit ? numero(l[cFit]) : null,
        atributos: Object.fromEntries(a.colunas.filter((c) => c && !fora.has(c) && numero(l[c]) != null).map((c) => [c, numero(l[c])])),
      }))
  }

  async function enviar(gravar: boolean) {
    setOcupado(true); setErro('')
    try {
      const linhas = linhasParaEnviar()
      if (!linhas.length) throw new Error('Nenhuma linha válida nessa aba.')
      const r = tipo === 'cargos'
        ? await rpc<PreviaCargos>('importar_cargos_criticos', { p_linhas: linhas, p_gravar: gravar })
        : await rpc<PreviaTeste>('importar_teste_sucessao', { p_ano: ano, p_linhas: linhas, p_gravar: gravar })
      setPrevia(r)
    } catch (e) { setErro((e as Error).message) } finally { setOcupado(false) }
  }

  const pc = tipo === 'cargos' ? (previa as PreviaCargos | null) : null
  const pt = tipo === 'teste' ? (previa as PreviaTeste | null) : null
  return (
    <section className="card">
      <h2>{tipo === 'cargos' ? 'Cargos críticos (Sucessão)' : 'Teste Mindsight (Sucessão)'}</h2>
      <span className="muted">{tipo === 'cargos'
        ? 'Use a planilha de mapeamento de cargos críticos. O sistema lê a aba com CARGO, SETOR, NÍVEL AVD e os critérios 1 a 6. A coluna de salário não é lida nem gravada.'
        : 'Use a planilha com o resultado do teste (ex.: Lacunas Perfil). O sistema lê SUCESSOR (ou NOME), MATCH, FIT CULTURAL e os atributos, e encontra cada pessoa pelo nome na base.'}</span>
      <div className="linha">
        {tipo === 'teste' && <label className="campo" style={{ width: 180 }}>Ciclo AVD<select value={ano} onChange={(e) => { setAno(Number(e.target.value)); setPrevia(null) }}>{anos.map((a) => <option key={a} value={a}>{a}</option>)}</select></label>}
        <label className="campo" style={{ flex: '1 1 260px' }}>Planilha (.xlsx)
          <input type="file" accept=".xlsx,.xls" onChange={(e) => e.target.files?.[0] && ler(e.target.files[0])} />
        </label>
        {abas.length > 1 && <label className="campo" style={{ flex: '1 1 200px' }}>Aba<select value={abaSel} onChange={(e) => { setAbaSel(e.target.value); setPrevia(null) }}>{abas.map((a) => <option key={a.nome}>{a.nome}</option>)}</select></label>}
      </div>
      {arquivo && abas.length > 0 && !previa?.gravado && (
        <div className="linha"><button onClick={() => enviar(false)} disabled={ocupado}>{ocupado ? 'Conferindo…' : 'Conferir'}</button>
          {previa && <button className="primario" onClick={() => enviar(true)} disabled={ocupado}>Gravar</button>}</div>
      )}
      {erro && <div className="aviso erro">{erro}</div>}

      {pc && (
        <div className={`aviso ${pc.gravado ? 'ok' : 'neutro'}`}>
          {pc.gravado ? 'Gravado. ' : 'Prévia: '}{pc.linhas} cargos na planilha · {pc.novos} novos · {pc.alterados} com pontuação alterada · {pc.criticos} críticos.
          {pc.sem_cargo_na_base.length > 0 && <div className="muted" style={{ marginTop: 6 }}>{pc.sem_cargo_na_base.length} cargo(s) não batem com nenhum cargo de colaborador ativo (nome escrito diferente ou cargo vago): {pc.sem_cargo_na_base.slice(0, 15).join(', ')}{pc.sem_cargo_na_base.length > 15 ? '…' : ''}</div>}
        </div>
      )}
      {pt && (
        <>
          <div className={`aviso ${pt.gravado ? 'ok' : 'neutro'}`}>
            {pt.gravado ? 'Gravado. ' : 'Prévia: '}{pt.linhas} linha(s) · {pt.encontrados.length} encontrada(s) na base{pt.nao_encontrados.length ? ` · ${pt.nao_encontrados.length} não encontrada(s)` : ''}{pt.ambiguos.length ? ` · ${pt.ambiguos.length} com nome repetido` : ''}.
            {pt.nao_encontrados.length > 0 && <div className="muted" style={{ marginTop: 6 }}>Não encontrados (confira o nome na base ou digite as notas na ficha do indicado): {pt.nao_encontrados.join(', ')}</div>}
            {pt.ambiguos.length > 0 && <div className="muted" style={{ marginTop: 6 }}>Mais de uma pessoa com o mesmo nome: {pt.ambiguos.join(', ')}</div>}
          </div>
          <div className="tabela-box"><table>
            <thead><tr><th>Pessoa</th><th className="c">Match</th><th className="c">Fit cultural</th><th>Antes</th><th>Indicado em {ano}?</th></tr></thead>
            <tbody>{pt.encontrados.map((e) => (
              <tr key={e.nome}><td>{e.nome}</td><td className="c">{e.match ?? '—'}</td><td className="c">{e.fit ?? '—'}</td>
                <td className="muted">{e.antes_match == null ? 'novo' : `${e.antes_match} / ${e.antes_fit ?? '—'}`}</td>
                <td>{e.indicado ? <span className="pill ok">Sim</span> : <span className="pill neutro">Ainda não</span>}</td></tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </section>
  )
}
