import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LIMITE } from '../../components/VerMais'
import Paginacao from '../../components/Paginacao'
import { carregarJornada, type Jornada } from '../../components/JornadaAvd'
import { BarraSituacoes, LegendaSituacoes, Progresso, contarSituacoes, situacao } from '../../components/PdiComum'
import { montarDiretoriaDe } from '../../lib/diretorias'
import { carregarPdi, montarPdi } from '../../lib/pdiDados'
import { CabecalhoPainel, COR_FAIXA, GavetaDetalhe, TXT_FAIXA, sem, usePainel } from './PainelComum'

// Painel estratégico · Desenvolvimento: Matriz 9box, pontos de atenção, faixas e o PDI consolidado
// (adesão, objetivos e ações por diretoria). A lista de pessoas e ações fica em PDI dos colaboradores.
export default function PainelDesenvolvimento() {
  const pn = usePainel()
  const { ano, d, c, erro, dir, setDir, gestor, det, setDet } = pn
  const raiz = useRef<HTMLDivElement>(null)
  const ir = useNavigate()
  const [pg, setPg] = useState(1)
  useEffect(() => setPg(1), [ano, dir, gestor])

  // PDI (objetivos com as ações) para o bloco consolidado
  const [pdi, setPdi] = useState<Awaited<ReturnType<typeof carregarPdi>> | null>(null)
  const [jornada, setJornada] = useState<Record<string, Jornada>>({})
  useEffect(() => {
    carregarPdi().then(async (x) => {
      setPdi(x)
      setJornada(await carregarJornada(x.pessoas.filter((p) => p.ativo).map((p) => p.id)))
    }).catch(() => setPdi({ pessoas: [], objs: [], lideres: {} }))
  }, [])
  const dirPdi = useMemo(() => montarDiretoriaDe(pdi?.pessoas ?? [], pdi?.lideres ?? {}), [pdi])
  const base = useMemo(() => (pdi ? montarPdi(pdi.pessoas, pdi.objs, jornada, ano, dirPdi) : null), [pdi, jornada, ano, dirPdi])

  const cab = <CabecalhoPainel pn={pn} raiz={raiz} titulo="Desenvolvimento" sub="Matriz 9box, pontos de atenção, faixas e o PDI consolidado. Clique em qualquer número para ver quem está por trás." />
  if (erro) return <div className="aviso erro">{erro}</div>
  if (!d || !c) return <>{cab}<div className="card"><p>Carregando…</p></div></>

  const alertas = c.alertas.filter((a) => a.tela === 'desenv')
  const continuos = c.continuos.filter((x) => x.chave !== 'pdi')

  // Recorte do PDI pelos filtros do painel
  const noRecorte = (p: { id: string; gestor_id: string | null }) => (!dir || dirPdi(p.id).id === dir) && (!gestor || p.gestor_id === gestor)
  const linhas = base?.linhas.filter((l) => noRecorte(l.p)) ?? []
  const ativos = linhas.filter((l) => l.p.ativo)
  const comPdi = ativos.filter((l) => l.total > 0).length
  const objs = base?.doAno.filter((o) => base.mapa[o.pessoa_id] && noRecorte(base.mapa[o.pessoa_id])) ?? []
  const acoes = base?.acoes.filter((a) => noRecorte(a.p)) ?? []
  const cAcoes = contarSituacoes(acoes, (a) => a.s)
  const recomendados = linhas.filter((l) => l.recomendado).length
  const irPdi = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ ano: String(ano), ...(dir ? { diretoria: dir } : {}), ...extra })
    ir(`/rh/pdi?${q}`)
  }

  // Cartões por diretoria (ano e gestor; a diretoria escolhida fica destacada)
  const grupos = (() => {
    if (!base) return []
    const g: Record<string, { id: string; titulo: string; diretor: string; pessoas: typeof linhas; objs: typeof objs; acoes: typeof acoes }> = {}
    const pega = (id: string) => { const x = dirPdi(id); return (g[x.id] ||= { ...x, pessoas: [], objs: [], acoes: [] }) }
    base.linhas.filter((l) => !gestor || l.p.gestor_id === gestor).forEach((l) => pega(l.p.id).pessoas.push(l))
    base.doAno.filter((o) => !gestor || base.mapa[o.pessoa_id]?.gestor_id === gestor).forEach((o) => pega(o.pessoa_id).objs.push(o))
    base.acoes.filter((a) => !gestor || a.p.gestor_id === gestor).forEach((a) => pega(a.p.id).acoes.push(a))
    return Object.values(g).filter((x) => x.id !== 'sem').sort((a, b) => b.pessoas.length - a.pessoas.length)
  })()

  return (
    <div ref={raiz} className="estrategico">
      {cab}

      <section className="card nove-card">
        <h2>Matriz 9box</h2>
        <p className="muted">{c.nine.ano ? `Competências pela faixa de ${c.nine.ano}. Resultados pela evolução de ${c.nine.anterior} para ${c.nine.ano}. Clique no box para ver as pessoas e o encaminhamento.` : 'Precisa de resultados em dois ciclos.'}</p>
        <div className="nove">
          <span className="eixo-y">Resultados →</span>
          <span className="nove-faixa-y" style={{ gridRow: 1 }}>Atingido</span>
          <span className="nove-faixa-y" style={{ gridRow: 2 }}>Próximo ao esperado</span>
          <span className="nove-faixa-y" style={{ gridRow: 3 }}>Abaixo do esperado</span>
          {c.nine.celulas.map((q, i) => (
            <button key={q.id} className="nove-c" style={{ background: q.bg, color: q.fg, gridRow: Math.floor(i / 3) + 1, gridColumn: (i % 3) + 3 }} onClick={() => setDet(q.detalhe)} title={`Box ${q.num}: ${q.nome}`}>
              <i className="nove-num">{q.num}</i><b>{q.n}</b><span>{q.nome}</span>
            </button>
          ))}
          <span className="nove-faixa-x" style={{ gridColumn: 3 }}>A desenvolver</span>
          <span className="nove-faixa-x" style={{ gridColumn: 4 }}>Em desenvolvimento</span>
          <span className="nove-faixa-x" style={{ gridColumn: 5 }}>Desenvolvido e Referência</span>
          <span className="eixo-x">Competências →</span>
        </div>
        {c.nine.semHistorico > 0 && <span className="muted">{c.nine.semHistorico} {c.nine.semHistorico === 1 ? 'pessoa' : 'pessoas'} sem resultado no ciclo anterior {c.nine.semHistorico === 1 ? 'fica' : 'ficam'} fora da matriz.</span>}
      </section>

      <div className="painel-duas">
        <section className="card">
          <h2>Pontos de atenção</h2>
          {alertas.length === 0 && <p className="em-dia">✓ Nenhum ponto de atenção com os filtros atuais.</p>}
          {alertas.slice((pg - 1) * LIMITE, pg * LIMITE).map((a, i) => (
            <button key={i} className="alerta" onClick={() => setDet(a.detalhe)}>
              <span className={`tag t${a.nivel}`}>{a.tag}</span><span>{a.texto}</span>
            </button>
          ))}
          <Paginacao total={alertas.length} pagina={pg} onPagina={setPg} nome="pontos de atenção" />
          <h3 style={{ marginTop: 8 }}>Acompanhamento contínuo</h3>
          {continuos.map((j) => (
            <button key={j.chave} className="etapa continuo" onClick={() => setDet(j.detalhe)}>
              <strong>{j.nome}</strong>
              <span style={{ textAlign: 'right' }}><span className="etapa-p" style={{ fontSize: 22 }}>{j.pct == null ? '—' : `${j.pct}%`}</span><br /><span className={`tag t${sem(j.pct)}`}>{j.resumo}</span></span>
            </button>
          ))}
        </section>

        <section className="card">
          <h2>Distribuição das faixas · evolução</h2>
          {c.evolucao.length === 0 && <p className="muted">Sem resultados calculados.</p>}
          {c.evolucao.map((e) => (
            <div key={e.ano} className="dist-linha">
              <span>{e.ano}</span>
              <div className="pilha">
                {e.partes.map((p) => p.n > 0 && (
                  <button key={p.faixa} style={{ flex: p.n, background: COR_FAIXA[p.i] ?? '#dbe4f0', color: TXT_FAIXA[p.i] ?? '#130c0e' }}
                    title={`${p.faixa}: ${p.n}`} onClick={() => setDet(p.detalhe)}>{p.n}</button>
                ))}
              </div>
            </div>
          ))}
          <div className="legenda">{d.faixas.map((f, i) => <span key={f.nome}><i style={{ background: COR_FAIXA[i] }} />{f.nome}</span>)}</div>
          {c.porDir.ano && (
            <>
              <h3>Faixas por diretoria · {c.porDir.ano}</h3>
              <div className="tabela-box"><table className="tabela-faixas">
                <thead><tr><th>Diretoria</th>{d.faixas.map((f, i) => <th key={f.nome} className="c" title={f.nome}><i className="ponto-faixa" style={{ background: COR_FAIXA[i] }} />{f.nome}</th>)}</tr></thead>
                <tbody>{c.porDir.linhas.map((l) => (
                  <tr key={l.dir} className="clicavel" onClick={() => setDet(l.detalhe)}><td>{l.dir}</td>{l.n.map((n, i) => <td key={i} className="c">{n || <span className="muted">0</span>}</td>)}</tr>
                ))}</tbody>
              </table></div>
            </>
          )}
        </section>
      </div>

      <section className="card">
        <div className="linha entre">
          <div><h2>PDI {ano} · consolidado</h2><span className="muted">Objetivo sem tarefas conta como uma ação, com o status do próprio objetivo.</span></div>
          <Link className="botao pequeno" to={`/rh/pdi?ano=${ano}${dir ? `&diretoria=${dir}` : ''}`}>Ver colaboradores e ações</Link>
        </div>
        {!base ? <p className="muted">Carregando o PDI…</p> : <>
          <div className="kpis">
            <button className="kpi-card" onClick={() => irPdi({ situacao: 'com' })}>
              <span className="kpi-t">Com PDI</span><span className="kpi-n">{ativos.length ? Math.round((comPdi / ativos.length) * 100) : 0}%</span><span className="muted">{comPdi} de {ativos.length} ativos</span></button>
            <div className="kpi-card">
              <span className="kpi-t">Objetivos</span><span className="kpi-n">{objs.length}</span><span className="muted">{objs.filter((o) => o.status === 'concluido').length} concluídos</span></div>
            <button className="kpi-card" onClick={() => irPdi({ aba: 'acoes' })}>
              <span className="kpi-t">Ações concluídas</span><span className="kpi-n">{acoes.length ? Math.round((cAcoes.concluido / acoes.length) * 100) : 0}%</span><span className="muted">{cAcoes.concluido} de {acoes.length} ações</span></button>
            <button className="kpi-card" onClick={() => irPdi({ aba: 'acoes', acao: 'em_atraso' })}>
              <span className="kpi-t">Ações em atraso</span><span className="kpi-n" style={{ color: cAcoes.em_atraso ? 'var(--erro)' : undefined }}>{cAcoes.em_atraso}</span><span className="muted">prazo vencido sem concluir</span></button>
            <button className="kpi-card" onClick={() => irPdi({ situacao: 'rec' })}>
              <span className="kpi-t">PDI recomendado</span><span className="kpi-n">{recomendados}</span><span className="muted">tiveram feedback e ainda não montaram</span></button>
          </div>

          <div className="linha entre"><h3>Por diretoria</h3><LegendaSituacoes /></div>
          <span className="muted">Cada pessoa entra na diretoria do líder acima dela no organograma. Clique em uma diretoria para filtrar o painel.</span>
          <div className="diretorias-pdi">
            {grupos.map((g) => {
              const at = g.pessoas.filter((l) => l.p.ativo)
              const cp = at.filter((l) => l.total > 0).length
              const co = contarSituacoes(g.objs, (o) => situacao(o.status, o.fim))
              const ca = contarSituacoes(g.acoes, (a) => a.s)
              return (
                <button key={g.id} type="button" className="card diretoria-pdi" aria-pressed={dir === g.id} onClick={() => setDir(dir === g.id ? '' : g.id)}>
                  <div><strong style={{ fontSize: 16 }}>{g.titulo}</strong><div className="muted">{g.diretor}</div></div>
                  <div className="linha-dado"><span className="muted">Com PDI</span><Progresso feitos={cp} total={at.length} /><strong /></div>
                  <div className="linha-dado"><span className="muted">Objetivos</span><BarraSituacoes c={co} alta /><strong>{g.objs.length}</strong></div>
                  <div className="linha-dado"><span className="muted">Ações</span><BarraSituacoes c={ca} alta /><strong>{g.acoes.length}</strong></div>
                  {ca.em_atraso > 0 && <span className="pill erro" style={{ alignSelf: 'flex-start' }}>{ca.em_atraso} {ca.em_atraso === 1 ? 'ação em atraso' : 'ações em atraso'}</span>}
                </button>
              )
            })}
          </div>
        </>}
      </section>

      {det && <GavetaDetalhe key={det.titulo} det={det} onFechar={() => setDet(null)} />}
    </div>
  )
}
