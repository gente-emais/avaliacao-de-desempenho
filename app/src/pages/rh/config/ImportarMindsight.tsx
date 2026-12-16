import { useMemo, useState } from 'react'
import { rpc } from '../../../lib/supabase'
import type { TipoRodada } from '../../../lib/supabase'

// Exportação detalhada da Mindsight (uma linha por resposta): guarda as respostas e,
// no Ciclo Avaliativo, calcula o resultado de cada pessoa com a regra do sistema.
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')

// coluna da Mindsight → campo do sistema
const COLUNAS: Record<string, string> = {
  chaveavaliado: 'cpf_avaliado', nomeavaliado: 'nome_avaliado', chaveavaliador: 'cpf_avaliador', nomeavaliador: 'nome_avaliador',
  chavedogrupoavaliativo: 'grupo', blocodeperguntas: 'bloco', pergunta: 'pergunta', tipodapergunta: 'tipo', resposta: 'resposta',
  nota: 'nota', classificacao: 'classificacao', ordemdapergunta: 'ordem', cargodoavaliado: 'cargo', areadoavaliado: 'area',
}
export function ehExportacaoMindsight(colunas: string[]) {
  const n = colunas.map(normal)
  return ['chaveavaliado', 'chaveavaliador', 'chavedogrupoavaliativo', 'pergunta', 'resposta'].every((c) => n.includes(c))
}

const TIPOS: Record<TipoRodada, string> = { avaliativo: 'Ciclo Avaliativo', feedback: 'Ciclo de Feedback', contratacao: 'Contratação de Desempenho' }
const GRUPOS: Record<string, string> = { gestor: 'gestor avaliando o liderado', auto: 'autoavaliação / resposta do liderado', lider: 'liderado avaliando o gestor', par: 'pares', outro: 'outros' }
const POR_VEZ = 1000

interface Previa {
  tipo: TipoRodada; linhas: number; avaliados: number; avaliadores: number; fora_da_base: number
  cpf_invalido: { nome: string; cpf: string }[]; grupos: Record<string, number>
  faixas: { faixa: string; pessoas: number; menor: number; maior: number }[] | null
  sem_nota_gestor: string[] | null; rodada_existente: boolean
}
const virgula = (n: number) => Number(n).toFixed(2).replace('.', ',')

