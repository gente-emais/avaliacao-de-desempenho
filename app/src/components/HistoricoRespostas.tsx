import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase, type TipoRodada } from '../lib/supabase'
import { ICONES } from './Icones'

// Respostas das rodadas históricas (Mindsight) de uma pessoa. O banco só devolve o que quem está vendo pode ver:
// a pessoa e os gestores dela veem a autoavaliação e a avaliação do gestor; o RH vê tudo.
// Mostra só a classificação (nunca o número da nota), separada pelos valores Emais.
interface Linha {
  id: number; grupo: string; bloco: string | null; pergunta: string; tipo: string | null; resposta: string | null
  nota: number | null; classificacao: string | null; ordem: number | null; avaliador_nome: string | null
  rodada: { id: string; nome: string; ano: number; tipo: TipoRodada }
}
interface Res { rodada_id: string; faixa_nome: string | null; nota_autoavaliacao: number | null }
interface Faixa { nome: string; minimo: number; maximo: number }

const ORDEM_TIPO: Record<TipoRodada, number> = { contratacao: 0, avaliativo: 1, feedback: 2 }
const TITULO_GRUPO: Record<TipoRodada, Record<string, string>> = {
  avaliativo: { gestor: 'Avaliação do gestor', auto: 'Autoavaliação', lider: 'Avaliação que fez do gestor', par: 'Avaliação de pares', outro: 'Outras respostas' },
  feedback: { gestor: 'Feedback do gestor', auto: 'Resposta ao feedback', lider: 'Resposta ao feedback', par: 'Pares', outro: 'Outras respostas' },
  contratacao: { gestor: 'Contratação feita pelo gestor', auto: 'Resposta', lider: 'Resposta', par: 'Pares', outro: 'Outras respostas' },
}
const ORDEM_GRUPO = ['gestor', 'auto', 'lider', 'par', 'outro']

// Valores Emais, na ordem do jeito Emais de ser
const VALORES: { chave: string; nome: string; icone: ReactNode }[] = [
  { chave: 'focodocliente', nome: 'Foco no cliente', icone: ICONES.cliente },
  { chave: 'foconocliente', nome: 'Foco no cliente', icone: ICONES.cliente },
  { chave: 'obstinacaoporresultados', nome: 'Obstinação por resultados', icone: ICONES.resultado },
  { chave: 'timeforte', nome: 'Time forte', icone: ICONES.time },
  { chave: 'meritocracia', nome: 'Meritocracia', icone: ICONES.meritocracia },
  { chave: 'posturadedono', nome: 'Postura de dono', icone: ICONES.dono },
]
const chave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')
const valorDo = (bloco: string | null) => {
  const base = chave((bloco ?? '').split(' - ')[0])
  return VALORES.find((v) => base === v.chave) ?? null
}
const ehEvidencia = (l: Linha) => /evid[eê]ncia|fatos e dados/i.test(l.pergunta) && (l.tipo ?? '').toLowerCase().includes('aberto')
const ehEscala = (l: Linha) => (l.tipo ?? '').toLowerCase().includes('escolha')
const CLASSE_FAIXA: Record<string, string> = { adesenvolver: 'f1', emdesenvolvimento: 'f2', desenvolvido: 'f3', consolidado: 'f4' }
const classeDa = (nome: string | null) => (nome ? CLASSE_FAIXA[chave(nome)] ?? 'f0' : 'f0')

interface Item { pergunta: string; classificacao: string | null; evidencia: string | null }
interface Valor { nome: string; icone: ReactNode; itens: Item[] }
interface Grupo { grupo: string; avaliador: string | null; valores: Valor[]; outros: { bloco: string; linhas: Linha[] }[] }

