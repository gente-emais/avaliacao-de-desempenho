import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase, type Pessoa } from '../../lib/supabase'
import { baixarCsv, data } from '../../lib/format'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { carregarJornada, type Jornada } from '../../components/JornadaAvd'
import { PillSituacao, Progresso, SITUACAO, ORDEM_SITUACAO, TabelaTarefas, situacao, type SituacaoPdi } from '../../components/PdiComum'
import { listaDiretorias, montarDiretoriaDe } from '../../lib/diretorias'
import { carregarPdi, type ObjPdi, montarPdi } from '../../lib/pdiDados'

// PDI dos colaboradores (Visão Gente e Gestão): só a lista de pessoas e o status de cada ação.
// Os números consolidados (adesão, por diretoria) ficam no Painel · Desenvolvimento.
// Só consulta: quem cria e atualiza é o colaborador com o gestor.
type Obj = ObjPdi
interface Detalhe extends Obj {
  competencia: { nome: string } | null; criador: { nome: string } | null
  comentarios: { id: string; texto: string; criado_em: string; autor: { nome: string } | null }[]
}
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export default function PdiColaboradores() {
  const [params, setParams] = useSearchParams()
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [objs, setObjs] = useState<Obj[]>([])
  const [lideres, setLideres] = useState<Record<string, string>>({})
  const [jornada, setJornada] = useState<Record<string, Jornada>>({})
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [gestor, setGestor] = useState('')
  const [ver, setVer] = useState<Pessoa | null>(null)
  const ano = Number(params.get('ano') ?? new Date().getFullYear())
  const aba = params.get('aba') === 'acoes' ? 'acoes' : 'pessoas'
  const situacaoF = params.get('situacao') ?? ''
  const acaoF = (params.get('acao') ?? '') as SituacaoPdi | ''
  const dirF = params.get('diretoria') ?? ''
  const mudarVarios = (m: Record<string, string>) => setParams((p) => { const n = new URLSearchParams(p); Object.entries(m).forEach(([k, v]) => { if (v) n.set(k, v); else n.delete(k) }); return n })
  const mudar = (k: string, v: string) => mudarVarios({ [k]: v })

  useEffect(() => {
    ;(async () => {
      const x = await carregarPdi()
      setPessoas(x.pessoas); setObjs(x.objs); setLideres(x.lideres)
      setJornada(await carregarJornada(x.pessoas.filter((p) => p.ativo).map((p) => p.id)))
      setCarregando(false)
    })()
  }, [])

  const diretoriaDe = useMemo(() => montarDiretoriaDe(pessoas, lideres), [pessoas, lideres])
  const diretorias = useMemo(() => listaDiretorias(pessoas, lideres), [pessoas, lideres])
  const anos = useMemo(() => [...new Set([new Date().getFullYear(), ...objs.map((o) => o.ano)])].sort((a, b) => b - a), [objs])
  const { mapa, linhas, acoes } = useMemo(() => montarPdi(pessoas, objs, jornada, ano, diretoriaDe), [pessoas, objs, jornada, ano, diretoriaDe])
  const gestores = useMemo(() => [...new Set(linhas.filter((l) => !dirF || l.dir.id === dirF).map((l) => l.p.gestor_id).filter(Boolean))]
    .map((g) => ({ id: g as string, nome: mapa[g as string]?.nome ?? '—' })).sort((a, b) => a.nome.localeCompare(b.nome)), [linhas, mapa, dirF])

  const filtroBase = (p: Pessoa) => (!dirF || diretoriaDe(p.id).id === dirF) && (!gestor || p.gestor_id === gestor)
  const lista = linhas.filter((l) => filtroBase(l.p)
    && (!busca || norm(`${l.p.nome} ${l.p.cargo ?? ''}`).includes(norm(busca)))
    && (!situacaoF || (situacaoF === 'com' ? l.total > 0 : situacaoF === 'sem' ? l.total === 0 : situacaoF === 'rec' ? l.recomendado : situacaoF === 'atr' ? l.atrasados + l.tarefasAtraso > 0 : l.total > 0 && l.concluidos === l.total)))
    .sort((a, b) => a.p.nome.localeCompare(b.p.nome))
  const acoesBase = acoes.filter((a) => filtroBase(a.p) && (!busca || norm(`${a.p.nome} ${a.t.nome} ${a.o.nome}`).includes(norm(busca))))
  const acoesLista = acoesBase.filter((a) => !acaoF || a.s === acaoF)
    .sort((a, b) => ORDEM_SITUACAO.indexOf(b.s) - ORDEM_SITUACAO.indexOf(a.s) || (a.t.fim ?? '').localeCompare(b.t.fim ?? '') || a.p.nome.localeCompare(b.p.nome))
  const pagPessoas = usePagina(lista, [busca, gestor, situacaoF, ano, dirF])
  const pagAcoes = usePagina(acoesLista, [busca, gestor, acaoF, ano, dirF])

  function exportar() {
    if (aba === 'acoes') return baixarCsv(`pdi_acoes_${ano}.csv`, [
      ['Colaborador', 'Diretoria', 'Gestor', 'Objetivo', 'Tipo', 'Ação', 'Descrição', 'Início', 'Final', 'Status'],
      ...acoesLista.map((a) => [a.p.nome, diretoriaDe(a.p.id).titulo, mapa[a.p.gestor_id ?? '']?.nome, a.o.nome, a.o.tipo === 'carreira' ? 'Carreira' : 'Desenvolvimento', a.t.nome, a.t.descricao, a.t.inicio && data(a.t.inicio), a.t.fim && data(a.t.fim), SITUACAO[a.s].rotulo]),
    ])
    baixarCsv(`pdi_colaboradores_${ano}.csv`, [
      ['Colaborador', 'Cargo', 'Diretoria', 'Gestor', 'Situação no cadastro', 'Objetivos', 'Concluídos', 'Objetivos em atraso', 'Ações', 'Ações concluídas', 'Ações em atraso', 'Horas planejadas', 'Horas concluídas', 'PDI recomendado após feedback'],
      ...lista.map((l) => [l.p.nome, l.p.cargo, l.dir.titulo, mapa[l.p.gestor_id ?? '']?.nome, l.p.ativo ? 'Ativo' : 'Desligado', l.total, l.concluidos, l.atrasados, l.tarefas, l.tarefasFeitas, l.tarefasAtraso, l.horas, l.horasFeitas, l.recomendado ? `Sim (feedback ${l.fbAno})` : '']),
    ])
  }

  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">Visão Gente e Gestão</div><h1>PDI dos colaboradores</h1>
          <span className="muted">Lista de pessoas e status de cada ação. Os números consolidados ficam no <Link to={`/rh/desenvolvimento`}>Painel · Desenvolvimento</Link>.</span></div>
        <div className="linha">
          <select value={ano} onChange={(e) => mudar('ano', e.target.value)} aria-label="Ano">{anos.map((a) => <option key={a} value={a}>PDI {a}</option>)}</select>
          <button onClick={exportar}>Exportar planilha</button>
        </div>
      </div>

      {carregando ? <div className="card"><p className="muted">Carregando…</p></div> : <>
        <div className="seg" role="tablist" aria-label="Visão" style={{ alignSelf: 'flex-start' }}>
          {[['pessoas', 'Colaboradores'], ['acoes', 'Ações']].map(([k, r]) => (
            <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => mudar('aba', k === 'pessoas' ? '' : k)}>{r}</button>
          ))}
        </div>

        <section className="card" style={{ padding: 8 }}>
          <div className="linha" style={{ padding: '12px 12px 4px', gap: 8 }}>
            <input type="search" placeholder={aba === 'acoes' ? 'Buscar por colaborador, objetivo ou ação' : 'Buscar colaborador por nome ou cargo'} value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '2 1 240px' }} aria-label="Buscar" />
            <select value={dirF} onChange={(e) => mudar('diretoria', e.target.value)} aria-label="Diretoria" style={{ flex: '1 1 160px' }}>
              <option value="">Todas as diretorias</option>{diretorias.map((g) => <option key={g.id} value={g.id}>{g.titulo}</option>)}
            </select>
            <select value={gestor} onChange={(e) => setGestor(e.target.value)} aria-label="Gestor" style={{ flex: '1 1 160px' }}><option value="">Todos os gestores</option>{gestores.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select>
            {aba === 'pessoas' ? (
              <select value={situacaoF} onChange={(e) => mudar('situacao', e.target.value)} aria-label="Situação" style={{ flex: '1 1 160px' }}>
                <option value="">Todas as situações</option><option value="com">Com PDI</option><option value="sem">Sem PDI</option>
                <option value="rec">PDI recomendado (após feedback)</option><option value="atr">Com algo em atraso</option><option value="ok">Tudo concluído</option>
              </select>
            ) : (
              <select value={acaoF} onChange={(e) => mudar('acao', e.target.value)} aria-label="Status da ação" style={{ flex: '1 1 160px' }}>
                <option value="">Todos os status</option>{ORDEM_SITUACAO.map((k) => <option key={k} value={k}>{SITUACAO[k].rotulo}</option>)}
              </select>
            )}
          </div>

          {aba === 'acoes' && (
            <div className="linha" style={{ padding: '4px 12px', gap: 6 }}>
              {ORDEM_SITUACAO.map((k) => {
                const n = acoesBase.filter((a) => a.s === k).length
                return <button key={k} type="button" className={`pequeno${acaoF === k ? ' primario' : ''}`} onClick={() => mudar('acao', acaoF === k ? '' : k)}><i className={`ponto-s ${SITUACAO[k].cor}`} />{SITUACAO[k].rotulo}: {n}</button>
              })}
            </div>
          )}

          {aba === 'pessoas' ? (
            <div className="tabela-box"><table>
              <thead><tr><th>Colaborador</th><th>Diretoria</th><th>Gestor</th><th style={{ minWidth: 150 }}>Ações concluídas</th><th>Status</th><th /></tr></thead>
              <tbody>{pagPessoas.fatia.map((l) => {
                const tem = objs.some((o) => o.pessoa_id === l.p.id)
                return (
                  <tr key={l.p.id}>
                    <td><strong>{l.p.nome}</strong>{!l.p.ativo && <span className="pill neutro" style={{ marginLeft: 6 }}>Desligado</span>}<div className="muted">{l.p.cargo}</div></td>
                    <td>{l.dir.titulo}</td>
                    <td>{mapa[l.p.gestor_id ?? '']?.nome ?? '—'}</td>
                    <td>{l.tarefas ? <Progresso feitos={l.tarefasFeitas} total={l.tarefas} /> : <span className="muted">—</span>}</td>
                    <td>
                      {l.total === 0
                        ? (l.recomendado ? <span className="pill pend" title={`Teve feedback em ${l.fbAno}`}>Recomendado</span> : <span className="pill neutro">Sem PDI</span>)
                        : l.atrasados + l.tarefasAtraso > 0 ? <span className="pill erro" title={`${l.atrasados} objetivo(s) e ${l.tarefasAtraso} ação(ões) em atraso`}>Em atraso</span>
                        : l.concluidos === l.total ? <span className="pill ok">Concluído</span> : <span className="pill info">Em andamento</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}><button className="pequeno" style={{ whiteSpace: 'nowrap' }} disabled={!tem} title={tem ? undefined : 'Ainda sem objetivos cadastrados'} onClick={() => setVer(l.p)}>Ver PDI</button></td>
                  </tr>
                )
              })}
              {lista.length === 0 && <tr><td colSpan={6} className="muted">Ninguém encontrado com esses filtros.</td></tr>}
              </tbody>
            </table></div>
          ) : (
            <div className="tabela-box"><table className="tabela-tarefas">
              <thead><tr><th>Colaborador</th><th>Objetivo</th><th>Ação</th><th>Início</th><th>Final</th><th>Status</th></tr></thead>
              <tbody>{pagAcoes.fatia.map((a) => (
                <tr key={a.t.id}>
                  <td><button type="button" className="link" onClick={() => setVer(a.p)}>{a.p.nome}</button><div className="muted">{diretoriaDe(a.p.id).titulo}</div></td>
                  <td>{a.o.nome}</td>
                  <td><strong>{a.t.nome}</strong>{'doObjetivo' in a.t && a.t.doObjetivo && <div className="muted">Objetivo sem tarefas: conta como uma ação</div>}{a.t.descricao && <div className="muted" style={{ maxWidth: 420 }}>{a.t.descricao.length > 180 ? a.t.descricao.slice(0, 180) + '…' : a.t.descricao}</div>}</td>
                  <td>{a.t.inicio ? data(a.t.inicio) : '—'}</td>
                  <td>{a.t.fim ? data(a.t.fim) : '—'}</td>
                  <td><PillSituacao s={a.s} /></td>
                </tr>
              ))}
              {acoesLista.length === 0 && <tr><td colSpan={6} className="muted">Nenhuma ação encontrada com esses filtros.</td></tr>}
              </tbody>
            </table></div>
          )}
          <div style={{ padding: '8px 12px 12px' }}>
            {aba === 'pessoas'
              ? <Paginacao total={lista.length} pagina={pagPessoas.pagina} onPagina={pagPessoas.setPagina} nome="pessoas" />
              : <Paginacao total={acoesLista.length} pagina={pagAcoes.pagina} onPagina={pagAcoes.setPagina} nome="ações" />}
          </div>
        </section>
      </>}

      {ver && <GavetaPdi pessoa={ver} gestor={mapa[ver.gestor_id ?? '']?.nome ?? null} diretoria={diretoriaDe(ver.id).titulo} anoInicial={ano} onFechar={() => setVer(null)} />}
    </>
  )
}

