import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase, PESSOA_COLS, type Pessoa } from '../../lib/supabase'
import { baixarCsv, data } from '../../lib/format'
import { LIMITE } from '../../components/VerMais'
import Paginacao from '../../components/Paginacao'
import { carregarJornada, type Jornada } from '../../components/JornadaAvd'

// PDI dos colaboradores (Visão Gente e Gestão): quem tem PDI no ano, andamento, horas e atrasos.
// Só consulta: quem cria e atualiza o PDI é o colaborador e o gestor.
interface Obj {
  id: string; pessoa_id: string; ano: number; tipo: 'carreira' | 'desenvolvimento'; nome: string; descricao: string | null
  inicio: string; fim: string; carga_horaria: number | null; status: 'nao_iniciado' | 'em_andamento' | 'concluido'
  tarefas: { concluida: boolean }[]
}
interface Detalhe extends Obj {
  competencia: { nome: string } | null
  tarefas_d: { id: string; nome: string; concluida: boolean; ordem: number }[]
  comentarios: { id: string; texto: string; criado_em: string; autor: { nome: string } | null }[]
}
const STATUS_PDI = { nao_iniciado: ['Não iniciado', 'neutro'], em_andamento: ['Em andamento', 'pend'], concluido: ['Concluído', 'ok'] } as const
const hoje = new Date().toISOString().slice(0, 10)
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function PdiColaboradores() {
  const [params, setParams] = useSearchParams()
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [objs, setObjs] = useState<Obj[]>([])
  const [jornada, setJornada] = useState<Record<string, Jornada>>({})
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [area, setArea] = useState('')
  const [gestor, setGestor] = useState('')
  const [pagina, setPagina] = useState(1)
  const [ver, setVer] = useState<Pessoa | null>(null)
  const ano = Number(params.get('ano') ?? new Date().getFullYear())
  const situacao = params.get('situacao') ?? ''
  const mudar = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n })

  useEffect(() => {
    ;(async () => {
      const [{ data: p }, { data: o }] = await Promise.all([
        supabase.from('pessoas').select(PESSOA_COLS).eq('ativo', true).order('nome').limit(5000),
        supabase.from('pdi_objetivos').select('id, pessoa_id, ano, tipo, nome, descricao, inicio, fim, carga_horaria, status, tarefas:pdi_tarefas(concluida)').limit(20000),
      ])
      const ps = (p as Pessoa[]) ?? []
      setPessoas(ps)
      setObjs((o as unknown as Obj[]) ?? [])
      setNomes(Object.fromEntries(ps.map((x) => [x.id, x.nome])))
      setJornada(await carregarJornada(ps.map((x) => x.id)))
      setCarregando(false)
    })()
  }, [])
  useEffect(() => { setPagina(1) }, [busca, area, gestor, situacao, ano])

  const anos = useMemo(() => [...new Set([new Date().getFullYear(), ...objs.map((o) => o.ano)])].sort((a, b) => b - a), [objs])
  const areas = useMemo(() => [...new Set(pessoas.map((p) => p.area ?? 'Sem área'))].sort(), [pessoas])
  const gestores = useMemo(() => [...new Set(pessoas.map((p) => p.gestor_id).filter(Boolean))].map((g) => ({ id: g as string, nome: nomes[g as string] ?? '—' })).sort((a, b) => a.nome.localeCompare(b.nome)), [pessoas, nomes])

  const linhas = useMemo(() => pessoas.map((p) => {
    const os = objs.filter((o) => o.pessoa_id === p.id && o.ano === ano)
    const concl = os.filter((o) => o.status === 'concluido')
    const atrasados = os.filter((o) => o.status !== 'concluido' && o.fim < hoje).length
    const j = jornada[p.id]
    const recomendado = !!j && j.pdi_ano === ano && os.length === 0
    return {
      p, total: os.length, concluidos: concl.length, atrasados, recomendado, fbAno: j?.ultimo_feedback_ano ?? null,
      horas: os.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0),
      horasFeitas: concl.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0),
      tarefas: os.flatMap((o) => o.tarefas).length, tarefasFeitas: os.flatMap((o) => o.tarefas).filter((t) => t.concluida).length,
    }
  }), [pessoas, objs, jornada, ano])

  const lista = linhas.filter((l) =>
    (!busca || norm(`${l.p.nome} ${l.p.cargo ?? ''} ${nomes[l.p.gestor_id ?? ''] ?? ''}`).includes(norm(busca)))
    && (!area || (l.p.area ?? 'Sem área') === area) && (!gestor || l.p.gestor_id === gestor)
    && (!situacao || (situacao === 'com' ? l.total > 0 : situacao === 'sem' ? l.total === 0 : situacao === 'rec' ? l.recomendado : situacao === 'atr' ? l.atrasados > 0 : l.total > 0 && l.concluidos === l.total)))
    .sort((a, b) => b.total - a.total || a.p.nome.localeCompare(b.p.nome))

  const comPdi = linhas.filter((l) => l.total > 0).length
  const totObj = linhas.reduce((s, l) => s + l.total, 0)
  const totConcl = linhas.reduce((s, l) => s + l.concluidos, 0)
  const totHoras = linhas.reduce((s, l) => s + l.horas, 0)
  const totHorasF = linhas.reduce((s, l) => s + l.horasFeitas, 0)
  const recomendados = linhas.filter((l) => l.recomendado).length
  const atrasos = linhas.filter((l) => l.atrasados > 0).length

  function exportar() {
    baixarCsv(`pdi_${ano}.csv`, [
      ['Colaborador', 'Cargo', 'Área', 'Gestor', 'Objetivos', 'Concluídos', 'Atrasados', 'Horas planejadas', 'Horas concluídas', 'Tarefas', 'Tarefas concluídas', 'PDI recomendado após feedback'],
      ...lista.map((l) => [l.p.nome, l.p.cargo, l.p.area, nomes[l.p.gestor_id ?? ''], l.total, l.concluidos, l.atrasados, l.horas, l.horasFeitas, l.tarefas, l.tarefasFeitas, l.recomendado ? `Sim (feedback ${l.fbAno})` : '']),
    ])
  }

  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">Visão Gente e Gestão</div><h1>PDI dos colaboradores</h1>
          <span className="muted">Consulta do PDI de cada pessoa. Quem cria e atualiza é o colaborador com o gestor.</span></div>
        <div className="linha">
          <select value={ano} onChange={(e) => mudar('ano', e.target.value)} aria-label="Ano">{anos.map((a) => <option key={a} value={a}>Ano: {a}</option>)}</select>
          <button onClick={exportar}>Exportar planilha</button>
        </div>
      </div>

      {carregando ? <div className="card"><p className="muted">Carregando…</p></div> : <>
        <div className="grade" style={{ ['--min' as string]: '170px' }}>
          <button type="button" className="card kpi-botao" onClick={() => mudar('situacao', situacao === 'com' ? '' : 'com')} aria-pressed={situacao === 'com'}>
            <span className="muted">Com PDI em {ano}</span><span className="kpi">{comPdi}</span><span className="muted">{pessoas.length ? Math.round((comPdi / pessoas.length) * 100) : 0}% de {pessoas.length} ativos</span></button>
          <div className="card"><span className="muted">Objetivos</span><span className="kpi">{totObj}</span><span className="muted">{totConcl} concluídos</span></div>
          <div className="card"><span className="muted">Carga horária</span><span className="kpi">{totHoras}h</span><span className="muted">{totHorasF}h concluídas</span></div>
          <button type="button" className="card kpi-botao" onClick={() => mudar('situacao', situacao === 'rec' ? '' : 'rec')} aria-pressed={situacao === 'rec'}>
            <span className="muted">PDI recomendado</span><span className="kpi">{recomendados}</span><span className="muted">tiveram feedback e ainda não montaram</span></button>
          <button type="button" className="card kpi-botao" onClick={() => mudar('situacao', situacao === 'atr' ? '' : 'atr')} aria-pressed={situacao === 'atr'}>
            <span className="muted">Com objetivo atrasado</span><span className="kpi">{atrasos}</span><span className="muted">prazo vencido sem concluir</span></button>
        </div>

        <section className="card" style={{ padding: 8 }}>
          <div className="linha" style={{ padding: '12px 12px 4px', gap: 8 }}>
            <input type="search" placeholder="Buscar por nome, cargo ou gestor" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '2 1 240px' }} aria-label="Buscar" />
            <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Área" style={{ flex: '1 1 160px' }}><option value="">Todas as áreas</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
            <select value={gestor} onChange={(e) => setGestor(e.target.value)} aria-label="Gestor" style={{ flex: '1 1 160px' }}><option value="">Todos os gestores</option>{gestores.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select>
            <select value={situacao} onChange={(e) => mudar('situacao', e.target.value)} aria-label="Situação" style={{ flex: '1 1 160px' }}>
              <option value="">Todas as situações</option><option value="com">Com PDI</option><option value="sem">Sem PDI</option>
              <option value="rec">PDI recomendado (após feedback)</option><option value="atr">Com objetivo atrasado</option><option value="ok">Tudo concluído</option>
            </select>
          </div>
          <div className="tabela-box"><table>
            <thead><tr><th>Colaborador</th><th>Gestor</th><th className="c">Objetivos</th><th className="c">Concluídos</th><th className="c">Horas</th><th>Situação</th><th /></tr></thead>
            <tbody>{lista.slice((pagina - 1) * LIMITE, pagina * LIMITE).map((l) => (
              <tr key={l.p.id}>
                <td><strong>{l.p.nome}</strong><div className="muted">{[l.p.cargo, l.p.area].filter(Boolean).join(' · ')}</div></td>
                <td>{nomes[l.p.gestor_id ?? ''] ?? '—'}</td>
                <td className="c">{l.total}</td>
                <td className="c">{l.concluidos}</td>
                <td className="c">{l.horas ? `${l.horasFeitas}/${l.horas}h` : '—'}</td>
                <td>
                  {l.total === 0
                    ? (l.recomendado ? <span className="pill pend" title={`Teve feedback em ${l.fbAno}`}>Recomendado</span> : <span className="pill neutro">Sem PDI</span>)
                    : l.atrasados > 0 ? <span className="pill erro">{l.atrasados} atrasado{l.atrasados > 1 ? 's' : ''}</span>
                    : l.concluidos === l.total ? <span className="pill ok">Concluído</span> : <span className="pill info">Em andamento</span>}
                </td>
                <td style={{ textAlign: 'right' }}><button className="pequeno" style={{ whiteSpace: 'nowrap' }} disabled={!objs.some((o) => o.pessoa_id === l.p.id)} title={objs.some((o) => o.pessoa_id === l.p.id) ? undefined : 'Ainda sem objetivos cadastrados'} onClick={() => setVer(l.p)}>Ver PDI</button></td>
              </tr>
            ))}
            {lista.length === 0 && <tr><td colSpan={7} className="muted">Ninguém encontrado com esses filtros.</td></tr>}
            </tbody>
          </table></div>
          <div style={{ padding: '8px 12px 12px' }}><Paginacao total={lista.length} pagina={pagina} onPagina={setPagina} nome="pessoas" /></div>
        </section>
      </>}

      {ver && <GavetaPdi pessoa={ver} gestor={nomes[ver.gestor_id ?? ''] ?? null} anoInicial={ano} onFechar={() => setVer(null)} />}
    </>
  )
}

