import { useEffect, useMemo, useState } from 'react'
import { supabase, PESSOA_COLS, type Pessoa } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { baixarCsv, data } from '../../lib/format'
import { buscarTudo } from '../../lib/pdiDados'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { BOX, COR_FAIXA, TXT_FAIXA, GavetaDetalhe, type Cel, type Detalhe } from '../rh/PainelComum'

// Visão do gestor: evolução dos liderados em cada Ciclo Avaliativo, Matriz 9box do time e PDI.
// Só os termos das faixas aparecem (nunca a nota em número); subir, manter ou cair é medido pela faixa.
// O gestor vê os diretos (inclusive como gestor secundário) e, se quiser, os liderados dos gestores do time dele.
// O histórico é o da pessoa, mesmo nos ciclos em que ela tinha outro gestor.

interface Res { pessoa_id: string; faixa_nome: string | null; rodada: { ano: number; tipo: string } }
interface Obj { pessoa_id: string; ano: number; nome: string; status: string; fim: string | null; tarefas: { status: string }[] }
interface Faixa { nome: string; minimo: number; maximo: number }

type Tendencia = 'subiu' | 'manteve' | 'caiu' | 'novo'
const TEND: Record<Tendencia, { t: string; cor: string; s: string }> = {
  subiu: { t: 'Subiu de faixa', cor: 'ok', s: '↑' }, manteve: { t: 'Manteve a faixa', cor: 'neutro', s: '=' },
  caiu: { t: 'Caiu de faixa', cor: 'erro', s: '↓' }, novo: { t: 'Primeiro ciclo', cor: 'info', s: '•' },
}