export default function ImportarMindsight({ arquivo, linhas, onTrocar }: { arquivo: string; linhas: Record<string, string>[]; onTrocar: () => void }) {
  const blocos = useMemo(() => new Set(linhas.map((l) => normal(Object.entries(l).find(([k]) => normal(k) === 'blocodeperguntas')?.[1] ?? ''))), [linhas])
  const sugerido: TipoRodada = [...blocos].some((b) => b.includes('feedback')) ? 'feedback' : [...blocos].some((b) => b.includes('contratacao')) ? 'contratacao' : 'avaliativo'
  const anoArquivo = Number(arquivo.match(/20\d{2}/)?.[0] ?? new Date().getFullYear() - 1)
  const [tipo, setTipo] = useState<TipoRodada>(sugerido)
  const [ano, setAno] = useState(anoArquivo)
  const [nome, setNome] = useState(`${TIPOS[sugerido]} ${anoArquivo} (Mindsight)`)
  const [importacao, setImportacao] = useState<string | null>(null)
  const [progresso, setProgresso] = useState<number | null>(null)
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [gravando, setGravando] = useState(false)

  const convertidas = useMemo(() => linhas.map((l) => {
    const o: Record<string, string> = {}
    for (const [k, v] of Object.entries(l)) { const c = COLUNAS[normal(k)]; if (c) o[c] = v }
    return o
  }), [linhas])

  function mudarTipo(t: TipoRodada) {
    setTipo(t); setPrevia(null); setImportacao(null)
    if (!nome || Object.values(TIPOS).some((x) => nome.startsWith(x))) setNome(`${TIPOS[t]} ${ano} (Mindsight)`)
  }

  async function conferir() {
    setMsg(null); setPrevia(null)
    try {
      const id = await rpc<string>('historico_iniciar', { p_tipo: tipo })
      setImportacao(id)
      for (let i = 0; i < convertidas.length; i += POR_VEZ) {
        setProgresso(Math.round((i / convertidas.length) * 100))
        await rpc('historico_carregar', { p_importacao: id, p_inicio: i + 1, p_linhas: convertidas.slice(i, i + POR_VEZ) })
      }
      setProgresso(100)
      setPrevia(await rpc<Previa>('historico_previa', { p_importacao: id, p_nome: nome }))
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) } finally { setProgresso(null) }
  }

  async function gravar() {
    if (!importacao) return
    setGravando(true); setMsg(null)
    try {
      const r = await rpc<{ respostas: number; participantes: number; resultados: number; pessoas_novas: number }>('historico_gravar', { p_importacao: importacao, p_nome: nome, p_ano: ano })
      setMsg({ t: `Rodada "${nome}" importada: ${r.participantes} pessoas, ${r.respostas.toLocaleString('pt-BR')} respostas guardadas${tipo === 'avaliativo' ? `, ${r.resultados} resultados calculados` : ''}${r.pessoas_novas ? `, ${r.pessoas_novas} ex-colaboradores entraram como inativos` : ''}.`, c: 'ok' })
      setPrevia(null); setImportacao(null)
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) } finally { setGravando(false) }
  }

  return (
    <>
      {msg && <div className={`aviso ${msg.c}`} role="status">{msg.t}</div>}
      <section className="card">
        <div className="linha entre">
          <h2>Exportação detalhada da Mindsight</h2>
          <button className="pequeno" onClick={onTrocar}>Trocar arquivo</button>
        </div>
        <div className="aviso ok">{arquivo} · {linhas.length.toLocaleString('pt-BR')} respostas. Reconhecido como exportação detalhada (uma linha por resposta).</div>
        <p className="muted">As respostas ficam guardadas para consulta: a pessoa e os gestores dela veem a autoavaliação e a avaliação do gestor; avaliação de líder e de pares só o RH. No Ciclo Avaliativo, a nota final é a média das notas (1 a 4) que o gestor deu nas competências, a mesma regra do sistema.</p>
        <div className="grade" style={{ ['--min' as string]: '220px' }}>
          <label className="campo">Tipo da rodada
            <select value={tipo} onChange={(e) => mudarTipo(e.target.value as TipoRodada)}>
              {(Object.keys(TIPOS) as TipoRodada[]).map((t) => <option key={t} value={t}>{TIPOS[t]}{t === sugerido ? ' (sugerido pelo arquivo)' : ''}</option>)}
            </select>
          </label>
          <label className="campo">Nome da rodada<input value={nome} maxLength={200} onChange={(e) => { setNome(e.target.value); setPrevia(null) }} /></label>
          <label className="campo">Ano<input type="number" min={2000} max={2100} value={ano} onChange={(e) => { setAno(Number(e.target.value)); setPrevia(null) }} /></label>
        </div>
        <div className="linha">
          <button onClick={conferir} disabled={progresso !== null || !nome.trim()}>{progresso !== null ? `Enviando… ${progresso}%` : 'Conferir'}</button>
        </div>
      </section>

      {previa && (
        <section className="card">
          <h2>Conferência</h2>
          <div className="grade" style={{ ['--min' as string]: '150px' }}>
            <div className="kpi-filtro"><span className="muted">Respostas</span><b>{previa.linhas.toLocaleString('pt-BR')}</b></div>
            <div className="kpi-filtro"><span className="muted">Pessoas avaliadas</span><b>{previa.avaliados}</b></div>
            <div className="kpi-filtro"><span className="muted">Quem respondeu</span><b>{previa.avaliadores}</b></div>
            <div className="kpi-filtro"><span className="muted">Fora da base (entram inativas)</span><b>{previa.fora_da_base}</b></div>
          </div>
          <div className="linha">{Object.entries(previa.grupos ?? {}).map(([g, n]) => <span key={g} className="pill neutro">{GRUPOS[g] ?? g}: {n.toLocaleString('pt-BR')}</span>)}</div>
          {previa.rodada_existente && <div className="aviso erro">Já existe uma rodada com esse nome. Mude o nome para importar.</div>}
          {previa.cpf_invalido.length > 0 && <div className="aviso erro">{previa.cpf_invalido.length} pessoa(s) com CPF inválido ficam de fora: {previa.cpf_invalido.map((p) => p.nome).join(', ')}.</div>}
          {previa.faixas && (
            <>
              <h3>Resultado calculado por faixa</h3>
              <div className="linha">{previa.faixas.map((f) => <span key={f.faixa} className="pill roxo" style={{ fontSize: 13 }}>{f.faixa}: {f.pessoas} (notas de {virgula(f.menor)} a {virgula(f.maior)})</span>)}</div>
            </>
          )}
          {(previa.sem_nota_gestor?.length ?? 0) > 0 && (
            <div className="aviso pend">{previa.sem_nota_gestor!.length} pessoa(s) sem nota do gestor nesse ciclo ficam sem resultado, mas as respostas delas (como a autoavaliação) são guardadas: {previa.sem_nota_gestor!.join(', ')}.</div>
          )}
          <div className="linha"><button className="primario" disabled={gravando || previa.rodada_existente} onClick={gravar}>{gravando ? 'Importando…' : `Importar ${TIPOS[tipo]}`}</button></div>
        </section>
      )}
    </>
  )
}