function montarGrupo(ls: Linha[]): { valores: Valor[]; outros: { bloco: string; linhas: Linha[] }[] } {
  const valores = new Map<string, Valor>()
  const outros = new Map<string, Linha[]>()
  // Em cada valor, a evidência acompanha a pergunta de mesma ordem (é assim que a Mindsight exporta)
  const porBloco = new Map<string, Linha[]>()
  for (const l of ls) {
    const v = valorDo(l.bloco)
    if (!v) { const b = (l.bloco ?? 'Respostas').trim(); outros.set(b, [...(outros.get(b) ?? []), l]); continue }
    const b = l.bloco ?? ''
    porBloco.set(b, [...(porBloco.get(b) ?? []), l])
  }
  for (const [bloco, linhas] of porBloco) {
    const v = valorDo(bloco)!
    if (!valores.has(v.nome)) valores.set(v.nome, { nome: v.nome, icone: v.icone, itens: [] })
    const alvo = valores.get(v.nome)!
    const escalas = linhas.filter(ehEscala).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.id - b.id)
    const evid = linhas.filter(ehEvidencia)
    const usadas = new Set<number>()
    for (const q of escalas) {
      const e = evid.find((x) => !usadas.has(x.id) && x.ordem === q.ordem)
      if (e) usadas.add(e.id)
      alvo.itens.push({ pergunta: q.pergunta, classificacao: q.classificacao ?? q.resposta, evidencia: e?.resposta ?? null })
    }
    // evidências sem pergunta correspondente e outras perguntas abertas do valor
    for (const x of linhas.filter((l) => !ehEscala(l) && !usadas.has(l.id) && l.resposta)) {
      alvo.itens.push({ pergunta: ehEvidencia(x) ? 'Evidências' : x.pergunta, classificacao: null, evidencia: x.resposta })
    }
  }
  const ordemValor = (n: string) => VALORES.findIndex((v) => v.nome === n)
  return {
    valores: [...valores.values()].sort((a, b) => ordemValor(a.nome) - ordemValor(b.nome)),
    outros: [...outros.entries()].map(([bloco, linhas]) => ({ bloco, linhas: linhas.filter((l) => l.resposta).sort((a, b) => a.id - b.id) })).filter((o) => o.linhas.length),
  }
}

