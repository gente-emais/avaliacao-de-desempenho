import { useEffect, useMemo, useState } from 'react'
import { supabase, type TipoRodada } from '../lib/supabase'

// Respostas das rodadas históricas (Mindsight) de uma pessoa. O banco só devolve o que quem está vendo pode ver:
// a pessoa e os gestores dela veem a autoavaliação e a avaliação do gestor; o RH vê tudo.
interface Linha {
  id: number; grupo: string; bloco: string | null; pergunta: string; tipo: string | null; resposta: string | null
  nota: number | null; classificacao: string | null; ordem: number | null; avaliador_nome: string | null
  rodada: { id: string; nome: string; ano: number; tipo: TipoRodada }
}
interface Res { rodada_id: string; nota_final: number | null; faixa_nome: string | null; nota_autoavaliacao: number | null }

const ORDEM_TIPO: Record<TipoRodada, number> = { contratacao: 0, avaliativo: 1, feedback: 2 }
const TITULO_GRUPO: Record<TipoRodada, Record<string, string>> = {
  avaliativo: { gestor: 'Avaliação do gestor', auto: 'Autoavaliação', lider: 'Avaliação que fez do gestor', par: 'Avaliação de pares', outro: 'Outras respostas' },
  feedback: { gestor: 'Feedback do gestor', auto: 'Resposta ao feedback', lider: 'Resposta ao feedback', par: 'Pares', outro: 'Outras respostas' },
  contratacao: { gestor: 'Contratação feita pelo gestor', auto: 'Resposta', lider: 'Resposta', par: 'Pares', outro: 'Outras respostas' },
}
const ORDEM_GRUPO = ['gestor', 'auto', 'lider', 'par', 'outro']
const virgula = (n: number) => Number(n).toFixed(2).replace('.', ',')

export default function HistoricoRespostas({ pessoaId, titulo = 'Histórico da Mindsight', rodadaInicial }: { pessoaId: string; titulo?: string; rodadaInicial?: string }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [res, setRes] = useState<Res[]>([])
  const [rodadaSel, setRodadaSel] = useState<string>('')

  useEffect(() => {
    setLinhas(null)
    Promise.all([
      supabase.from('historico_respostas')
        .select('id, grupo, bloco, pergunta, tipo, resposta, nota, classificacao, ordem, avaliador_nome, rodada:rodadas!inner(id, nome, ano, tipo)')
        .eq('avaliado_id', pessoaId).order('id').limit(5000),
      supabase.from('resultados').select('rodada_id, nota_final, faixa_nome, nota_autoavaliacao, rodada:rodadas!inner(status)')
        .eq('pessoa_id', pessoaId).eq('rodada.status', 'historica'),
    ]).then(([h, r]) => {
      setLinhas((h.data as unknown as Linha[]) ?? [])
      setRes((r.data as unknown as Res[]) ?? [])
    })
  }, [pessoaId])

  const rodadas = useMemo(() => {
    const m = new Map<string, Linha['rodada']>()
    ;(linhas ?? []).forEach((l) => m.set(l.rodada.id, l.rodada))
    return [...m.values()].sort((a, b) => b.ano - a.ano || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo])
  }, [linhas])
  // Abre na rodada escolhida em cima (Meu resultado); a pessoa pode trocar pelas abas
  useEffect(() => { if (rodadaInicial) setRodadaSel(rodadaInicial) }, [rodadaInicial])
  const atual = rodadas.find((r) => r.id === rodadaSel) ?? rodadas[0]

  // Agrupa: quem respondeu (grupo + avaliador) → bloco → perguntas
  const grupos = useMemo(() => {
    if (!atual || !linhas) return []
    const g = new Map<string, { grupo: string; avaliador: string | null; blocos: Map<string, Linha[]> }>()
    for (const l of linhas.filter((x) => x.rodada.id === atual.id)) {
      const k = `${l.grupo}|${l.avaliador_nome ?? ''}`
      if (!g.has(k)) g.set(k, { grupo: l.grupo, avaliador: l.avaliador_nome, blocos: new Map() })
      const b = g.get(k)!.blocos
      const nb = l.bloco ?? 'Respostas'
      if (!b.has(nb)) b.set(nb, [])
      b.get(nb)!.push(l)
    }
    return [...g.values()].sort((a, b) => ORDEM_GRUPO.indexOf(a.grupo) - ORDEM_GRUPO.indexOf(b.grupo))
  }, [linhas, atual])

  if (linhas === null) return <section className="card"><h2>{titulo}</h2><p className="muted">Carregando…</p></section>
  if (!rodadas.length) return null
  const resultado = atual ? res.find((r) => r.rodada_id === atual.id) : undefined

  return (
    <section className="card" id="historico-respostas">
      <h2>{titulo}</h2>
      <div className="seg" role="tablist" aria-label="Rodada">
        {rodadas.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={r.id === atual?.id} onClick={() => setRodadaSel(r.id)}>{r.nome}</button>
        ))}
      </div>
      {atual?.tipo === 'avaliativo' && (
        <div className="linha">
          {resultado?.nota_final != null
            ? <span className="pill roxo" style={{ fontSize: 13 }}>Resultado: {virgula(resultado.nota_final)} · {resultado.faixa_nome}</span>
            : <span className="pill neutro">Sem nota do gestor nesse ciclo</span>}
          {resultado?.nota_autoavaliacao != null && <span className="pill neutro">Autoavaliação: {virgula(resultado.nota_autoavaliacao)}</span>}
        </div>
      )}
      {grupos.map((g) => (
        <div key={`${g.grupo}|${g.avaliador}`} className="historico-grupo">
          <h3>{TITULO_GRUPO[atual!.tipo][g.grupo] ?? g.grupo}{g.avaliador && g.grupo !== 'auto' ? <span className="muted"> · {g.avaliador}</span> : null}</h3>
          {[...g.blocos.entries()].map(([bloco, ls]) => (
            <details key={bloco} className="historico-bloco" open={g.blocos.size <= 2}>
              <summary>{bloco.trim()}</summary>
              <dl>
                {ls.map((l) => (
                  <div key={l.id} className="historico-item">
                    <dt>{l.pergunta}</dt>
                    <dd>
                      {l.resposta ?? <span className="muted">Sem resposta</span>}
                      {l.nota != null && l.nota >= 1 && l.nota <= 4 && <span className="pill neutro" style={{ marginLeft: 8 }}>nota {virgula(l.nota)}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          ))}
        </div>
      ))}
    </section>
  )
}
