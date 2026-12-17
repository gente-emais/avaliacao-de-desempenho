import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase, type TipoRodada } from '../lib/supabase'
import { ICONES } from './Icones'
import Paginacao from './Paginacao'
import { LIMITE } from './VerMais'

// Respostas das rodadas históricas (Mindsight) de uma pessoa. O banco só devolve o que quem está vendo pode ver:
// a pessoa e os gestores dela veem a autoavaliação e a avaliação do gestor; o RH vê tudo.
// Mostra só a classificação (nunca o número da nota), separada pelos valores Emais.
interface Linha {
  id: number; grupo: string; bloco: string | null; pergunta: string; tipo: string | null; resposta: string | null
  nota: number | null; classificacao: string | null; ordem: number | null; avaliador_nome: string | null
  rodada: { id: string; nome: string; ano: number; tipo: TipoRodada }
  avaliado?: { id: string; nome: string } | null
}
interface Res { rodada_id: string; faixa_nome: string | null; nota_autoavaliacao: number | null }
interface Faixa { nome: string; minimo: number; maximo: number }

const ORDEM_TIPO: Record<TipoRodada, number> = { contratacao: 0, avaliativo: 1, feedback: 2 }
const TITULO_GRUPO: Record<TipoRodada, Record<string, string>> = {
  avaliativo: { gestor: 'Avaliação do gestor', auto: 'Autoavaliação', lider: 'Como o time avaliou como gestor', par: 'Avaliação de pares', outro: 'Outras respostas' },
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
// A Mindsight exporta a evidência com a mesma ordem da pergunta (valores) ou logo depois dela (avaliação do gestor):
// a dona é a pergunta de múltipla escolha do mesmo bloco com a mesma ordem ou, se não houver, a anterior mais próxima.
function perguntaDona<T extends Linha>(ev: Linha, escalas: T[]): T | undefined {
  const doBloco = escalas.filter((q) => q.bloco === ev.bloco)
  return doBloco.find((q) => q.ordem === ev.ordem)
    ?? doBloco.filter((q) => (q.ordem ?? 0) < (ev.ordem ?? 0)).sort((a, b) => (b.ordem ?? 0) - (a.ordem ?? 0))[0]
}
const CLASSE_FAIXA: Record<string, string> = { adesenvolver: 'f1', emdesenvolvimento: 'f2', desenvolvido: 'f3', consolidado: 'f4' }
const classeDa = (nome: string | null) => (nome ? CLASSE_FAIXA[chave(nome)] ?? 'f0' : 'f0')

interface Item { pergunta: string; classificacao: string | null; evidencia: string | null }
interface Valor { nome: string; icone: ReactNode; itens: Item[] }
interface Consolidada { chave: string; bloco: string; pergunta: string; escolha: boolean; opcoes: { rotulo: string; n: number; pct: number }[]; textos: string[]; evidencias: string[] }
interface Grupo { grupo: string; avaliador: string | null; valores: Valor[]; outros: { bloco: string; linhas: Linha[] }[]; respondentes?: number; consolidadas?: Consolidada[]
  time?: { id: string; nome: string; valores: Valor[]; outros: { bloco: string; linhas: Linha[] }[] }[] }
// O que a pessoa respondeu como gestora sobre cada liderado, consolidado na visão dela
const TITULO_TIME: Record<TipoRodada, string> = { avaliativo: 'Avaliações que fez do time', feedback: 'Feedbacks que deu ao time', contratacao: 'Contratações que fez do time' }

// Escala de concordância da Mindsight, do pior para o melhor, com a cor de cada resposta
const CONCORDANCIA: { chave: string; cor: string }[] = [
  { chave: 'estousegurodequenao', cor: '#ea7b5e' }, { chave: 'estouseguroquenao', cor: '#ea7b5e' },
  { chave: 'namaioriadasvezesnao', cor: '#fadb19' }, { chave: 'namaioriadasvezessim', cor: '#4ed8b0' },
  { chave: 'estouseguroquesim', cor: '#1e756a' }, { chave: 'estousegurodequesim', cor: '#1e756a' },
  { chave: 'nao', cor: '#ea7b5e' }, { chave: 'sim', cor: '#1e756a' },
]
const corOpcao = (rotulo: string) => CONCORDANCIA.find((c) => c.chave === chave(rotulo))?.cor ?? '#415e6d'
const ordemOpcao = (rotulo: string) => { const i = CONCORDANCIA.findIndex((c) => c.chave === chave(rotulo)); return i < 0 ? 99 : i }

// Avaliação do time sobre o gestor e de pares: sem nomes, consolidado por pergunta
function consolidar(ls: Linha[]): { respondentes: number; consolidadas: Consolidada[] } {
  const respondentes = new Set(ls.map((l) => l.avaliador_nome ?? '')).size
  const mapa = new Map<string, Consolidada>()
  const ordenadas = [...ls].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.id - b.id)
  // a evidência acompanha a pergunta de múltipla escolha de mesmo bloco e mesma ordem
  const escalas = ordenadas.filter(ehEscala)
  for (const l of ordenadas) {
    if (!l.resposta) continue
    const q = ehEvidencia(l) ? perguntaDona(l, escalas) : undefined
    const dona = q ? `${q.bloco ?? ''}|${q.pergunta}` : undefined
    const k = dona ?? `${l.bloco ?? ''}|${l.pergunta}`
    if (!mapa.has(k)) mapa.set(k, { chave: k, bloco: (l.bloco ?? '').trim(), pergunta: l.pergunta, escolha: ehEscala(l), opcoes: [], textos: [], evidencias: [] })
    const c = mapa.get(k)!
    if (dona) c.evidencias.push(l.resposta)
    else if (c.escolha) {
      const o = c.opcoes.find((x) => x.rotulo === l.resposta)
      if (o) o.n++; else c.opcoes.push({ rotulo: l.resposta, n: 1, pct: 0 })
    } else c.textos.push(l.resposta)
  }
  const lista = [...mapa.values()]
  lista.forEach((c) => {
    const total = c.opcoes.reduce((t, o) => t + o.n, 0)
    c.opcoes.forEach((o) => { o.pct = total ? Math.round((o.n / total) * 1000) / 10 : 0 })
    c.opcoes.sort((a, b) => ordemOpcao(a.rotulo) - ordemOpcao(b.rotulo))
  })
  // múltipla escolha primeiro, depois as abertas (como na Mindsight)
  return { respondentes, consolidadas: [...lista.filter((c) => c.escolha), ...lista.filter((c) => !c.escolha)] }
}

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
      const e = evid.find((x) => !usadas.has(x.id) && perguntaDona(x, escalas)?.id === q.id)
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

