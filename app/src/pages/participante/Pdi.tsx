import ComoFunciona, { type Explicacao } from '../../components/ComoFunciona'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import AbasMeuEspaco from '../../components/AbasMeuEspaco'
import { useSearchParams } from 'react-router-dom'
import { supabase, PESSOA_COLS, type Pessoa } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { data } from '../../lib/format'
import { LIMITE_TEXTO, mensagemErro } from '../../lib/validacao'
import { visaoGuardada } from '../../lib/visao'
import { PillSituacao, Progresso, TabelaTarefas, acoesDoObjetivo, situacao, type StatusPdi, type TarefaPdi } from '../../components/PdiComum'

interface Objetivo {
  id: string; pessoa_id: string; ano: number; tipo: 'carreira' | 'desenvolvimento'; nome: string; descricao: string | null
  inicio: string; fim: string; carga_horaria: number | null; status: StatusPdi; competencia_id: number | null
  competencia: { nome: string } | null; criador: { nome: string } | null
  tarefas: TarefaPdi[]; comentarios: { id: string; texto: string; criado_em: string; autor: { nome: string } }[]
}
interface ResumoObj { pessoa_id: string; ano: number; tipo: 'carreira' | 'desenvolvimento'; nome: string; status: StatusPdi; fim: string }
const ANO = new Date().getFullYear()
const SEL_OBJ = '*, competencia:competencias(nome), criador:pessoas!pdi_objetivos_criado_por_fkey(nome), tarefas:pdi_tarefas(id, ordem, nome, descricao, inicio, fim, status, concluida), comentarios:pdi_comentarios(id, texto, criado_em, autor:pessoas(nome))'

const COMO_PDI: Explicacao = {
  resumo: 'O PDI (Plano de Desenvolvimento Individual) reúne o que você vai fazer para se desenvolver: cursos, leituras, projetos, congressos e imersões. Ele pode nascer em qualquer etapa do processo, sempre que surgir uma lacuna ou uma oportunidade de desenvolvimento.',
  passos: [
    { titulo: 'Crie um objetivo', quem: 'Você', texto: 'Clique em "+ Novo objetivo" e dê um nome claro, por exemplo "Melhorar a comunicação com clientes". Escolha o tipo: Desenvolvimento (evoluir no cargo atual) ou Carreira (preparar-se para um próximo passo).' },
    { titulo: 'Defina prazo e esforço', quem: 'Você', texto: 'Informe as datas de início e final, a carga horária prevista e a competência da EMAIS que esse objetivo desenvolve. O ano do PDI é o ano da data de início.' },
    { titulo: 'Divida em tarefas', quem: 'Você', texto: 'Dentro do objetivo, inclua as tarefas (ações) com descrição, data de início e data final. Cada tarefa tem o seu status: Não iniciado, Em andamento ou Concluído.' },
    { titulo: 'Acompanhe os prazos', quem: 'Portal', texto: 'Quando a data final passa e a tarefa ou o objetivo ainda não foi concluído, o portal mostra "Em atraso" sozinho. Não é preciso marcar.' },
    { titulo: 'Acompanhe com seu gestor', quem: 'Você e seu gestor', texto: 'Seu gestor acompanha o PDI da equipe, pode atualizar o status e deixar comentários. Aproveite os One a One para conversar sobre o andamento.' },
  ],
}