export default function EvolucaoEquipe() {
  const { eu } = useAuth()
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null)
  const [res, setRes] = useState<Res[]>([])
  const [objs, setObjs] = useState<Obj[]>([])
  const [faixas, setFaixas] = useState<Faixa[]>([])
  const [escopo, setEscopo] = useState<'diretos' | 'todos'>('diretos')
  const [anoSel, setAnoSel] = useState<number | null>(null)
  const [filtro, setFiltro] = useState<Tendencia | ''>('')
  const [busca, setBusca] = useState('')
  const [det, setDet] = useState<Detalhe | null>(null)
  const [ficha, setFicha] = useState<string | null>(null)

  useEffect(() => {
    if (!eu) return
    ;(async () => {
      // diretos (gestor principal ou secundário) e os liderados deles
      const { data: d1 } = await supabase.from('pessoas').select(PESSOA_COLS).eq('ativo', true).or(`gestor_id.eq.${eu.id},gestor_secundario_id.eq.${eu.id}`).order('nome')
      const diretos = (d1 as Pessoa[]) ?? []
      const idsDir = diretos.map((p) => p.id)
      const { data: d2 } = idsDir.length ? await supabase.from('pessoas').select(PESSOA_COLS).eq('ativo', true).in('gestor_id', idsDir).order('nome') : { data: [] }
      const todos = [...diretos, ...((d2 as Pessoa[]) ?? []).filter((p) => !idsDir.includes(p.id) && p.id !== eu.id)]
      const ids = todos.map((p) => p.id)
      const [r, o, f] = await Promise.all([
        ids.length ? buscarTudo<Res>((de, ate) => supabase.from('resultados').select('pessoa_id, faixa_nome, rodada:rodadas!inner(ano, tipo)')
          .in('pessoa_id', ids).eq('rodada.tipo', 'avaliativo').range(de, ate)) : Promise.resolve([] as Res[]),
        ids.length ? buscarTudo<Obj>((de, ate) => supabase.from('pdi_objetivos').select('pessoa_id, ano, nome, status, fim, tarefas:pdi_tarefas(status)').in('pessoa_id', ids).range(de, ate)) : Promise.resolve([] as Obj[]),
        supabase.from('faixas_classificacao').select('nome, minimo, maximo').is('rodada_id', null).order('ordem'),
      ])
      setRes(r); setObjs(o); setFaixas((f.data as Faixa[]) ?? [])
      setPessoas(todos)
    })()
  }, [eu?.id])

  const diretosIds = useMemo(() => new Set((pessoas ?? []).filter((p) => p.gestor_id === eu?.id || p.gestor_secundario_id === eu?.id).map((p) => p.id)), [pessoas, eu?.id])
  const nomeDe = useMemo(() => Object.fromEntries((pessoas ?? []).map((p) => [p.id, p.nome])), [pessoas])
  const time = (pessoas ?? []).filter((p) => escopo === 'todos' || diretosIds.has(p.id))
  const idsTime = new Set(time.map((p) => p.id))
  const iFaixa = (n: string | null) => faixas.findIndex((f) => f.nome === n)
  const resDe = (id: string, ano: number) => res.find((r) => r.pessoa_id === id && r.rodada.ano === ano)

  const anos = [...new Set(res.filter((r) => idsTime.has(r.pessoa_id)).map((r) => r.rodada.ano))].sort((a, b) => a - b)
  const aT = anoSel && anos.includes(anoSel) ? anoSel : anos[anos.length - 1]
  const aAnt = anos.filter((a) => a < (aT ?? 0)).pop()
  const anosTabela = anos.filter((a) => a <= (aT ?? 0)).slice(-6)

  const tendencia = (id: string): Tendencia | null => {
    const at = aT ? resDe(id, aT) : undefined
    if (!at) return null
    const an = aAnt ? resDe(id, aAnt) : undefined
    if (!an) return 'novo'
    const d = iFaixa(at.faixa_nome) - iFaixa(an.faixa_nome)
    return d > 0 ? 'subiu' : d < 0 ? 'caiu' : 'manteve'
  }
  // parte do time em Desenvolvido ou Consolidado no ciclo
  const pctTopo = (ano?: number) => {
    const rs = ano ? time.map((p) => resDe(p.id, ano)).filter(Boolean) : []
    return rs.length ? Math.round((rs.filter((x) => iFaixa(x!.faixa_nome) >= faixas.length - 2).length / rs.length) * 100) : null
  }
  const pT = pctTopo(aT), pAnt = pctTopo(aAnt)
  const comRes = time.filter((p) => tendencia(p.id) != null)
  const cont = (t: Tendencia) => comRes.filter((p) => tendencia(p.id) === t).length

  // Matriz 9box (mesma regra do painel do RH): competências = faixa no ciclo; resultados = evolução sobre o ciclo anterior
  const topo = faixas.length - 1
  const pares = time.map((p) => ({ p, at: aT ? resDe(p.id, aT) : undefined, an: aAnt ? resDe(p.id, aAnt) : undefined })).filter((x) => x.at && x.an)
  const linhaBox = (x: (typeof pares)[number]) => { const a = iFaixa(x.at!.faixa_nome), b = iFaixa(x.an!.faixa_nome); return a > b || (a === topo && b === topo) ? 2 : a === b ? 1 : 0 }
  const colBox = (x: (typeof pares)[number]) => { const o = iFaixa(x.at!.faixa_nome); return o >= topo - 1 ? 2 : o === 1 ? 1 : 0 }
  const boxDe = (id: string) => { const x = pares.find((y) => y.p.id === id); return x ? BOX[linhaBox(x)][colBox(x)] : null }
  const celulas = [2, 1, 0].flatMap((lin) => [0, 1, 2].map((col) => {
    const q = BOX[lin][col]
    const l = pares.filter((x) => linhaBox(x) === lin && colBox(x) === col)
    return { q, n: l.length, detalhe: { titulo: `Box ${q.num} · ${q.nome}`, sub: `Competências pela faixa de ${aT}; resultados pela evolução de ${aAnt} para ${aT}.`, acoes: q.acoes,
      colunas: ['Colaborador', 'Cargo', String(aAnt ?? ''), String(aT ?? '')],
      linhas: l.map((x) => [x.p.nome, x.p.cargo ?? '—', x.an!.faixa_nome ?? '—', x.at!.faixa_nome ?? '—'] as Cel[]) } as Detalhe }
  }))

  // PDI do ciclo de desenvolvimento atual (ano do último ciclo + 1)
  const anoPdi = (aT ?? new Date().getFullYear()) + 1
  const pdiDe = (id: string) => {
    const os = objs.filter((o) => o.pessoa_id === id && o.ano === anoPdi)
    if (!os.length) return null
    // objetivo sem tarefas conta como uma ação
    const acoes = os.flatMap((o) => (o.tarefas?.length ? o.tarefas.map((t) => t.status) : [o.status]))
    return { objetivos: os.length, tarefas: acoes.length, tarefasOk: acoes.filter((x) => x === 'concluido').length }
  }

  const b = busca.trim().toLowerCase()
  const lista = time.filter((p) => (!filtro || tendencia(p.id) === filtro) && (!b || `${p.nome} ${p.cargo ?? ''}`.toLowerCase().includes(b)))
  const pag = usePagina(lista, [filtro, busca, escopo, aT])

  function exportar() {
    baixarCsv(`evolucao_equipe_${aT ?? ''}.csv`, [
      ['Colaborador', 'Cargo', 'Gestor', ...anosTabela.map((a) => `Faixa ${a}`), 'Tendência', `PDI ${anoPdi}`],
      ...lista.map((p) => {
        const t = tendencia(p.id); const pd = pdiDe(p.id)
        return [p.nome, p.cargo, nomeDe[p.gestor_id ?? ''] ?? '', ...anosTabela.map((a) => resDe(p.id, a)?.faixa_nome ?? ''),
          t ? TEND[t].t : 'Sem resultado', pd ? `${pd.objetivos} objetivo(s), ${pd.tarefasOk}/${pd.tarefas} ações` : 'Sem PDI']
      }),
    ])
  }

  if (!pessoas) return <div className="card"><p className="muted">Carregando…</p></div>
  const pFicha = ficha ? pessoas.find((p) => p.id === ficha) : null
  const temIndiretos = pessoas.length > diretosIds.size

  return (
    <div className="estrategico">
      <div className="cabecalho">
        <div><div className="migalha">Visão do gestor</div><h1>Evolução da equipe</h1>
          <span className="muted">A faixa de cada liderado nos Ciclos Avaliativos, a Matriz 9box do time e o PDI. O histórico é o da pessoa, mesmo nos ciclos em que ela tinha outro gestor.</span></div>
        <div className="linha">
          {anos.length > 0 && <select value={aT} onChange={(e) => setAnoSel(Number(e.target.value))} aria-label="Ciclo">{[...anos].reverse().map((a) => <option key={a} value={a}>Ciclo {a}</option>)}</select>}
          <button onClick={exportar} disabled={!lista.length}>Exportar planilha</button>
        </div>
      </div>

      {temIndiretos && (
        <div className="seg" role="tablist" aria-label="Quem entra">
          <button role="tab" aria-selected={escopo === 'diretos'} onClick={() => setEscopo('diretos')}>Meus diretos ({diretosIds.size})</button>
          <button role="tab" aria-selected={escopo === 'todos'} onClick={() => setEscopo('todos')}>Toda a estrutura ({pessoas.length})</button>
        </div>
      )}

      {time.length === 0 ? <div className="card"><p className="muted">Você não tem liderados ativos no organograma.</p></div> : anos.length === 0 ? (
        <div className="card"><p className="muted">Ainda não há resultados de Ciclo Avaliativo para a sua equipe.</p></div>
      ) : <>
        <div className="kpis">
          <div className="kpi-card"><span className="kpi-t">Liderados</span><span className="kpi-n">{time.length}</span><span className="muted">{comRes.length} com resultado em {aT}</span></div>
          {(['subiu', 'manteve', 'caiu'] as Tendencia[]).map((t) => (
            <button key={t} className="kpi-card" aria-pressed={filtro === t} onClick={() => setFiltro(filtro === t ? '' : t)}>
              <span className="kpi-t">{TEND[t].t}</span><span className="kpi-n">{cont(t)}</span><span className="muted">{aAnt ? `de ${aAnt} para ${aT}` : 'sem ciclo anterior'}</span>
            </button>
          ))}
          <div className="kpi-card"><span className="kpi-t">Desenvolvido ou Consolidado</span><span className="kpi-n">{pT == null ? '—' : `${pT}%`}</span>
            <span className="muted">{pAnt != null ? `do time em ${aT} (${pAnt}% em ${aAnt})` : `do time em ${aT}`}</span></div>
        </div>

        <div className="painel-duas">
          <section className="card">
            <h2>Faixas do time por ciclo</h2>
            <span className="muted">Quem está hoje na sua equipe, ciclo a ciclo. Clique na faixa para ver as pessoas.</span>
            {anosTabela.map((a) => {
              const rs = time.map((p) => ({ p, r: resDe(p.id, a) })).filter((x) => x.r)
              return (
                <div key={a} className="dist-linha">
                  <span>{a}</span>
                  <div className="pilha">
                    {faixas.map((f, i) => {
                      const l = rs.filter((x) => x.r!.faixa_nome === f.nome)
                      return l.length > 0 && (
                        <button key={f.nome} style={{ flex: l.length, background: COR_FAIXA[i], color: TXT_FAIXA[i] }} title={`${f.nome}: ${l.length}`}
                          onClick={() => setDet({ titulo: `${f.nome} em ${a}`, colunas: ['Colaborador', 'Cargo'], linhas: l.map((x) => [x.p.nome, x.p.cargo ?? '—']) })}>{l.length}</button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            <div className="legenda">{faixas.map((f, i) => <span key={f.nome}><i style={{ background: COR_FAIXA[i] }} />{f.nome}</span>)}</div>
          </section>

          <section className="card">
            <h2>Matriz 9box do time</h2>
            <span className="muted">{aAnt ? `Competências pela faixa de ${aT}. Resultados pela evolução de ${aAnt} para ${aT}. Clique no box para ver as pessoas e o encaminhamento.` : 'Precisa de resultados em dois ciclos.'}</span>
            <div className="nove">
              <span className="eixo-y">Resultados →</span>
              <span className="nove-faixa-y" style={{ gridRow: 1 }}>Atingido</span>
              <span className="nove-faixa-y" style={{ gridRow: 2 }}>Próximo ao esperado</span>
              <span className="nove-faixa-y" style={{ gridRow: 3 }}>Abaixo do esperado</span>
              {celulas.map((c, i) => (
                <button key={c.q.num} className="nove-c" style={{ background: c.q.bg, color: c.q.fg, gridRow: Math.floor(i / 3) + 1, gridColumn: (i % 3) + 3 }} onClick={() => setDet(c.detalhe)} title={`Box ${c.q.num}: ${c.q.nome}`}>
                  <i className="nove-num">{c.q.num}</i><b>{c.n}</b>
                </button>
              ))}
              <span className="nove-faixa-x" style={{ gridColumn: 3 }}>A desenvolver</span>
              <span className="nove-faixa-x" style={{ gridColumn: 4 }}>Em desenvolvimento</span>
              <span className="nove-faixa-x" style={{ gridColumn: 5 }}>Desenvolvido e Referência</span>
              <span className="eixo-x">Competências →</span>
            </div>
            {comRes.length > pares.length && <span className="muted">{comRes.length - pares.length} {comRes.length - pares.length === 1 ? 'pessoa sem resultado' : 'pessoas sem resultado'} em {aAnt ?? 'ciclo anterior'} {comRes.length - pares.length === 1 ? 'fica' : 'ficam'} fora da matriz.</span>}
          </section>
        </div>

        <section className="card" style={{ padding: 8 }}>
          <div className="linha entre" style={{ padding: '12px 12px 4px' }}>
            <h2>Evolução por colaborador</h2>
            <input type="search" placeholder="Buscar por nome ou cargo" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '1 1 240px', maxWidth: 360 }} aria-label="Buscar" />
          </div>
          {filtro && <div className="aviso neutro" style={{ margin: '0 12px' }}>Mostrando: {TEND[filtro].t.toLowerCase()} ({aAnt} para {aT}). <button className="pequeno" onClick={() => setFiltro('')}>Limpar</button></div>}
          <div className="tabela-box"><table>
            <thead><tr><th>Colaborador</th>{anosTabela.map((a) => <th key={a} className="c">{a}</th>)}<th className="c">Tendência</th><th>PDI {anoPdi}</th><th /></tr></thead>
            <tbody>{pag.fatia.map((p) => {
              const t = tendencia(p.id); const pd = pdiDe(p.id)
              return (
                <tr key={p.id}>
                  <td><strong>{p.nome}</strong><div className="muted">{p.cargo ?? '—'}{!diretosIds.has(p.id) && p.gestor_id && <> · time de {nomeDe[p.gestor_id] ?? '—'}</>}</div></td>
                  {anosTabela.map((a) => { const r = resDe(p.id, a); const i = iFaixa(r?.faixa_nome ?? null)
                    return <td key={a} className="c">{r ? <span className="pill" style={{ background: COR_FAIXA[i] ?? '#eef2f7', color: TXT_FAIXA[i] ?? '#130c0e' }}>{r.faixa_nome ?? '—'}</span> : <span className="muted">—</span>}</td> })}
                  <td className="c">{t ? <span className={`pill ${TEND[t].cor}`}>{TEND[t].s} {t === 'novo' ? 'Novo' : t === 'subiu' ? 'Subiu' : t === 'caiu' ? 'Caiu' : 'Manteve'}</span> : <span className="muted">sem resultado</span>}</td>
                  <td>{pd ? <span>{pd.objetivos} objetivo(s){pd.tarefas > 0 && <span className="muted"> · {pd.tarefasOk}/{pd.tarefas} ações</span>}</span> : <span className="muted">sem PDI</span>}</td>
                  <td><button className="pequeno" onClick={() => setFicha(p.id)}>Ver evolução</button></td>
                </tr>
              )
            })}</tbody>
          </table></div>
          <Paginacao total={lista.length} pagina={pag.pagina} onPagina={pag.setPagina} nome="liderados" />
          <div className="legenda" style={{ padding: '8px 12px' }}>{faixas.map((f, i) => <span key={f.nome}><i style={{ background: COR_FAIXA[i] }} />{f.nome}</span>)}</div>
        </section>
      </>}

      {det && <GavetaDetalhe det={det} onFechar={() => setDet(null)} />}
      {pFicha && <FichaEvolucao p={pFicha} res={res.filter((r) => r.pessoa_id === pFicha.id).sort((a, b) => a.rodada.ano - b.rodada.ano)}
        objs={objs.filter((o) => o.pessoa_id === pFicha.id)} faixas={faixas} box={boxDe(pFicha.id)} aT={aT} aAnt={aAnt} onFechar={() => setFicha(null)} />}
    </div>
  )
}

function FichaEvolucao({ p, res, objs, faixas, box, aT, aAnt, onFechar }: {
  p: Pessoa; res: Res[]; objs: Obj[]; faixas: Faixa[]; box: (typeof BOX)[number][number] | null; aT?: number; aAnt?: number; onFechar: () => void
}) {
  const iFaixa = (n: string | null) => faixas.findIndex((f) => f.nome === n)
  // linha do tempo das faixas: cada faixa é um degrau (sem nota em número)
  const W = 640, pe = 150, pd = 24, pt = 16, passo = 34
  const H = pt + passo * Math.max(faixas.length - 1, 1) + 34
  const x = (i: number) => pe + (res.length <= 1 ? (W - pe - pd) / 2 : (i * (W - pe - pd)) / (res.length - 1))
  const y = (i: number) => pt + (faixas.length - 1 - i) * passo
  const pontos = res.map((r, i) => ({ r, i, f: iFaixa(r.faixa_nome) })).filter((q) => q.f >= 0)
  const primeiro = pontos[0], ultimo = pontos[pontos.length - 1]
  const mud = (a: number, b: number) => (b > a ? { t: '↑ Subiu', c: 'ok' } : b < a ? { t: '↓ Caiu', c: 'erro' } : { t: '= Manteve', c: 'neutro' })
  return (
    <div className="gaveta-fundo" onClick={onFechar}>
      <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`Evolução de ${p.nome}`} onClick={(e) => e.stopPropagation()}>
        <div className="linha entre">
          <div><span className="muted">Evolução nos Ciclos Avaliativos</span><h2 style={{ fontSize: 22 }}>{p.nome}</h2><span className="muted">{p.cargo ?? '—'}{p.data_admissao && <> · na empresa desde {data(p.data_admissao)}</>}</span></div>
          <button className="pequeno" onClick={onFechar}>Fechar</button>
        </div>

        {pontos.length === 0 ? <p className="muted">Sem resultados de Ciclo Avaliativo.</p> : <>
          <div className="kpis">
            <div className="kpi-card"><span className="kpi-t">Ciclos avaliados</span><span className="kpi-n">{pontos.length}</span><span className="muted">{primeiro.r.rodada.ano} a {ultimo.r.rodada.ano}</span></div>
            <div className="kpi-card"><span className="kpi-t">Faixa em {ultimo.r.rodada.ano}</span><span className="kpi-n" style={{ fontSize: 22 }}>{ultimo.r.faixa_nome}</span></div>
            {pontos.length > 1 && <div className="kpi-card"><span className="kpi-t">Desde {primeiro.r.rodada.ano}</span><span className="kpi-n" style={{ fontSize: 22 }}>{mud(primeiro.f, ultimo.f).t}</span><span className="muted">{primeiro.r.faixa_nome} → {ultimo.r.faixa_nome}</span></div>}
          </div>

          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Faixa por ciclo">
            {faixas.map((f, i) => (
              <g key={f.nome}>
                <rect x={pe - 6} width={W - pe - pd + 12} y={y(i) - passo / 2 + 2} height={passo - 4} rx="6" fill={COR_FAIXA[i]} opacity={0.22} />
                <text x={pe - 14} y={y(i) + 4} fontSize="12" textAnchor="end" fill="#2f4858">{f.nome}</text>
              </g>
            ))}
            {res.map((r, i) => <text key={r.rodada.ano} x={x(i)} y={H - 8} fontSize="12" textAnchor="middle" fill="#5b6472">{r.rodada.ano}</text>)}
            {pontos.length > 1 && <path d={pontos.map((q, j) => `${j ? 'L' : 'M'}${x(q.i)},${y(q.f)}`).join(' ')} fill="none" stroke="#006666" strokeWidth="3" />}
            {pontos.map((q) => <circle key={q.r.rodada.ano} cx={x(q.i)} cy={y(q.f)} r="6" fill="#006666"><title>{`${q.r.rodada.ano}: ${q.r.faixa_nome}`}</title></circle>)}
          </svg>

          <div className="tabela-box"><table>
            <thead><tr><th>Ciclo</th><th>Faixa</th><th>Em relação ao ciclo anterior</th></tr></thead>
            <tbody>{[...pontos].reverse().map((q, k, arr) => {
              const ant = arr[k + 1]; const m = ant ? mud(ant.f, q.f) : null
              return (
                <tr key={q.r.rodada.ano}><td>{q.r.rodada.ano}</td>
                  <td><span className="pill" style={{ background: COR_FAIXA[q.f], color: TXT_FAIXA[q.f] }}>{q.r.faixa_nome}</span></td>
                  <td>{m ? <span className={`pill ${m.c}`}>{m.t}</span> : <span className="muted">primeiro ciclo</span>}</td></tr>
              )
            })}</tbody>
          </table></div>
        </>}

        {box && (
          <section className="aviso neutro" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong>Box {box.num} da Matriz 9box ({aAnt} para {aT}): {box.nome}</strong>
            <span className="muted">Encaminhamento sugerido:</span>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{box.acoes.map((a) => <li key={a}>{a}</li>)}</ul>
          </section>
        )}

        <h3>PDI</h3>
        {objs.length === 0 ? <p className="muted">Nenhum objetivo de PDI registrado.</p> : (
          <div className="tabela-box"><table>
            <thead><tr><th>Ano</th><th>Objetivo</th><th>Prazo</th><th className="c">Ações</th><th>Status</th></tr></thead>
            <tbody>{[...objs].sort((a, b) => b.ano - a.ano).map((o, k) => {
              const t = o.tarefas ?? []
              return <tr key={k}><td>{o.ano}</td><td>{o.nome}</td><td>{data(o.fim)}</td><td className="c">{t.length ? `${t.filter((x) => x.status === 'concluido').length}/${t.length}` : (o.status === 'concluido' ? '1/1' : '0/1')}</td><td>{o.status === 'concluido' ? <span className="pill ok">Concluído</span> : <span className="pill pend">{o.status.replace('_', ' ')}</span>}</td></tr>
            })}</tbody>
          </table></div>
        )}
      </aside>
    </div>
  )
}