export default function HistoricoRespostas({ pessoaId, titulo = 'Histórico da Mindsight', rodadaInicial, somenteRodada }: { pessoaId: string; titulo?: string; rodadaInicial?: string; somenteRodada?: boolean }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [doTime, setDoTime] = useState<Linha[]>([])
  const [res, setRes] = useState<Res[]>([])
  const [faixas, setFaixas] = useState<Faixa[]>([])
  const [rodadaSel, setRodadaSel] = useState<string>('')
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const [pgTime, setPgTime] = useState(1)

  useEffect(() => {
    setLinhas(null)
    Promise.all([
      supabase.from('historico_respostas')
        .select('id, grupo, bloco, pergunta, tipo, resposta, nota, classificacao, ordem, avaliador_nome, rodada:rodadas!inner(id, nome, ano, tipo)')
        .eq('avaliado_id', pessoaId).order('id').limit(5000),
      supabase.from('resultados').select('rodada_id, faixa_nome, nota_autoavaliacao, rodada:rodadas!inner(status)')
        .eq('pessoa_id', pessoaId).eq('rodada.status', 'historica'),
      supabase.from('faixas_classificacao').select('nome, minimo, maximo').is('rodada_id', null).order('ordem'),
      supabase.from('historico_respostas')
        .select('id, grupo, bloco, pergunta, tipo, resposta, nota, classificacao, ordem, avaliador_nome, rodada:rodadas!inner(id, nome, ano, tipo), avaliado:pessoas!historico_respostas_avaliado_id_fkey(id, nome)')
        .eq('avaliador_id', pessoaId).eq('grupo', 'gestor').neq('avaliado_id', pessoaId).order('id').limit(20000),
    ]).then(([h, r, f, t]) => {
      setLinhas((h.data as unknown as Linha[]) ?? [])
      setDoTime((t.data as unknown as Linha[]) ?? [])
      setRes((r.data as unknown as Res[]) ?? [])
      setFaixas((f.data as Faixa[]) ?? [])
    })
  }, [pessoaId])

  const rodadas = useMemo(() => {
    const m = new Map<string, Linha['rodada']>()
    ;[...(linhas ?? []), ...doTime].filter((l) => !somenteRodada || l.rodada.id === rodadaInicial).forEach((l) => m.set(l.rodada.id, l.rodada))
    return [...m.values()].sort((a, b) => b.ano - a.ano || ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo])
  }, [linhas, doTime, somenteRodada, rodadaInicial])
  // Abre na rodada escolhida em cima (Meu resultado); a pessoa pode trocar pelas abas
  useEffect(() => { if (rodadaInicial) setRodadaSel(rodadaInicial) }, [rodadaInicial])
  const atual = rodadas.find((r) => r.id === rodadaSel) ?? rodadas[0]

  const grupos: Grupo[] = useMemo(() => {
    if (!atual || !linhas) return []
    const g = new Map<string, { grupo: string; avaliador: string | null; ls: Linha[] }>()
    for (const l of linhas.filter((x) => x.rodada.id === atual.id)) {
      // autoavaliação, avaliação do time sobre o gestor e pares ficam num bloco só, sem nome de quem respondeu
      const semNome = ['auto', 'lider', 'par'].includes(l.grupo)
      const k = `${l.grupo}|${semNome ? '' : l.avaliador_nome ?? ''}`
      if (!g.has(k)) g.set(k, { grupo: l.grupo, avaliador: semNome ? null : l.avaliador_nome, ls: [] })
      g.get(k)!.ls.push(l)
    }
    const proprios: Grupo[] = [...g.values()].sort((a, b) => ORDEM_GRUPO.indexOf(a.grupo) - ORDEM_GRUPO.indexOf(b.grupo))
      .map((x) => ['lider', 'par'].includes(x.grupo) && atual.tipo === 'avaliativo'
        ? { grupo: x.grupo, avaliador: null, valores: [], outros: [], ...consolidar(x.ls) }
        : { grupo: x.grupo, avaliador: x.avaliador, ...montarGrupo(x.ls) })
    // Gestor: o que respondeu sobre cada liderado nesta rodada
    const porPessoa = new Map<string, { id: string; nome: string; ls: Linha[] }>()
    for (const l of doTime.filter((x) => x.rodada.id === atual.id && x.avaliado)) {
      const k = l.avaliado!.id
      if (!porPessoa.has(k)) porPessoa.set(k, { id: k, nome: l.avaliado!.nome, ls: [] })
      porPessoa.get(k)!.ls.push(l)
    }
    if (porPessoa.size) proprios.push({ grupo: 'time', avaliador: null, valores: [], outros: [],
      time: [...porPessoa.values()].sort((a, b) => a.nome.localeCompare(b.nome)).map((p) => ({ id: p.id, nome: p.nome, ...montarGrupo(p.ls) })) })
    return proprios
  }, [linhas, doTime, atual])

  // Ao trocar de rodada, só o primeiro tipo de avaliação vem aberto (a tela não fica extensa)
  const primeiro = grupos[0] ? `${grupos[0].grupo}|${grupos[0].avaliador}` : ''
  useEffect(() => { setAbertos(primeiro ? new Set([primeiro]) : new Set()); setPgTime(1) }, [atual?.id, primeiro])

  if (linhas === null) return <section className="card"><h2>{titulo}</h2><p className="muted">Carregando…</p></section>
  if (!rodadas.length) return somenteRodada ? <section className="card"><h2>{titulo}</h2><p className="muted">Nada registrado para esta pessoa nesta rodada.</p></section> : null
  const resultado = atual ? res.find((r) => r.rodada_id === atual.id) : undefined
  const faixaAuto = resultado?.nota_autoavaliacao != null
    ? faixas.find((f) => Number(resultado.nota_autoavaliacao) >= Number(f.minimo) && Number(resultado.nota_autoavaliacao) <= Number(f.maximo))?.nome ?? null
    : null

  return (
    <section className="card" id="historico-respostas">
      <h2>{titulo}</h2>
      {rodadas.length > 1 && <div className="seg" role="tablist" aria-label="Rodada">
        {rodadas.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={r.id === atual?.id} onClick={() => setRodadaSel(r.id)}>{r.nome}</button>
        ))}
      </div>}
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
            <h3>{g.time ? TITULO_TIME[atual!.tipo] : TITULO_GRUPO[atual!.tipo][g.grupo] ?? g.grupo}</h3>
            <span className="muted">{g.time ? `${g.time.length} ${g.time.length === 1 ? 'pessoa' : 'pessoas'} do time` : g.consolidadas
              ? `${g.respondentes} ${g.respondentes === 1 ? 'resposta' : 'respostas'} · ${g.consolidadas.length} perguntas`
              : <>{g.valores.length ? `${g.valores.length} ${g.valores.length === 1 ? 'valor' : 'valores'}` : ''}{g.valores.length && g.outros.length ? ' · ' : ''}{g.outros.length ? `${g.outros.length} ${g.outros.length === 1 ? 'outro bloco' : 'outros blocos'}` : ''}</>}</span>
          </summary>
          <div className="hist-grupo-corpo">
          {g.time && g.time.slice((pgTime - 1) * LIMITE, pgTime * LIMITE).map((p) => (
            <details key={p.id} className="hist-pessoa">
              <summary><strong>{p.nome}</strong><span className="muted">{p.valores.length ? `${p.valores.length} ${p.valores.length === 1 ? 'valor' : 'valores'}` : `${p.outros.reduce((t, o) => t + o.linhas.length, 0)} respostas`}</span></summary>
              <BlocosRespostas valores={p.valores} outros={p.outros} />
            </details>
          ))}
          {g.time && <Paginacao total={g.time.length} pagina={pgTime} onPagina={setPgTime} nome="pessoas do time" />}
          {g.consolidadas && (
            <>
              <p className="muted" style={{ margin: 0 }}>Respostas consolidadas, sem identificar quem respondeu.</p>
              {g.consolidadas.map((c) => (
                <details key={c.chave} className="hist-cons" open>
                  <summary>{c.pergunta}</summary>
                  {c.escolha ? (
                    <div className="hist-barras">
                      {c.opcoes.map((o) => (
                        <div key={o.rotulo} className="hist-barra">
                          <span className="hist-barra-rotulo"><i style={{ background: corOpcao(o.rotulo) }} aria-hidden="true" />{o.rotulo}</span>
                          <span className="hist-barra-trilho"><span style={{ width: `${Math.max(o.pct, 2)}%`, background: corOpcao(o.rotulo) }} /></span>
                          <strong>{o.pct.toLocaleString('pt-BR')}%</strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <ul className="hist-textos">{c.textos.map((t, i) => <li key={i}>{t}</li>)}</ul>
                  )}
                  {c.evidencias.length > 0 && (
                    <div className="hist-cons-evid">
                      <span>Evidências</span>
                      <ul className="hist-textos">{c.evidencias.map((t, i) => <li key={i}>{t}</li>)}</ul>
                    </div>
                  )}
                </details>
              ))}
            </>
          )}
          {!g.time && <BlocosRespostas valores={g.valores} outros={g.outros} />}
          </div>
        </details>
        )
      })}
    </section>
  )
}

function BlocosRespostas({ valores, outros }: { valores: Valor[]; outros: { bloco: string; linhas: Linha[] }[] }) {
  return (
    <>
            {valores.length > 0 && (
              <div className="hist-valores">
                {valores.map((v) => (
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
            {outros.map((o) => (
              <details key={o.bloco} className="hist-outros" open={valores.length === 0}>
                <summary>{o.bloco}</summary>
                <dl>
                  {o.linhas.map((l) => (
                    <div key={l.id}><dt>{l.pergunta}</dt><dd>{l.resposta}</dd></div>
                  ))}
                </dl>
              </details>
            ))}
    </>
  )
}