function GavetaPdi({ pessoa, gestor, anoInicial, onFechar }: { pessoa: Pessoa; gestor: string | null; anoInicial: number; onFechar: () => void }) {
  const [objs, setObjs] = useState<Detalhe[] | null>(null)
  const [anoSel, setAnoSel] = useState<number>(anoInicial)
  useEffect(() => {
    supabase.from('pdi_objetivos')
      .select('*, competencia:competencias(nome), tarefas_d:pdi_tarefas(id, nome, concluida, ordem), comentarios:pdi_comentarios(id, texto, criado_em, autor:pessoas(nome))')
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
          <div><div className="migalha">PDI</div><h2>{pessoa.nome}</h2><span className="muted">{[pessoa.cargo, pessoa.area, gestor && `gestor: ${gestor}`].filter(Boolean).join(' · ')}</span></div>
          <button className="pequeno" onClick={onFechar}>Fechar</button>
        </div>
        {objs === null ? <p className="muted">Carregando…</p> : <>
          {anos.length > 1 && <div className="seg" role="tablist" aria-label="Ano">{anos.map((a) => <button key={a} type="button" role="tab" aria-selected={a === anoSel} onClick={() => setAnoSel(a)}>{a}</button>)}</div>}
          {doAno.length === 0 && <p className="muted">Nenhum objetivo em {anoSel}.</p>}
          {doAno.map((o) => {
            const feitas = o.tarefas_d.filter((t) => t.concluida).length
            const atrasado = o.status !== 'concluido' && o.fim < hoje
            return (
              <section key={o.id} className="card" style={{ padding: 16, gap: 8 }}>
                <div className="linha">
                  <span className={`pill ${o.tipo === 'carreira' ? 'roxo' : 'info'}`}>{o.tipo === 'carreira' ? 'Carreira' : 'Desenvolvimento'}</span>
                  <span className={`pill ${STATUS_PDI[o.status][1]}`}>{STATUS_PDI[o.status][0]}</span>
                  {atrasado && <span className="pill erro">Prazo vencido</span>}
                </div>
                <h3 style={{ margin: 0 }}>{o.nome}</h3>
                <span className="muted">{data(o.inicio)} a {data(o.fim)}{o.carga_horaria ? ` · ${o.carga_horaria}h` : ''}{o.competencia ? ` · Competência: ${o.competencia.nome}` : ''}</span>
                {o.descricao && <p style={{ margin: 0 }}>{o.descricao}</p>}
                {o.tarefas_d.length > 0 && <>
                  <span className="muted">{feitas} de {o.tarefas_d.length} tarefas</span>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {[...o.tarefas_d].sort((a, b) => a.ordem - b.ordem).map((t) => <li key={t.id} style={{ textDecoration: t.concluida ? 'line-through' : 'none', color: t.concluida ? 'var(--ok)' : undefined }}>{t.concluida ? '✓ ' : ''}{t.nome}</li>)}
                  </ul>
                </>}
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