export default function HistoricoRespostas({ pessoaId, titulo = 'Histórico da Mindsight', rodadaInicial }: { pessoaId: string; titulo?: string; rodadaInicial?: string }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [res, setRes] = useState<Res[]>([])
  const [faixas, setFaixas] = useState<Faixa[]>([])
  const [rodadaSel, setRodadaSel] = useState<string>('')
  const [abertos, setAbertos] = useState<Set<string>>(new Set())

  useEffect(() => {
    setLinhas(null)
    Promise.all([
      supabase.from('historico_respostas')
        .select('id, grupo, bloco, pergunta, tipo, resposta, nota, classificacao, ordem, avaliador_nome, rodada:rodadas!inner(id, nome, ano, tipo)')
        .eq('avaliado_id', pessoaId).order('id').limit(5000),
      supabase.from('resultados').select('rodada_id, faixa_nome, nota_autoavaliacao, rodada:rodadas!inner(status)')
        .eq('pessoa_id', pessoaId).eq('rodada.status', 'historica'),
      supabase.from('faixas_classificacao').select('nome, minimo, maximo').is('rodada_id', null).order('ordem'),
    ]).then(([h, r, f]) => {
      setLinhas((h.data as unknown as Linha[]) ?? [])
      setRes((r.data as unknown as Res[]) ?? [])
      setFaixas((f.data as Faixa[]) ?? [])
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

  const grupos: Grupo[] = useMemo(() => {
    if (!atual || !linhas) return []
    const g = new Map<string, { grupo: string; avaliador: string | null; ls: Linha[] }>()
    for (const l of linhas.filter((x) => x.rodada.id === atual.id)) {
      const k = `${l.grupo}|${l.grupo === 'auto' ? '' : l.avaliador_nome ?? ''}`
      if (!g.has(k)) g.set(k, { grupo: l.grupo, avaliador: l.grupo === 'auto' ? null : l.avaliador_nome, ls: [] })
      g.get(k)!.ls.push(l)
    }
    return [...g.values()].sort((a, b) => ORDEM_GRUPO.indexOf(a.grupo) - ORDEM_GRUPO.indexOf(b.grupo))
      .map((x) => ({ grupo: x.grupo, avaliador: x.avaliador, ...montarGrupo(x.ls) }))
  }, [linhas, atual])

  // Ao trocar de rodada, só o primeiro tipo de avaliação vem aberto (a tela não fica extensa)
  const primeiro = grupos[0] ? `${grupos[0].grupo}|${grupos[0].avaliador}` : ''
  useEffect(() => { setAbertos(primeiro ? new Set([primeiro]) : new Set()) }, [atual?.id, primeiro])

  if (linhas === null) return <section className="card"><h2>{titulo}</h2><p className="muted">Carregando…</p></section>
  if (!rodadas.length) return null
  const resultado = atual ? res.find((r) => r.rodada_id === atual.id) : undefined
  const faixaAuto = resultado?.nota_autoavaliacao != null
    ? faixas.find((f) => Number(resultado.nota_autoavaliacao) >= Number(f.minimo) && Number(resultado.nota_autoavaliacao) <= Number(f.maximo))?.nome ?? null
    : null

  return (
    <section className="card" id="historico-respostas">
      <h2>{titulo}</h2>
      <div className="seg" role="tablist" aria-label="Rodada">
        {rodadas.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={r.id === atual?.id} onClick={() => setRodadaSel(r.id)}>{r.nome}</button>
        ))}
      </div>
      {atual?.tipo === 'avaliativo' && (
        <div className="hist-resumo">
          <div><span className="muted">Classificação final</span>{resultado?.faixa_nome ? <span className={`faixa-chip grande ${classeDa(resultado.faixa_nome)}`}>{resultado.faixa_nome}</span> : <span className="faixa-chip f0">Sem avaliação do gestor nesse ciclo</span>}</div>
          {faixaAuto && <div><span className="muted">Na autoavaliação</span><span className={`faixa-chip ${classeDa(faixaAuto)}`}>{faixaAuto}</span></div>}
        </div>
      )}
      {grupos.length > 1 && (
        <div className="linha">
          <button type="button" className="pequeno" onClick={() => setAbertos(new Set(grupos.map((g) => `${g.grupo}|${g.avaliador}`)))}>Abrir tudo</button>
          <button type="button" className="pequeno" onClick={() => setAbertos(new Set())}>Fechar tudo</button>
        </div>
      )}
      {grupos.map((g) => {
        const k = `${g.grupo}|${g.avaliador}`
        return (
        <details key={k} className="hist-grupo" open={abertos.has(k)}
          onToggle={(e) => { const aberto = (e.currentTarget as HTMLDetailsElement).open; setAbertos((a) => { const n = new Set(a); if (aberto) n.add(k); else n.delete(k); return n }) }}>
          <summary>
            <h3>{TITULO_GRUPO[atual!.tipo][g.grupo] ?? g.grupo}{g.avaliador ? <span className="muted"> · {g.avaliador}</span> : null}</h3>
            <span className="muted">{g.valores.length ? `${g.valores.length} ${g.valores.length === 1 ? 'valor' : 'valores'}` : ''}{g.valores.length && g.outros.length ? ' · ' : ''}{g.outros.length ? `${g.outros.length} ${g.outros.length === 1 ? 'outro bloco' : 'outros blocos'}` : ''}</span>
          </summary>
          <div className="hist-grupo-corpo">
          {g.valores.length > 0 && (
            <div className="hist-valores">
              {g.valores.map((v) => (
                <details key={v.nome} className="hist-valor" open>
                  <summary><span className="hist-icone">{v.icone}</span><strong>{v.nome}</strong><span className="hist-qtd">{v.itens.length} {v.itens.length === 1 ? 'pergunta' : 'perguntas'}</span></summary>
                  {v.itens.map((it, i) => (
                    <div key={i} className="hist-item">
                      <div className="hist-pergunta">
                        <span>{it.pergunta}</span>
                        {it.classificacao && <span className={`faixa-chip ${classeDa(it.classificacao)}`}>{it.classificacao}</span>}
                      </div>
                      {it.evidencia && <blockquote className="hist-evidencia"><span>Evidência</span>{it.evidencia}</blockquote>}
                    </div>
                  ))}
                </details>
              ))}
            </div>
          )}
          {g.outros.map((o) => (
            <details key={o.bloco} className="hist-outros" open={g.valores.length === 0}>
              <summary>{o.bloco}</summary>
              <dl>
                {o.linhas.map((l) => (
                  <div key={l.id}><dt>{l.pergunta}</dt><dd>{l.resposta}</dd></div>
                ))}
              </dl>
            </details>
          ))}
          </div>
        </details>
        )
      })}
    </section>
  )
}
