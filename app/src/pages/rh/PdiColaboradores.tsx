import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase, PESSOA_COLS, type Pessoa } from '../../lib/supabase'
import { baixarCsv, data } from '../../lib/format'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { carregarJornada, type Jornada } from '../../components/JornadaAvd'
import ImportarPdi from '../../components/ImportarPdi'
import {
  BarraSituacoes, LegendaSituacoes, PillSituacao, Progresso, SITUACAO, ORDEM_SITUACAO, TabelaTarefas,
  contarSituacoes, situacao, type SituacaoPdi, type StatusPdi, type TarefaPdi,
} from '../../components/PdiComum'

// PDI dos colaboradores (Visão Gente e Gestão): adesão por diretoria, andamento de cada pessoa
// e o status de cada ação. Só consulta: quem cria e atualiza é o colaborador com o gestor.
interface Obj {
  id: string; pessoa_id: string; ano: number; tipo: 'carreira' | 'desenvolvimento'; nome: string; descricao: string | null
  inicio: string; fim: string; carga_horaria: number | null; status: StatusPdi
  tarefas: TarefaPdi[]
}
interface Detalhe extends Obj {
  competencia: { nome: string } | null; criador: { nome: string } | null
  comentarios: { id: string; texto: string; criado_em: string; autor: { nome: string } | null }[]
}
interface Diretoria { id: string; titulo: string; diretor: string }
// Quem não está abaixo de nenhum líder de diretoria (o presidente) não entra nos cartões
const SEM_DIR: Diretoria = { id: 'sem', titulo: 'Presidência', diretor: '' }
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const titulo = (s: string | null) => (s ?? '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E)\b/g, (m) => m.toLowerCase())

// Busca tudo em blocos de 1.000 (limite de linhas por consulta do banco)
async function buscarTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown }>): Promise<T[]> {
  const tudo: T[] = []
  for (let de = 0; ; de += 1000) {
    const { data: d } = await consulta(de, de + 999)
    const l = (d as T[]) ?? []
    tudo.push(...l)
    if (l.length < 1000) return tudo
  }
}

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
  const [importar, setImportar] = useState(false)
  const [versao, setVersao] = useState(0)
  const ano = Number(params.get('ano') ?? new Date().getFullYear())
  const aba = params.get('aba') ?? 'diretoria'
  const situacaoF = params.get('situacao') ?? ''
  const acaoF = (params.get('acao') ?? '') as SituacaoPdi | ''
  const dirF = params.get('diretoria') ?? ''
  const mudarVarios = (m: Record<string, string>) => setParams((p) => { const n = new URLSearchParams(p); Object.entries(m).forEach(([k, v]) => { if (v) n.set(k, v); else n.delete(k) }); return n })
  const mudar = (k: string, v: string) => mudarVarios({ [k]: v })

  useEffect(() => {
    ;(async () => {
      const [ps, os, { data: pf }] = await Promise.all([
        buscarTudo<Pessoa>((de, ate) => supabase.from('pessoas').select(PESSOA_COLS).order('nome').range(de, ate)),
        buscarTudo<Obj>((de, ate) => supabase.from('pdi_objetivos').select('id, pessoa_id, ano, tipo, nome, descricao, inicio, fim, carga_horaria, status, tarefas:pdi_tarefas(id, ordem, nome, descricao, inicio, fim, status, concluida)').order('inicio').range(de, ate)),
        supabase.from('diretorias').select('lider_id, nome'),
      ])
      setPessoas(ps)
      setObjs(os)
      setLideres(Object.fromEntries(((pf as { lider_id: string; nome: string }[]) ?? []).map((x) => [x.lider_id, x.nome])))
      setJornada(await carregarJornada(ps.filter((x) => x.ativo).map((x) => x.id)))
      setCarregando(false)
    })()
  }, [versao])

  const mapa = useMemo(() => Object.fromEntries(pessoas.map((p) => [p.id, p])), [pessoas])
  // Diretoria = primeiro líder de diretoria (cadastro de diretorias) subindo pelo organograma
  const diretoriaDe = useMemo(() => {
    const cache: Record<string, Diretoria> = {}
    return (id: string): Diretoria => {
      if (cache[id]) return cache[id]
      const vistos = new Set<string>()
      let p: Pessoa | undefined = mapa[id]
      let r = SEM_DIR
      while (p && !vistos.has(p.id)) {
        if (lideres[p.id]) { r = { id: p.id, titulo: lideres[p.id], diretor: titulo(p.nome) }; break }
        vistos.add(p.id)
        p = p.gestor_id ? mapa[p.gestor_id] : undefined
      }
      return (cache[id] = r)
    }
  }, [mapa, lideres])

  const anos = useMemo(() => [...new Set([new Date().getFullYear(), ...objs.map((o) => o.ano)])].sort((a, b) => b - a), [objs])
  const doAno = useMemo(() => objs.filter((o) => o.ano === ano), [objs, ano])
  const comPdiNoAno = useMemo(() => new Set(doAno.map((o) => o.pessoa_id)), [doAno])
  // Ativos + desligados que têm PDI no ano (histórico importado)
  const universo = useMemo(() => pessoas.filter((p) => p.ativo || comPdiNoAno.has(p.id)), [pessoas, comPdiNoAno])

  const linhas = useMemo(() => universo.map((p) => {
    const os = doAno.filter((o) => o.pessoa_id === p.id)
    const ts = os.flatMap((o) => o.tarefas)
    const concl = os.filter((o) => o.status === 'concluido')
    const j = jornada[p.id]
    return {
      p, dir: diretoriaDe(p.id), total: os.length, concluidos: concl.length,
      atrasados: os.filter((o) => situacao(o.status, o.fim) === 'em_atraso').length,
      recomendado: !!j && j.pdi_ano === ano && os.length === 0 && p.ativo, fbAno: j?.ultimo_feedback_ano ?? null,
      horas: os.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0), horasFeitas: concl.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0),
      tarefas: ts.length, tarefasFeitas: ts.filter((t) => t.status === 'concluido').length,
      tarefasAtraso: ts.filter((t) => situacao(t.status, t.fim) === 'em_atraso').length,
    }
  }), [universo, doAno, jornada, ano, diretoriaDe])

  const acoes = useMemo(() => doAno.flatMap((o) => o.tarefas.map((t) => ({ t, o, p: mapa[o.pessoa_id], s: situacao(t.status, t.fim) })))
    .filter((a) => a.p), [doAno, mapa])

  const gestores = useMemo(() => [...new Set(universo.map((p) => p.gestor_id).filter(Boolean))].map((g) => ({ id: g as string, nome: mapa[g as string]?.nome ?? '—' })).sort((a, b) => a.nome.localeCompare(b.nome)), [universo, mapa])

  // Resumo por diretoria (visual)
  const diretorias = useMemo(() => {
    const g: Record<string, { d: Diretoria; pessoas: typeof linhas; objs: Obj[]; acoes: typeof acoes }> = {}
    linhas.forEach((l) => { (g[l.dir.id] ||= { d: l.dir, pessoas: [], objs: [], acoes: [] }).pessoas.push(l) })
    doAno.forEach((o) => { const d = diretoriaDe(o.pessoa_id); (g[d.id] ||= { d, pessoas: [], objs: [], acoes: [] }).objs.push(o) })
    acoes.forEach((a) => { const d = diretoriaDe(a.p.id); g[d.id]?.acoes.push(a) })
    return Object.values(g).filter((x) => x.d.id !== 'sem').sort((a, b) => b.pessoas.length - a.pessoas.length)
  }, [linhas, doAno, acoes, diretoriaDe])

  const filtroBase = (p: Pessoa) => (!dirF || diretoriaDe(p.id).id === dirF) && (!gestor || p.gestor_id === gestor)
  const lista = linhas.filter((l) => filtroBase(l.p)
    && (!busca || norm(`${l.p.nome} ${l.p.cargo ?? ''}`).includes(norm(busca)))
    && (!situacaoF || (situacaoF === 'com' ? l.total > 0 : situacaoF === 'sem' ? l.total === 0 : situacaoF === 'rec' ? l.recomendado : situacaoF === 'atr' ? l.atrasados + l.tarefasAtraso > 0 : l.total > 0 && l.concluidos === l.total)))
    .sort((a, b) => b.total - a.total || a.p.nome.localeCompare(b.p.nome))
  const acoesBase = acoes.filter((a) => filtroBase(a.p) && (!busca || norm(`${a.p.nome} ${a.t.nome} ${a.o.nome}`).includes(norm(busca))))
  const acoesLista = acoesBase.filter((a) => !acaoF || a.s === acaoF)
    .sort((a, b) => ORDEM_SITUACAO.indexOf(b.s) - ORDEM_SITUACAO.indexOf(a.s) || (a.t.fim ?? '').localeCompare(b.t.fim ?? '') || a.p.nome.localeCompare(b.p.nome))
  const pagPessoas = usePagina(lista, [busca, gestor, situacaoF, ano, dirF])
  const pagAcoes = usePagina(acoesLista, [busca, gestor, acaoF, ano, dirF])

  // KPIs do recorte (diretoria e gestor)
  const recorte = linhas.filter((l) => filtroBase(l.p))
  const ativosRecorte = recorte.filter((l) => l.p.ativo)
  const comPdi = ativosRecorte.filter((l) => l.total > 0).length
  const objRecorte = doAno.filter((o) => mapa[o.pessoa_id] && filtroBase(mapa[o.pessoa_id]))
  const acoesRecorte = acoes.filter((a) => filtroBase(a.p))
  const cAcoes = contarSituacoes(acoesRecorte, (a) => a.s)
  const recomendados = recorte.filter((l) => l.recomendado).length
  const dirSel = diretorias.find((d) => d.d.id === dirF)?.d

  function exportar() {
    if (aba === 'acoes') return baixarCsv(`pdi_acoes_${ano}.csv`, [
      ['Colaborador', 'Diretoria', 'Gestor', 'Objetivo', 'Tipo', 'Ação', 'Descrição', 'Início', 'Final', 'Status'],
      ...acoesLista.map((a) => [a.p.nome, a.p && diretoriaDe(a.p.id).titulo, mapa[a.p.gestor_id ?? '']?.nome, a.o.nome, a.o.tipo === 'carreira' ? 'Carreira' : 'Desenvolvimento', a.t.nome, a.t.descricao, a.t.inicio && data(a.t.inicio), a.t.fim && data(a.t.fim), SITUACAO[a.s].rotulo]),
    ])
    if (aba === 'diretoria') return baixarCsv(`pdi_diretorias_${ano}.csv`, [
      ['Diretoria', 'Diretor', 'Colaboradores ativos', 'Com PDI', '% com PDI', 'Objetivos', ...ORDEM_SITUACAO.map((k) => `Objetivos ${SITUACAO[k].rotulo}`), 'Ações', ...ORDEM_SITUACAO.map((k) => `Ações ${SITUACAO[k].rotulo}`)],
      ...diretorias.map((g) => {
        const at = g.pessoas.filter((l) => l.p.ativo); const cp = at.filter((l) => l.total > 0).length
        const co = contarSituacoes(g.objs, (o) => situacao(o.status, o.fim)); const ca = contarSituacoes(g.acoes, (a) => a.s)
        return [g.d.titulo, g.d.diretor, at.length, cp, at.length ? Math.round((cp / at.length) * 100) : 0, g.objs.length, ...ORDEM_SITUACAO.map((k) => co[k]), g.acoes.length, ...ORDEM_SITUACAO.map((k) => ca[k])]
      }),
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
          <span className="muted">Acompanhamento do PDI por diretoria, por pessoa e por ação. Quem cria e atualiza é o colaborador com o gestor.</span></div>
        <div className="linha">
          <select value={ano} onChange={(e) => mudar('ano', e.target.value)} aria-label="Ano">{anos.map((a) => <option key={a} value={a}>PDI {a}</option>)}</select>
          <button onClick={() => setImportar(!importar)}>Importar PDI (Mindsight)</button>
          <button onClick={exportar}>Exportar planilha</button>
        </div>
      </div>

      {importar && <ImportarPdi onFechar={() => setImportar(false)} onImportou={() => setVersao((v) => v + 1)} />}

      {carregando ? <div className="card"><p className="muted">Carregando…</p></div> : <>
        <div className="linha entre">
          <div className="seg" role="tablist" aria-label="Visão">
            {[['diretoria', 'Por diretoria'], ['pessoas', 'Colaboradores'], ['acoes', 'Ações']].map(([k, r]) => (
              <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => mudar('aba', k === 'diretoria' ? '' : k)}>{r}</button>
            ))}
          </div>
          {dirF && <span className="linha"><span className="pill info">Diretoria: {dirSel?.titulo ?? '—'}</span><button className="pequeno" onClick={() => mudar('diretoria', '')}>Ver todas</button></span>}
        </div>

        <div className="grade" style={{ ['--min' as string]: '170px' }}>
          <button type="button" className="card kpi-botao" onClick={() => mudarVarios({ aba: 'pessoas', situacao: situacaoF === 'com' ? '' : 'com' })}>
            <span className="muted">Com PDI em {ano}</span><span className="kpi">{comPdi}</span><span className="muted">{ativosRecorte.length ? Math.round((comPdi / ativosRecorte.length) * 100) : 0}% de {ativosRecorte.length} ativos</span></button>
          <div className="card"><span className="muted">Objetivos</span><span className="kpi">{objRecorte.length}</span><span className="muted">{objRecorte.filter((o) => o.status === 'concluido').length} concluídos</span></div>
          <button type="button" className="card kpi-botao" onClick={() => mudarVarios({ aba: 'acoes', acao: '' })}>
            <span className="muted">Ações concluídas</span><span className="kpi">{cAcoes.concluido} de {acoesRecorte.length}</span><span className="muted">{acoesRecorte.length ? Math.round((cAcoes.concluido / acoesRecorte.length) * 100) : 0}% das ações</span></button>
          <button type="button" className="card kpi-botao" onClick={() => mudarVarios({ aba: 'acoes', acao: 'em_atraso' })}>
            <span className="muted">Ações em atraso</span><span className="kpi" style={{ color: cAcoes.em_atraso ? 'var(--erro)' : undefined }}>{cAcoes.em_atraso}</span><span className="muted">prazo vencido sem concluir</span></button>
          <button type="button" className="card kpi-botao" onClick={() => mudarVarios({ aba: 'pessoas', situacao: situacaoF === 'rec' ? '' : 'rec' })}>
            <span className="muted">PDI recomendado</span><span className="kpi">{recomendados}</span><span className="muted">tiveram feedback e ainda não montaram</span></button>
        </div>

        {aba === 'diretoria' && (
          <section className="card">
            <div className="linha entre"><div><h2>Visão por diretoria</h2><span className="muted">Cada pessoa entra na diretoria do líder acima dela no organograma (o líder entra na própria). Clique em uma diretoria para filtrar colaboradores e ações.</span></div><LegendaSituacoes /></div>
            <div className="diretorias-pdi">
              {diretorias.map((g) => {
                const at = g.pessoas.filter((l) => l.p.ativo)
                const cp = at.filter((l) => l.total > 0).length
                const co = contarSituacoes(g.objs, (o) => situacao(o.status, o.fim))
                const ca = contarSituacoes(g.acoes, (a) => a.s)
                const horas = g.objs.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0)
                return (
                  <button key={g.d.id} type="button" className="card diretoria-pdi" aria-pressed={dirF === g.d.id} onClick={() => mudar('diretoria', dirF === g.d.id ? '' : g.d.id)}>
                    <div><strong style={{ fontSize: 16 }}>{g.d.titulo}</strong><div className="muted">{g.d.diretor}</div></div>
                    <div className="linha-dado"><span className="muted">Com PDI</span><Progresso feitos={cp} total={at.length} /><strong /></div>
                    <div className="linha-dado"><span className="muted">Objetivos</span><BarraSituacoes c={co} alta /><strong>{g.objs.length}</strong></div>
                    <div className="linha-dado"><span className="muted">Ações</span><BarraSituacoes c={ca} alta /><strong>{g.acoes.length}</strong></div>
                    <div className="linha" style={{ gap: 6 }}>
                      {ca.em_atraso > 0 && <span className="pill erro">{ca.em_atraso} ação(ões) em atraso</span>}
                      {co.em_atraso > 0 && <span className="pill erro">{co.em_atraso} objetivo(s) em atraso</span>}
                      {horas > 0 && <span className="pill neutro">{horas}h planejadas</span>}
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {aba !== 'diretoria' && (
          <section className="card" style={{ padding: 8 }}>
            <div className="linha" style={{ padding: '12px 12px 4px', gap: 8 }}>
              <input type="search" placeholder={aba === 'acoes' ? 'Buscar por colaborador, objetivo ou ação' : 'Buscar colaborador por nome ou cargo'} value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '2 1 240px' }} aria-label="Buscar" />
              <select value={dirF} onChange={(e) => mudar('diretoria', e.target.value)} aria-label="Diretoria" style={{ flex: '1 1 160px' }}>
                <option value="">Todas as diretorias</option>{diretorias.map((g) => <option key={g.d.id} value={g.d.id}>{g.d.titulo}</option>)}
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
                <thead><tr><th>Colaborador</th><th>Diretoria</th><th>Gestor</th><th className="c">Objetivos</th><th style={{ minWidth: 140 }}>Objetivos concluídos</th><th style={{ minWidth: 140 }}>Ações concluídas</th><th>Situação</th><th /></tr></thead>
                <tbody>{pagPessoas.fatia.map((l) => (
                  <tr key={l.p.id}>
                    <td><strong>{l.p.nome}</strong>{!l.p.ativo && <span className="pill neutro" style={{ marginLeft: 6 }}>Desligado</span>}<div className="muted">{l.p.cargo}</div></td>
                    <td>{l.dir.titulo}</td>
                    <td>{mapa[l.p.gestor_id ?? '']?.nome ?? '—'}</td>
                    <td className="c">{l.total}</td>
                    <td>{l.total ? <Progresso feitos={l.concluidos} total={l.total} /> : <span className="muted">—</span>}</td>
                    <td>{l.tarefas ? <Progresso feitos={l.tarefasFeitas} total={l.tarefas} /> : <span className="muted">—</span>}</td>
                    <td>
                      {l.total === 0
                        ? (l.recomendado ? <span className="pill pend" title={`Teve feedback em ${l.fbAno}`}>Recomendado</span> : <span className="pill neutro">Sem PDI</span>)
                        : l.atrasados + l.tarefasAtraso > 0 ? <span className="pill erro" title={`${l.atrasados} objetivo(s) e ${l.tarefasAtraso} ação(ões) em atraso`}>Em atraso</span>
                        : l.concluidos === l.total ? <span className="pill ok">Concluído</span> : <span className="pill info">Em andamento</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}><button className="pequeno" style={{ whiteSpace: 'nowrap' }} disabled={!objs.some((o) => o.pessoa_id === l.p.id)} title={objs.some((o) => o.pessoa_id === l.p.id) ? undefined : 'Ainda sem objetivos cadastrados'} onClick={() => setVer(l.p)}>Ver PDI</button></td>
                  </tr>
                ))}
                {lista.length === 0 && <tr><td colSpan={8} className="muted">Ninguém encontrado com esses filtros.</td></tr>}
                </tbody>
              </table></div>
            ) : (
              <div className="tabela-box"><table className="tabela-tarefas">
                <thead><tr><th>Colaborador</th><th>Objetivo</th><th>Ação</th><th>Início</th><th>Final</th><th>Status</th></tr></thead>
                <tbody>{pagAcoes.fatia.map((a) => (
                  <tr key={a.t.id}>
                    <td><button type="button" className="link" onClick={() => setVer(a.p)}>{a.p.nome}</button><div className="muted">{diretoriaDe(a.p.id).titulo}</div></td>
                    <td>{a.o.nome}</td>
                    <td><strong>{a.t.nome}</strong>{a.t.descricao && <div className="muted" style={{ maxWidth: 420 }}>{a.t.descricao.length > 180 ? a.t.descricao.slice(0, 180) + '…' : a.t.descricao}</div>}</td>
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
        )}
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
                <span className="muted">{feitas} / {o.tarefas.length} tarefas concluídas</span>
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