export default function Pdi() {
  const { eu, temEquipe: temTime } = useAuth()
  // Na visão do colaborador o PDI é só o da pessoa; a equipe aparece na visão do gestor.
  const daEquipe = temTime && visaoGuardada() === 'gestor'
  const [params] = useSearchParams()
  const pessoaParam = params.get('pessoa')
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [resumo, setResumo] = useState<ResumoObj[]>([])
  const [anoEquipe, setAnoEquipe] = useState(ANO)
  const [alvo, setAlvo] = useState<string>('')
  const [todos, setTodos] = useState<Objetivo[]>([])
  const [comps, setComps] = useState<{ id: number; nome: string }[]>([])
  const [anoSel, setAnoSel] = useState<number | null>(params.get('ano') ? Number(params.get('ano')) : null)
  const [novo, setNovo] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!eu) return
    setAlvo(pessoaParam ?? eu.id)
    supabase.from('competencias').select('id, nome').order('ordem').then(({ data }) => setComps(data ?? []))
    if (daEquipe) supabase.from('pessoas').select(PESSOA_COLS).eq('gestor_id', eu.id).eq('ativo', true).order('nome').then(async ({ data }) => {
      const time = (data as Pessoa[]) ?? []
      setPessoas(time)
      if (!time.length) return
      if (!pessoaParam) setAlvo(time[0].id)
      const { data: o } = await supabase.from('pdi_objetivos').select('pessoa_id, ano, tipo, nome, status, fim').in('pessoa_id', time.map((p) => p.id)).order('inicio')
      setResumo((o as ResumoObj[]) ?? [])
    })
  }, [eu?.id, daEquipe, pessoaParam])

  async function carregar() {
    if (!alvo) return
    const { data } = await supabase.from('pdi_objetivos').select(SEL_OBJ).eq('pessoa_id', alvo).order('inicio')
    setTodos((data as unknown as Objetivo[]) ?? [])
    if (daEquipe) {
      const { data: o } = await supabase.from('pdi_objetivos').select('pessoa_id, ano, tipo, nome, status, fim').in('pessoa_id', pessoas.map((p) => p.id)).order('inicio')
      if (o) setResumo(o as ResumoObj[])
    }
  }
  useEffect(() => { carregar() }, [alvo])

  const anosPdi = [...new Set(todos.map((o) => o.ano))].sort((a, b) => b - a)
  const objs = anoSel ? todos.filter((o) => o.ano === anoSel) : todos
  const anosEquipe = useMemo(() => [...new Set([ANO, ...resumo.map((r) => r.ano)])].sort((a, b) => b - a), [resumo])
  const linhasEquipe = useMemo(() => pessoas.map((p) => {
    const os = resumo.filter((r) => r.pessoa_id === p.id && r.ano === anoEquipe)
    return {
      p, carreira: os.filter((o) => o.tipo === 'carreira'), desenv: os.filter((o) => o.tipo === 'desenvolvimento'),
      total: os.length, concluidos: os.filter((o) => o.status === 'concluido').length,
      atrasados: os.filter((o) => situacao(o.status, o.fim) === 'em_atraso').length,
    }
  }), [pessoas, resumo, anoEquipe])
  const pagTime = usePagina(linhasEquipe, [anoEquipe, pessoas.length])

  async function criar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!eu) return
    const f = new FormData(e.currentTarget)
    const inicio = String(f.get('inicio'))
    const { error } = await supabase.from('pdi_objetivos').insert({
      pessoa_id: alvo, ano: Number(inicio.slice(0, 4)) || ANO, criado_por: eu.id,
      tipo: f.get('tipo'), nome: f.get('nome'), descricao: f.get('descricao') || null,
      inicio, fim: f.get('fim'), carga_horaria: f.get('carga') ? Number(f.get('carga')) : null,
      competencia_id: f.get('competencia') ? Number(f.get('competencia')) : null,
    })
    if (error) return setErro(mensagemErro(error))
    setNovo(false); setErro(''); carregar()
  }

  const horas = objs.reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0)
  const horasFeitas = objs.filter((o) => o.status === 'concluido').reduce((s, o) => s + Number(o.carga_horaria ?? 0), 0)
  const tarefas = objs.flatMap(acoesDoObjetivo)
  const atrasados = objs.filter((o) => situacao(o.status, o.fim) === 'em_atraso').length
  const nomeAlvo = alvo && alvo !== eu?.id ? pessoas.find((p) => p.id === alvo)?.nome ?? '' : ''

  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">{daEquipe ? 'Visão do gestor' : 'Visão do colaborador'}</div><h1>{nomeAlvo ? `PDI de ${nomeAlvo}` : 'PDI · Objetivos'}</h1></div>
        <div className="linha">
          {daEquipe && (
            <select value={alvo} onChange={(e) => setAlvo(e.target.value)} aria-label="De quem é o PDI">
              <option value={eu?.id}>Meu PDI</option>
              {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.acesso_assistido ? ' (você registra)' : ''}</option>)}
            </select>
          )}
          <button className="primario" onClick={() => setNovo(!novo)}>+ Novo objetivo</button>
        </div>
      </div>
      {!daEquipe && <AbasMeuEspaco />}
      <ComoFunciona titulo="PDI" explicacao={COMO_PDI} aberto={todos.length === 0 && alvo === eu?.id} />

      {daEquipe && pessoas.length > 0 && (
        <section className="card" style={{ padding: 8 }}>
          <div className="linha entre" style={{ padding: '12px 12px 4px' }}>
            <div><h2>Objetivos da equipe</h2><span className="muted">{pessoas.length} liderado{pessoas.length > 1 ? 's' : ''} diretos. Clique no nome para ver e atualizar o PDI.</span></div>
            <select value={anoEquipe} onChange={(e) => setAnoEquipe(Number(e.target.value))} aria-label="Ano do PDI da equipe">
              {anosEquipe.map((a) => <option key={a} value={a}>PDI {a}</option>)}
            </select>
          </div>
          <div className="tabela-box"><table>
            <thead><tr><th>Participante</th><th>Objetivos de carreira</th><th>Objetivos de desenvolvimento</th><th className="c">Incluídos</th><th className="c">Em atraso</th><th style={{ minWidth: 150 }}>Concluídos</th></tr></thead>
            <tbody>
              <tr className={alvo === eu?.id ? 'linha-sel' : undefined}>
                <td colSpan={6}><button type="button" className="link" onClick={() => setAlvo(eu!.id)}>Ver o meu PDI</button></td>
              </tr>
              {pagTime.fatia.map((l) => (
                <tr key={l.p.id} className={alvo === l.p.id ? 'linha-sel' : undefined}>
                  <td><button type="button" className="link" onClick={() => { setAlvo(l.p.id); setAnoSel(anoEquipe) }}><strong>{l.p.nome}</strong></button><div className="muted">{l.p.cargo}</div></td>
                  <td>{l.carreira.length ? <ul className="lista-curta">{l.carreira.map((o, i) => <li key={i}>{o.nome}</li>)}</ul> : <span className="muted">—</span>}</td>
                  <td>{l.desenv.length ? <ul className="lista-curta">{l.desenv.map((o, i) => <li key={i}>{o.nome}</li>)}</ul> : <span className="muted">—</span>}</td>
                  <td className="c">{l.total}</td>
                  <td className="c">{l.atrasados ? <span className="pill erro">{l.atrasados}</span> : <span className="muted">0</span>}</td>
                  <td><Progresso feitos={l.concluidos} total={l.total} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div style={{ padding: '8px 12px 12px' }}><Paginacao total={linhasEquipe.length} pagina={pagTime.pagina} onPagina={pagTime.setPagina} nome="pessoas" /></div>
        </section>
      )}

      {anosPdi.length > 0 && (
        <div className="seg" role="tablist" aria-label="Ano do PDI">
          <button type="button" role="tab" aria-selected={!anoSel} onClick={() => setAnoSel(null)}>Todos</button>
          {anosPdi.map((a) => <button key={a} type="button" role="tab" aria-selected={anoSel === a} onClick={() => setAnoSel(a)}>PDI {a}</button>)}
        </div>
      )}

      <div className="grade" style={{ ['--min' as string]: '180px' }}>
        <div className="card"><span className="muted">Objetivos</span><span className="kpi">{objs.length}</span><span className="muted">{objs.filter((o) => o.status === 'concluido').length} concluídos</span></div>
        <div className="card"><span className="muted">Em atraso</span><span className="kpi" style={{ color: atrasados ? 'var(--erro)' : undefined }}>{atrasados}</span><span className="muted">prazo vencido sem concluir</span></div>
        <div className="card"><span className="muted">Tarefas concluídas</span><span className="kpi">{tarefas.filter((t) => t.status === 'concluido').length} de {tarefas.length}</span></div>
        <div className="card"><span className="muted">Carga horária planejada</span><span className="kpi">{horas}h</span><span className="muted">{horasFeitas}h concluídas</span></div>
      </div>

      {novo && (
        <form className="card" onSubmit={criar}>
          <h2>Novo objetivo{nomeAlvo ? ` para ${nomeAlvo}` : ''}</h2>
          <CamposObjetivo comps={comps} />
          {erro && <div className="aviso erro">{erro}</div>}
          <div className="linha"><button className="primario">Salvar</button><button type="button" onClick={() => setNovo(false)}>Cancelar</button></div>
        </form>
      )}

      {objs.length === 0 && !novo && <div className="card"><p>Nenhum objetivo ainda. Cursos, congressos e imersões entram aqui, com a carga horária.</p></div>}

      {objs.map((o) => <CartaoObjetivo key={o.id} o={o} comps={comps} euId={eu?.id ?? ''} onMudou={carregar} />)}
    </>
  )
}

function CamposObjetivo({ comps, o }: { comps: { id: number; nome: string }[]; o?: Objetivo }) {
  return (
    <>
      <div className="grade" style={{ ['--min' as string]: '200px' }}>
        <label className="campo">Nome<input name="nome" maxLength={LIMITE_TEXTO} required defaultValue={o?.nome} /></label>
        <label className="campo">Tipo<select name="tipo" defaultValue={o?.tipo ?? 'desenvolvimento'}><option value="desenvolvimento">Desenvolvimento</option><option value="carreira">Carreira</option></select></label>
        <label className="campo">Data de início<input type="date" name="inicio" required defaultValue={o?.inicio} /></label>
        <label className="campo">Data final<input type="date" name="fim" required defaultValue={o?.fim} onChange={validarFim} /></label>
        <label className="campo">Carga horária (h)<input type="number" min="0" step="0.5" name="carga" defaultValue={o?.carga_horaria ?? undefined} /></label>
        <label className="campo">Competência ligada<select name="competencia" defaultValue={o?.competencia_id ?? ''}><option value="">—</option>{comps.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
      </div>
      <label className="campo">Descrição<textarea maxLength={LIMITE_TEXTO} name="descricao" rows={3} defaultValue={o?.descricao ?? ''} /></label>
    </>
  )
}

function validarFim(e: React.ChangeEvent<HTMLInputElement>) {
  const ini = (e.currentTarget.form?.elements.namedItem('inicio') as HTMLInputElement | null)?.value
  e.currentTarget.setCustomValidity(ini && e.currentTarget.value && e.currentTarget.value < ini ? 'A data final não pode ser antes do início.' : '')
}

function CartaoObjetivo({ o, comps, euId, onMudou }: { o: Objetivo; comps: { id: number; nome: string }[]; euId: string; onMudou: () => void }) {
  const [aberto, setAberto] = useState(false)
  const [editando, setEditando] = useState(false)
  const [tarefaEd, setTarefaEd] = useState<TarefaPdi | 'nova' | null>(null)
  const [excluir, setExcluir] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const s = situacao(o.status, o.fim)
  const feitas = o.tarefas.filter((t) => t.status === 'concluido').length

  async function status(st: StatusPdi) { await supabase.from('pdi_objetivos').update({ status: st }).eq('id', o.id); onMudou() }
  async function salvarObjetivo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const inicio = String(f.get('inicio'))
    const { error } = await supabase.from('pdi_objetivos').update({
      ano: Number(inicio.slice(0, 4)) || o.ano, tipo: f.get('tipo'), nome: f.get('nome'), descricao: f.get('descricao') || null,
      inicio, fim: f.get('fim'), carga_horaria: f.get('carga') ? Number(f.get('carga')) : null,
      competencia_id: f.get('competencia') ? Number(f.get('competencia')) : null,
    }).eq('id', o.id)
    if (error) return setErro(mensagemErro(error))
    setErro(''); setEditando(false); onMudou()
  }
  async function salvarTarefa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const dados = { nome: f.get('nome'), descricao: f.get('descricao') || null, inicio: f.get('inicio') || null, fim: f.get('fim') || null, status: f.get('status') }
    const { error } = tarefaEd === 'nova'
      ? await supabase.from('pdi_tarefas').insert({ ...dados, objetivo_id: o.id, ordem: Math.max(0, ...o.tarefas.map((t) => t.ordem)) + 1 })
      : await supabase.from('pdi_tarefas').update(dados).eq('id', (tarefaEd as TarefaPdi).id)
    if (error) return setErro(mensagemErro(error))
    setErro(''); setTarefaEd(null); onMudou()
  }
  async function statusTarefa(t: TarefaPdi, st: StatusPdi) { await supabase.from('pdi_tarefas').update({ status: st }).eq('id', t.id); onMudou() }
  async function apagarTarefa(id: string) { await supabase.from('pdi_tarefas').delete().eq('id', id); setExcluir(null); onMudou() }
  async function comentar(texto: string) {
    if (!texto.trim() || !euId) return
    await supabase.from('pdi_comentarios').insert({ objetivo_id: o.id, autor_id: euId, texto }); onMudou()
  }
  const te = tarefaEd && tarefaEd !== 'nova' ? tarefaEd : null

  return (
    <section className="card objetivo-pdi">
      <div className="objetivo-topo">
        <h2>{o.nome}</h2>
        <div className="linha">
          <span className={`pill ${o.tipo === 'carreira' ? 'roxo' : 'info'}`}>{o.tipo === 'carreira' ? 'Carreira' : 'Desenvolvimento'}</span>
          <button className="pequeno" onClick={() => setEditando(!editando)}>{editando ? 'Fechar edição' : 'Editar'}</button>
        </div>
      </div>
      {editando ? (
        <form onSubmit={salvarObjetivo} style={{ display: 'grid', gap: 12 }}>
          <CamposObjetivo comps={comps} o={o} />
          {erro && <div className="aviso erro">{erro}</div>}
          <div className="linha"><button className="primario">Salvar objetivo</button><button type="button" onClick={() => setEditando(false)}>Cancelar</button></div>
        </form>
      ) : (
        <div className="objetivo-corpo">
          <div>{o.descricao ? <p className="texto-longo" style={{ margin: 0 }}>{o.descricao}</p> : <span className="muted">Sem descrição.</span>}
            {o.competencia && <div className="muted" style={{ marginTop: 6 }}>Competência: {o.competencia.nome}</div>}</div>
          <div className="objetivo-datas"><span className="muted">Data de início</span><strong>{data(o.inicio)}</strong><span className="muted">Data final</span><strong>{data(o.fim)}</strong>{o.carga_horaria ? <span className="muted">{o.carga_horaria}h</span> : null}</div>
          <div className="objetivo-datas">{o.tarefas.length
            ? <><span className="kpi" style={{ fontSize: 22 }}>{feitas} / {o.tarefas.length}</span><span>tarefas concluídas</span></>
            : <><span className="kpi" style={{ fontSize: 22 }}>{o.status === 'concluido' ? '1 / 1' : '0 / 1'}</span><span title="Sem tarefas cadastradas, o próprio objetivo conta como a tarefa">sem tarefas: conta o objetivo</span></>}
            {o.criador && <span className="muted">Criado por: {o.criador.nome}</span>}</div>
          <div className="objetivo-datas" style={{ alignItems: 'flex-start' }}>
            <PillSituacao s={s} />
            <select value={o.status} onChange={(e) => status(e.target.value as StatusPdi)} aria-label="Status do objetivo">
              <option value="nao_iniciado">Não iniciado</option><option value="em_andamento">Em andamento</option><option value="concluido">Concluído</option>
            </select>
          </div>
        </div>
      )}
      <button type="button" className="pequeno abrir-tarefas" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        {aberto ? '▴ Esconder tarefas e comentários' : `▾ Tarefas (${o.tarefas.length ? `${feitas}/${o.tarefas.length}` : 'nenhuma'}) e comentários (${o.comentarios.length})`}
      </button>
      {aberto && <>
        <TabelaTarefas tarefas={o.tarefas} onStatus={statusTarefa} acoes={(t) => excluir === t.id
          ? <span className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}><button className="pequeno perigo" onClick={() => apagarTarefa(t.id)}>Confirmar exclusão</button><button className="pequeno" onClick={() => setExcluir(null)}>Não</button></span>
          : <span className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}><button className="pequeno" onClick={() => setTarefaEd(t)}>Editar</button><button className="pequeno" onClick={() => setExcluir(t.id)}>Excluir</button></span>} />
        {tarefaEd ? (
          <form key={te?.id ?? 'nova'} className="caixa-tarefa" onSubmit={salvarTarefa}>
            <strong>{te ? 'Editar tarefa' : 'Nova tarefa'}</strong>
            <div className="grade" style={{ ['--min' as string]: '180px' }}>
              <label className="campo">Tarefa<input name="nome" maxLength={LIMITE_TEXTO} required defaultValue={te?.nome} /></label>
              <label className="campo">Data de início<input type="date" name="inicio" defaultValue={te ? te.inicio ?? '' : o.inicio} /></label>
              <label className="campo">Data final<input type="date" name="fim" defaultValue={te ? te.fim ?? '' : o.fim} onChange={validarFim} /></label>
              <label className="campo">Status<select name="status" defaultValue={te?.status ?? 'nao_iniciado'}><option value="nao_iniciado">Não iniciado</option><option value="em_andamento">Em andamento</option><option value="concluido">Concluído</option></select></label>
            </div>
            <label className="campo">Descrição<textarea name="descricao" rows={2} maxLength={LIMITE_TEXTO} defaultValue={te?.descricao ?? ''} /></label>
            {erro && <div className="aviso erro">{erro}</div>}
            <div className="linha"><button className="primario pequeno">Salvar tarefa</button><button type="button" className="pequeno" onClick={() => { setTarefaEd(null); setErro('') }}>Cancelar</button></div>
          </form>
        ) : <button type="button" className="pequeno" style={{ alignSelf: 'flex-start' }} onClick={() => setTarefaEd('nova')}>+ Nova tarefa</button>}
        <div style={{ display: 'grid', gap: 6 }}>
          <strong>Comentários</strong>
          {o.comentarios.length === 0 && <span className="muted">Nenhum comentário ainda.</span>}
          {[...o.comentarios].sort((a, b) => a.criado_em.localeCompare(b.criado_em)).map((c) => <p key={c.id} className="muted" style={{ margin: 0 }}><strong>{c.autor?.nome}</strong> · {data(c.criado_em)}: {c.texto}</p>)}
          <EntradaRapida rotulo="Novo comentário" onEnviar={comentar} />
        </div>
      </>}
    </section>
  )
}

function EntradaRapida({ rotulo, onEnviar }: { rotulo: string; onEnviar: (v: string) => void }) {
  const [v, setV] = useState('')
  return (
    <form className="linha" onSubmit={(e) => { e.preventDefault(); onEnviar(v); setV('') }}>
      <input aria-label={rotulo} placeholder={rotulo} maxLength={LIMITE_TEXTO} value={v} onChange={(e) => setV(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
      <button className="pequeno">Enviar</button>
    </form>
  )
}
