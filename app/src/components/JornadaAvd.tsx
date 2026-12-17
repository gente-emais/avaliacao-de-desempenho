import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, rpc, type TipoRodada } from '../lib/supabase'

// Jornada AVD do colaborador, na ordem certa para quem é da primeira rodada e para quem já teve feedback.
// O PDI é opcional: aqui ele é orientado e sinalizado, sem travar nenhuma etapa.
export interface Jornada { pessoa_id: string; ultimo_feedback_ano: number | null; feedback_rodada_id: string | null; pdi_ano: number | null; objetivos_pdi: number }
interface Part { aprovado: boolean; motivo_inelegivel: string | null; rodada: { tipo: TipoRodada; ano: number; status: string } }

const NOME: Record<TipoRodada, string> = { contratacao: 'Contratação de Desempenho', avaliativo: 'Ciclo Avaliativo', feedback: 'Ciclo de Feedback' }
const ABA: Record<TipoRodada, string> = { contratacao: '/?aba=contratacao', avaliativo: '/?aba=avaliativo', feedback: '/?aba=feedback' }

export async function carregarJornada(ids: string[]): Promise<Record<string, Jornada>> {
  if (!ids.length) return {}
  try {
    const l = await rpc<Jornada[]>('jornada_avd', { p_pessoas: ids })
    return Object.fromEntries((l ?? []).map((j) => [j.pessoa_id, j]))
  } catch { return {} }
}

export default function JornadaAvd({ pessoaId }: { pessoaId: string }) {
  const [j, setJ] = useState<Jornada | null>(null)
  const [parts, setParts] = useState<Part[]>([])

  useEffect(() => {
    carregarJornada([pessoaId]).then((m) => setJ(m[pessoaId] ?? null))
    supabase.from('rodada_participantes').select('aprovado, motivo_inelegivel, rodada:rodadas!inner(tipo, ano, status)')
      .eq('pessoa_id', pessoaId).neq('rodada.status', 'historica').neq('rodada.status', 'rascunho')
      .then(({ data }) => setParts((data as unknown as Part[]) ?? []))
  }, [pessoaId])

  if (!j) return null
  const veterano = j.ultimo_feedback_ano != null
  const ano = veterano ? j.pdi_ano! : new Date().getFullYear()
  const temPdi = j.objetivos_pdi > 0

  function situacao(tipo: TipoRodada): [string, string] {
    const p = parts.find((x) => x.rodada.tipo === tipo && x.rodada.ano === ano)
    if (!p) return ['a seguir', 'neutro']
    if (!p.aprovado) return ['não elegível', 'neutro']
    return p.rodada.status === 'aberta' ? ['em andamento', 'pend'] : ['concluída', 'ok']
  }
  const rodadas: TipoRodada[] = ['contratacao', 'avaliativo', 'feedback']
  const pdi = (
    <li key="pdi" className={`jornada-passo${veterano && !temPdi ? ' destaque' : ''}`}>
      <span className="jornada-nome">PDI {ano}</span>
      {veterano
        ? <span className={`pill ${temPdi ? 'ok' : 'pend'}`}>{temPdi ? `montado (${j.objetivos_pdi})` : 'recomendado'}</span>
        : <span className="pill neutro">depois do feedback</span>}
    </li>
  )
  const passos = rodadas.map((t) => {
    const [txt, cls] = situacao(t)
    return (
      <li key={t} className="jornada-passo">
        <Link to={ABA[t]} className="jornada-nome">{NOME[t]} {ano}</Link>
        <span className={`pill ${cls}`}>{txt}</span>
      </li>
    )
  })

  return (
    <section className="card jornada-avd">
      <div className="processo-topo">
        <h2>Sua jornada AVD {ano}</h2>
        <span className="muted">{veterano ? 'Você já teve feedback: o PDI abre o seu ano' : 'Primeira rodada: o PDI vem depois do feedback'}</span>
      </div>
      <ol className="jornada-passos">{veterano ? [pdi, ...passos] : [...passos, pdi]}</ol>
      {veterano && !temPdi && (
        <div className="aviso info" style={{ margin: 0 }}>
          Seu feedback de {j.ultimo_feedback_ano} está disponível. Use os apontamentos do seu gestor para montar o seu PDI de {ano}.
          O PDI é opcional, mas é com ele que você planeja o seu desenvolvimento no ano.
          <div className="linha" style={{ marginTop: 8 }}>
            <Link className="botao primario pequeno" to={`/pdi?ano=${ano}`}>Montar meu PDI de {ano}</Link>
            <Link className="botao pequeno" to="/resultado#historico-respostas">Rever meu feedback de {j.ultimo_feedback_ano}</Link>
          </div>
        </div>
      )}
    </section>
  )
}
