import { useEffect, useMemo, useState } from 'react'
import { supabase, type Grupo, type StatusAvaliacao, type TipoRodada } from '../lib/supabase'
import { STATUS } from '../lib/format'
import Paginacao, { usePagina } from './Paginacao'

// Respostas de uma pessoa numa rodada do sistema (não histórica): o que foi registrado sobre ela e,
// quando ela é gestora, o que ela registrou sobre cada pessoa do time. Só leitura; mostra a classificação, nunca a nota.
interface Resp { texto: string | null; valor: number | null; opcao: string | null; evidencia: string | null
  pergunta: { id: number; texto: string; ordem: number; escala_id: number | null; bloco: { nome: string } | null } | null }
interface Av { id: string; grupo: Grupo; status: StatusAvaliacao; avaliado_id: string; avaliador_id: string
  avaliado: { nome: string } | null; avaliador: { nome: string } | null; respostas: Resp[] }

const TITULO: Record<TipoRodada, Partial<Record<Grupo, string>>> = {
  contratacao: { gestor: 'Contratação feita pelo gestor' },
  avaliativo: { gestor: 'Avaliação do gestor', auto: 'Autoavaliação', lider: 'Como o time avaliou como gestor', par: 'Avaliação de pares' },
  feedback: { gestor: 'Feedback do gestor', auto: 'Resposta ao feedback' },
}
const TITULO_TIME: Record<TipoRodada, string> = { avaliativo: 'Avaliações que fez do time', feedback: 'Feedbacks que deu ao time', contratacao: 'Contratações que fez do time' }
const ORDEM: Grupo[] = ['gestor', 'auto', 'lider', 'par']

export default function RespostasRodadaPessoa({ rodadaId, tipo, pessoaId }: { rodadaId: string; tipo: TipoRodada; pessoaId: string }) {
  const [avs, setAvs] = useState<Av[] | null>(null)
  const [rotulos, setRotulos] = useState<Record<string, string>>({})

  useEffect(() => {
    setAvs(null)
    const sel = 'id, grupo, status, avaliado_id, avaliador_id, avaliado:pessoas!avaliacoes_avaliado_id_fkey(nome), avaliador:pessoas!avaliacoes_avaliador_id_fkey(nome), respostas(texto, valor, opcao, evidencia, pergunta:perguntas(id, texto, ordem, escala_id, bloco:blocos(nome)))'
    Promise.all([
      supabase.from('avaliacoes').select(sel).eq('rodada_id', rodadaId).eq('avaliado_id', pessoaId).neq('status', 'cancelada'),
      supabase.from('avaliacoes').select(sel).eq('rodada_id', rodadaId).eq('avaliador_id', pessoaId).eq('grupo', 'gestor').neq('avaliado_id', pessoaId).neq('status', 'cancelada'),
      supabase.from('escala_opcoes').select('escala_id, valor, rotulo'),
    ]).then(([a, b, e]) => {
      setAvs([...((a.data as unknown as Av[]) ?? []), ...((b.data as unknown as Av[]) ?? [])])
      setRotulos(Object.fromEntries(((e.data as { escala_id: number; valor: number; rotulo: string }[]) ?? []).map((o) => [`${o.escala_id}|${Number(o.valor)}`, o.rotulo])))
    })
  }, [rodadaId, pessoaId])

  const sobre = useMemo(() => (avs ?? []).filter((a) => a.avaliado_id === pessoaId).sort((a, b) => ORDEM.indexOf(a.grupo) - ORDEM.indexOf(b.grupo)), [avs, pessoaId])
  const time = useMemo(() => (avs ?? []).filter((a) => a.avaliado_id !== pessoaId).sort((a, b) => (a.avaliado?.nome ?? '').localeCompare(b.avaliado?.nome ?? '')), [avs, pessoaId])

  const pagTime = usePagina(time, [rodadaId, pessoaId])

  if (avs === null) return <section className="card"><p className="muted">Carregando…</p></section>

  const resposta = (r: Resp) => r.texto ?? r.opcao ?? (r.valor != null && r.pergunta?.escala_id ? rotulos[`${r.pergunta.escala_id}|${Number(r.valor)}`] ?? null : null)
  const corpo = (a: Av) => {
    const rs = [...a.respostas].filter((r) => r.pergunta).sort((x, y) => (x.pergunta!.ordem ?? 0) - (y.pergunta!.ordem ?? 0))
    if (!rs.length) return <p className="muted" style={{ margin: 0 }}>{a.status === 'pendente' ? 'Ainda não preenchido.' : 'Sem respostas registradas.'}</p>
    return (
      <dl className="hist-respostas">
        {rs.map((r) => (
          <div key={r.pergunta!.id}>
            <dt>{r.pergunta!.texto}</dt>
            <dd>{resposta(r) ?? '—'}{r.evidencia && <blockquote className="hist-evidencia"><span>Evidência</span>{r.evidencia}</blockquote>}</dd>
          </div>
        ))}
      </dl>
    )
  }
  // Avaliações do time sobre o gestor e de pares: sem identificar quem respondeu
  const anonimo = (g: Grupo) => g === 'lider' || g === 'par'

  return (
    <section className="card">
      <h2>O que foi registrado</h2>
      {!sobre.length && !time.length && <p className="muted">Nada registrado para esta pessoa nesta rodada.</p>}
      {ORDEM.filter((g) => sobre.some((a) => a.grupo === g)).map((g) => {
        const lista = sobre.filter((a) => a.grupo === g)
        return (
          <details key={g} className="hist-grupo" open={g === 'gestor'}>
            <summary><h3>{TITULO[tipo][g] ?? g}</h3><span className="muted">{lista.length > 1 ? `${lista.length} respostas` : STATUS[lista[0].status].rotulo}</span></summary>
            <div className="hist-grupo-corpo">
              {lista.map((a, i) => (
                <div key={a.id} className="hist-pessoa" style={{ padding: 10 }}>
                  {lista.length > 1 && <strong className="muted">{anonimo(g) ? `Resposta ${i + 1}` : a.avaliador?.nome}</strong>}
                  {corpo(a)}
                </div>
              ))}
            </div>
          </details>
        )
      })}
      {time.length > 0 && (
        <details className="hist-grupo">
          <summary><h3>{TITULO_TIME[tipo]}</h3><span className="muted">{time.length} {time.length === 1 ? 'pessoa' : 'pessoas'} do time · {time.filter((a) => a.status === 'enviada' || a.status === 'concluida').length} registradas</span></summary>
          <div className="hist-grupo-corpo">
            {pagTime.fatia.map((a) => (
              <details key={a.id} className="hist-pessoa">
                <summary><strong>{a.avaliado?.nome}</strong><span className={`pill ${STATUS[a.status].classe}`}>{STATUS[a.status].rotulo}</span></summary>
                {corpo(a)}
              </details>
            ))}
            <Paginacao total={time.length} pagina={pagTime.pagina} onPagina={pagTime.setPagina} nome="pessoas do time" />
          </div>
        </details>
      )}
    </section>
  )
}