function GavetaPdi({ pessoa, gestor, diretoria, anoInicial, onFechar }: { pessoa: Pessoa; gestor: string | null; diretoria: string; anoInicial: number; onFechar: () => void }) {
  const [objs, setObjs] = useState<Detalhe[] | null>(null)
  const [anoSel, setAnoSel] = useState<number>(anoInicial)
  useEffect(() => {
    supabase.from('pdi_objetivos')
      .select('*, competencia:competencias(nome), criador:pessoas!pdi_objetivos_criado_por_fkey(nome), tarefas:pdi_tarefas(id, ordem, nome, descricao, inicio, fim, status, concluida), comentarios:pdi_comentarios(id, texto, criado_em, autor:pessoas(nome))')
      .eq('pessoa_id', pessoa.id).order('inicio')
      .then(({ data: d }) => {
        const l = (d as unknown as Detalhe[]) ?? []
        setObjs(l)
        if (l.length && !l.some((o) => o.ano === anoInicial)) setAnoSel(Math.max(...l.map((o) => o.ano)))
      })
  }, [pessoa.id])
  const anos = [...new Set((objs ?? []).map((o) => o.ano))].sort((a, b) => b - a)
  const doAno = (objs ?? []).filter((o) => o.ano === anoSel)
  return (
    <div className="gaveta-fundo" onClick={onFechar}>
      <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`PDI de ${pessoa.nome}`} onClick={(e) => e.stopPropagation()}>
        <div className="linha entre">
          <div><div className="migalha">PDI</div><h2>{pessoa.nome}</h2><span className="muted">{[pessoa.cargo, diretoria, gestor && `gestor: ${gestor}`].filter(Boolean).join(' · ')}</span></div>
          <button className="pequeno" onClick={onFechar}>Fechar</button>
        </div>
        {objs === null ? <p className="muted">Carregando…</p> : <>
          {anos.length > 1 && <div className="seg" role="tablist" aria-label="Ano">{anos.map((a) => <button key={a} type="button" role="tab" aria-selected={a === anoSel} onClick={() => setAnoSel(a)}>PDI {a}</button>)}</div>}
          {doAno.length === 0 && <p className="muted">Nenhum objetivo em {anoSel}.</p>}
          {doAno.map((o) => {
            const feitas = o.tarefas.filter((t) => t.status === 'concluido').length
            return (
              <section key={o.id} className="card" style={{ padding: 16, gap: 8 }}>
                <div className="linha">
                  <span className={`pill ${o.tipo === 'carreira' ? 'roxo' : 'info'}`}>{o.tipo === 'carreira' ? 'Carreira' : 'Desenvolvimento'}</span>
                  <PillSituacao s={situacao(o.status, o.fim)} />
                </div>
                <h3 style={{ margin: 0 }}>{o.nome}</h3>
                <span className="muted">{data(o.inicio)} a {data(o.fim)}{o.carga_horaria ? ` · ${o.carga_horaria}h` : ''}{o.competencia ? ` · Competência: ${o.competencia.nome}` : ''}{o.criador ? ` · Criado por: ${o.criador.nome}` : ''}</span>
                {o.descricao && <p className="texto-longo" style={{ margin: 0 }}>{o.descricao}</p>}
                <span className="muted">{o.tarefas.length ? `${feitas} / ${o.tarefas.length} tarefas concluídas` : `Sem tarefas: o próprio objetivo conta como ${o.status === 'concluido' ? '1 / 1' : '0 / 1'} tarefa concluída`}</span>
                {o.tarefas.length > 0 && <TabelaTarefas tarefas={o.tarefas} />}
                {o.comentarios.length > 0 && <div style={{ display: 'grid', gap: 4 }}>
                  {o.comentarios.map((c) => <p key={c.id} className="muted" style={{ margin: 0 }}><strong>{c.autor?.nome}</strong> · {data(c.criado_em)}: {c.texto}</p>)}
                </div>}
              </section>
            )
          })}
        </>}
      </aside>
    </div>
  )
}
