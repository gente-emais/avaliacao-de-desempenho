import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase, rpc } from '../../lib/supabase'
import { baixarCsv, data } from '../../lib/format'
import Paginacao, { usePagina } from '../../components/Paginacao'

// Programa de Desenvolvimento de Sucessão (Visão Gente e Gestão).
// Indicação: pré-work do gestor no Ciclo Avaliativo ("possível par?" = Sim e "Em quais cargos?" = o cargo do próprio gestor).
// Funil com validação do RH em ordem: indicação, AVD Consolidado, cargo crítico, teste Mindsight e Comitê de Gente.
// As checagens automáticas só sugerem: nenhuma etapa anda sem o RH validar.

interface Validacao { decisao: 'aprovado' | 'reprovado'; obs: string | null; por_nome: string | null; em: string }
interface Linha {
  id: string; ano: number; origem: 'avd' | 'manual' | 'importacao'; validacoes: Partial<Record<Etapa, Validacao>>
  pessoa_id: string; nome: string; cargo: string | null; area: string | null; ativo: boolean; data_admissao: string | null
  gestor_id: string | null; gestor_nome: string | null; gestor_cargo: string | null
  cargo_informado: string | null; cargo_alvo: string | null; cargo_confere: boolean | null
  gestor_informado: string | null; area_informada: string | null
  faixa: string | null; nota: number | null; cargo_pontos: number | null; cargo_critico: boolean | null
  match: number | null; fit: number | null; teste_origem: string | null
}
interface Config { match_entrada: number; match_promocao: number; fit_minimo: number; prontidao_a: number; criticidade_minima: number }
type Etapa = 'indicacao' | 'avd' | 'cargo' | 'teste' | 'comite'
const ANO_INICIO_HISTORICO = 2025

const ETAPAS: { id: Etapa; nome: string; curto: string }[] = [
  { id: 'indicacao', nome: 'Indicação do gestor', curto: 'Indicação' },
  { id: 'avd', nome: 'AVD Consolidado', curto: 'AVD' },
  { id: 'cargo', nome: 'Cargo crítico', curto: 'Cargo crítico' },
  { id: 'teste', nome: 'Teste Mindsight (Match e fit)', curto: 'Teste' },
  { id: 'comite', nome: 'Comitê de Gente', curto: 'Comitê' },
]
const num = (v: number | null | undefined, d = 1) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d }))
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()

// Checagem automática de cada etapa (true / false / null = sem dado)
function auto(l: Linha, e: Etapa, c: Config): boolean | null {
  if (e === 'indicacao') return l.cargo_confere
  if (e === 'avd') return l.faixa == null ? null : norm(l.faixa) === 'CONSOLIDADO'
  if (e === 'cargo') return l.cargo_critico
  if (e === 'teste') return l.match == null || l.fit == null ? null : Number(l.match) >= c.match_entrada && Number(l.fit) >= c.fit_minimo
  return null
}
function prontidao(l: Linha, c: Config) {
  if (l.match == null) return null
  if (Number(l.match) > c.prontidao_a) return 'A'
  if (Number(l.match) >= c.match_entrada) return 'B'
  return null
}
function situacao(l: Linha): { rotulo: string; cor: string; chave: string } {
  const rep = ETAPAS.find((e) => l.validacoes[e.id]?.decisao === 'reprovado')
  if (rep) return rep.id === 'comite'
    ? { rotulo: 'Não aprovado no Comitê', cor: 'erro', chave: 'nao' }
    : { rotulo: `Não elegível (${rep.curto})`, cor: 'erro', chave: 'nao' }
  if (l.validacoes.comite?.decisao === 'aprovado') return { rotulo: `Sucessor ${l.ano}`, cor: 'ok', chave: 'sucessor' }
  const pend = ETAPAS.find((e) => !l.validacoes[e.id])!
  if (pend.id === 'comite') return { rotulo: 'Elegível · aguardando Comitê', cor: 'info', chave: 'elegivel' }
  return { rotulo: `Aguardando RH: ${pend.curto}`, cor: 'pend', chave: 'aguardando' }
}

export default function Sucessao() {
  const [params, setParams] = useSearchParams()
  const aba = params.get('aba') ?? 'elegiveis'
  const [anos, setAnos] = useState<number[]>([])
  const [historicos, setHistoricos] = useState<Set<number>>(new Set())
  const ano = Number(params.get('ano') ?? anos[0] ?? new Date().getFullYear())
  const [lista, setLista] = useState<Linha[] | null>(null)
  const [cfg, setCfg] = useState<Config>({ match_entrada: 45, match_promocao: 55, fit_minimo: 65, prontidao_a: 65, criticidade_minima: 50 })
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [filtro, setFiltro] = useState('')
  const [busca, setBusca] = useState('')
  const [lendo, setLendo] = useState(false)
  const historico = historicos.has(ano)
  const mudar = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n })

  useEffect(() => {
    // Ciclos da AVD e, a partir de 2025, os ciclos que vieram da Mindsight (indicados importados por planilha)
    supabase.from('rodadas').select('ano, status').eq('tipo', 'avaliativo').then(({ data: d }) => {
      const rs = ((d as { ano: number; status: string }[]) ?? []).filter((x) => x.status !== 'historica' || x.ano >= ANO_INICIO_HISTORICO)
      const a = [...new Set([new Date().getFullYear(), ...rs.map((x) => x.ano)])].sort((x, y) => y - x)
      setHistoricos(new Set(rs.filter((x) => x.status === 'historica' && !rs.some((y) => y.ano === x.ano && y.status !== 'historica')).map((x) => x.ano)))
      setAnos(a)
    })
    supabase.from('sucessao_config').select('*').eq('id', 1).single().then(({ data: d }) => d && setCfg(d as Config))
  }, [])
  async function carregar() {
    setLista(null)
    try { setLista(await rpc<Linha[]>('sucessao_lista', { p_ano: ano })) } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }); setLista([]) }
  }
  useEffect(() => { if (anos.length) carregar() }, [ano, anos.length])

  async function lerAvd() {
    setLendo(true); setMsg(null)
    try {
      const r = await rpc<{ lidas: number; gravadas: number; removidas: number }>('sincronizar_sucessao', { p_ano: ano })
      setMsg({ t: `Pré-work dos gestores lido: ${r.lidas} indicação(ões) com "Sim" no Ciclo Avaliativo ${ano}${r.removidas ? `; ${r.removidas} saiu(saíram) porque o gestor mudou a resposta` : ''}. Só entram avaliações enviadas pelo gestor.`, c: 'ok' })
      carregar()
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) } finally { setLendo(false) }
  }

  // Regra de 1 indicado por time (exceto sucessão de Diretoria ou Presidência): avisa e marca o de maior nota
  const conflitos = useMemo(() => {
    const m: Record<string, Linha[]> = {}
    ;(lista ?? []).filter((l) => l.gestor_id && situacao(l).chave !== 'nao').forEach((l) => (m[l.gestor_id!] ||= []).push(l))
    const r: Record<string, { qtd: number; maior: boolean }> = {}
    Object.values(m).forEach((ls) => {
      if (ls.length < 2 || /DIRETOR|PRESID/.test(norm(ls[0].cargo_alvo ?? ls[0].gestor_cargo ?? ''))) return
      const max = Math.max(...ls.map((l) => Number(l.nota ?? -1)))
      ls.forEach((l) => { r[l.id] = { qtd: ls.length, maior: Number(l.nota ?? -1) === max && max >= 0 } })
    })
    return r
  }, [lista])

  const base = (lista ?? []).filter((l) => !busca || norm(`${l.nome} ${l.gestor_nome ?? ''} ${l.cargo_alvo ?? ''}`).includes(norm(busca)))
  const vis = base.filter((l) => !filtro || situacao(l).chave === filtro)
  const pag = usePagina(vis, [filtro, busca, ano])
  const cont = (k: string) => (lista ?? []).filter((l) => situacao(l).chave === k).length
  const sel = (lista ?? []).find((l) => l.id === aberto) ?? null

  function exportar() {
    baixarCsv(`sucessao_${ano}.csv`, [
      ['Colaborador', 'Cargo', 'Área', 'Gestor que indicou', 'Cargo do gestor (alvo)', 'Cargo informado pelo gestor', 'Cargo confere', 'Faixa AVD', 'Nota AVD', 'Pontos cargo crítico', 'Match', 'Fit cultural', 'Prontidão', 'Situação',
        ...ETAPAS.flatMap((e) => [`${e.curto}: decisão`, `${e.curto}: por`, `${e.curto}: observação`])],
      ...vis.map((l) => [l.nome, l.cargo, l.area, l.gestor_nome, l.cargo_alvo, l.cargo_informado, l.cargo_confere == null ? '' : l.cargo_confere ? 'Sim' : 'Não', l.faixa, l.nota, l.cargo_pontos, l.match, l.fit, prontidao(l, cfg), situacao(l).rotulo,
        ...ETAPAS.flatMap((e) => { const v = l.validacoes[e.id]; return [v ? (v.decisao === 'aprovado' ? 'Aprovado' : 'Reprovado') : '', v?.por_nome ?? '', v?.obs ?? ''] })]),
    ])
  }

  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">Visão Gente e Gestão</div><h1>Programa de Sucessão</h1>
          <span className="muted">{historico
            ? `Ciclo AVD ${ano} veio da Mindsight: os indicados entram pela planilha de indicados. Cada etapa só avança com a validação do RH.`
            : 'Indicados no pré-work do gestor do Ciclo Avaliativo. Cada etapa só avança com a validação do RH.'}</span></div>
        <div className="linha">
          <select value={ano} onChange={(e) => mudar('ano', e.target.value)} aria-label="Ciclo">{anos.map((a) => <option key={a} value={a}>Ciclo AVD {a}</option>)}</select>
          {aba === 'elegiveis' && <button onClick={exportar} disabled={!vis.length}>Exportar planilha</button>}
          {aba === 'elegiveis' && (historico
            ? <Link className="botao primario" to="/rh/configuracao?aba=importar&tipo=indicados">Importar indicados</Link>
            : <button className="primario" onClick={lerAvd} disabled={lendo}>{lendo ? 'Lendo…' : 'Ler indicações da AVD'}</button>)}
        </div>
      </div>

      <div className="seg" role="tablist" aria-label="Programa de Sucessão" style={{ alignSelf: 'flex-start' }}>
        {[['elegiveis', 'Elegíveis'], ['cargos', 'Cargos críticos'], ['regras', 'Regras']].map(([k, r]) => (
          <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => mudar('aba', k === 'elegiveis' ? '' : k)}>{r}</button>
        ))}
      </div>
      {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}

      {aba === 'elegiveis' && (
        lista == null ? <div className="card"><p className="muted">Carregando…</p></div> : <>
          <div className="kpis">
            {[['', 'Indicados', lista.length, 'no Ciclo AVD ' + ano], ['aguardando', 'Aguardando RH', cont('aguardando'), 'etapa a validar'],
              ['elegivel', 'Elegíveis', cont('elegivel'), 'aguardando Comitê de Gente'], ['sucessor', 'Sucessores', cont('sucessor'), 'aprovados no Comitê'],
              ['nao', 'Não elegíveis', cont('nao'), 'reprovados em alguma etapa']].map(([k, t, n, d]) => (
              <button key={String(k)} className="kpi-card" aria-pressed={filtro === k} onClick={() => setFiltro(filtro === k ? '' : String(k))}>
                <span className="kpi-t">{t}</span><span className="kpi-n">{n}</span><span className="muted">{d}</span>
              </button>
            ))}
          </div>

          <section className="card" style={{ padding: 8 }}>
            <div className="linha entre" style={{ padding: '12px 12px 4px' }}>
              <input type="search" placeholder="Buscar por colaborador, gestor ou cargo" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '1 1 280px', maxWidth: 420 }} aria-label="Buscar" />
              <IncluirManual ano={ano} onIncluiu={(t) => { setMsg({ t, c: 'ok' }); carregar() }} onErro={(t) => setMsg({ t, c: 'erro' })} />
            </div>
            {lista.length === 0 && (
              <div className="aviso neutro" style={{ margin: 12 }}>
                {historico
                  ? <>Nenhuma indicação no Ciclo AVD {ano}. Use <strong>Importar indicados</strong> com a planilha de indicados do programa (NOME, GESTOR, ÁREA), ou inclua uma indicação manualmente.</>
                  : <>Nenhuma indicação no Ciclo AVD {ano}. Clique em <strong>Ler indicações da AVD</strong> depois que os gestores enviarem o pré-work, ou inclua uma indicação manualmente.</>}
              </div>
            )}
            {lista.length > 0 && (
              <div className="tabela-box"><table className="tabela-sucessao">
                <thead><tr><th>Colaborador</th><th>Indicado por</th>{ETAPAS.map((e, i) => <th key={e.id} className="c">{i + 1}. {e.curto}</th>)}<th>Situação</th><th /></tr></thead>
                <tbody>{pag.fatia.map((l) => {
                  const s = situacao(l)
                  return (
                    <tr key={l.id}>
                      <td><strong>{l.nome}</strong>{!l.ativo && <span className="pill neutro" style={{ marginLeft: 6 }}>Desligado</span>}<div className="muted">{l.cargo ?? '—'}{l.area ? ` · ${l.area}` : ''}</div></td>
                      <td>{l.gestor_nome ?? '—'}<div className="muted">Cargo alvo: {l.cargo_alvo ?? '—'}</div>
                        {conflitos[l.id] && <span className="pill pend" title="Regra: o gestor indica só 1 por time, fica o de maior nota na AVD">{conflitos[l.id].qtd} indicados no time{conflitos[l.id].maior ? ' · maior nota' : ''}</span>}</td>
                      {ETAPAS.map((e) => <td key={e.id} className="c"><CelulaEtapa l={l} e={e.id} cfg={cfg} /></td>)}
                      <td><span className={`pill ${s.cor}`}>{s.rotulo}</span>{prontidao(l, cfg) && <div className="muted">Prontidão {prontidao(l, cfg)}</div>}</td>
                      <td style={{ textAlign: 'right' }}><button className="pequeno" onClick={() => setAberto(l.id)}>Validar</button></td>
                    </tr>
                  )
                })}
                {vis.length === 0 && <tr><td colSpan={9} className="muted">Ninguém com esse filtro.</td></tr>}
                </tbody>
              </table></div>
            )}
            <div style={{ padding: '8px 12px 12px' }}><Paginacao total={vis.length} pagina={pag.pagina} onPagina={pag.setPagina} nome="indicados" /></div>
            <div className="legenda" style={{ padding: '0 12px 12px' }}>
              <span><b className="etapa-ok">✓</b> aprovado pelo RH</span><span><b className="etapa-nao">✕</b> reprovado pelo RH</span>
              <span><i className="etapa-sug sim" /> sistema sugere: atende</span><span><i className="etapa-sug nao" /> sistema sugere: não atende</span><span><i className="etapa-sug" /> sem dado</span>
            </div>
          </section>
        </>
      )}

      {aba === 'cargos' && <CargosCriticos cfg={cfg} />}
      {aba === 'regras' && <Regras cfg={cfg} onSalvou={(c) => { setCfg(c); setMsg({ t: 'Regras salvas.', c: 'ok' }) }} onErro={(t) => setMsg({ t, c: 'erro' })} />}

      {sel && <GavetaSucessao l={sel} cfg={cfg} conflito={conflitos[sel.id]} onFechar={() => setAberto(null)} onMudou={carregar} />}
    </>
  )
}

function CelulaEtapa({ l, e, cfg }: { l: Linha; e: Etapa; cfg: Config }) {
  const v = l.validacoes[e]
  if (v) return v.decisao === 'aprovado'
    ? <b className="etapa-ok" title={`Aprovado por ${v.por_nome ?? 'RH'} em ${data(v.em.slice(0, 10))}`}>✓</b>
    : <b className="etapa-nao" title={`Reprovado por ${v.por_nome ?? 'RH'}: ${v.obs ?? ''}`}>✕</b>
  if (e === 'comite') return <span className="muted">—</span>
  const a = auto(l, e, cfg)
  return <i className={`etapa-sug${a === true ? ' sim' : a === false ? ' nao' : ''}`} title={a == null ? 'Sem dado ainda' : a ? 'Sistema sugere: atende' : 'Sistema sugere: não atende'} />
}

function GavetaSucessao({ l, cfg, conflito, onFechar, onMudou }: { l: Linha; cfg: Config; conflito?: { qtd: number; maior: boolean }; onFechar: () => void; onMudou: () => void }) {
  const [obs, setObs] = useState<Record<string, string>>({})
  const [erro, setErro] = useState('')
  const [teste, setTeste] = useState({ match: l.match == null ? '' : String(l.match), fit: l.fit == null ? '' : String(l.fit) })
  useEffect(() => setTeste({ match: l.match == null ? '' : String(l.match), fit: l.fit == null ? '' : String(l.fit) }), [l.match, l.fit])

  async function decidir(e: Etapa, d: 'aprovado' | 'reprovado' | null) {
    setErro('')
    try { await rpc('validar_sucessao', { p_id: l.id, p_etapa: e, p_decisao: d, p_obs: obs[e] ?? null }); setObs((o) => ({ ...o, [e]: '' })); onMudou() }
    catch (x) { setErro((x as Error).message) }
  }
  async function salvarTeste() {
    setErro('')
    const m = teste.match === '' ? null : Number(teste.match.replace(',', '.')), f = teste.fit === '' ? null : Number(teste.fit.replace(',', '.'))
    if ((m != null && (isNaN(m) || m < 0 || m > 100)) || (f != null && (isNaN(f) || f < 0 || f > 100))) return setErro('Match e fit vão de 0 a 100.')
    try { await rpc('salvar_teste_sucessao', { p_ano: l.ano, p_pessoa: l.pessoa_id, p_match: m, p_fit: f }); onMudou() } catch (x) { setErro((x as Error).message) }
  }
  async function remover() {
    if (!window.confirm(`Retirar ${l.nome} da lista de sucessão de ${l.ano}?`)) return
    try { await rpc('remover_indicacao_sucessao', { p_id: l.id }); onFechar(); onMudou() } catch (x) { setErro((x as Error).message) }
  }

  const evidencia: Record<Etapa, React.ReactNode> = {
    indicacao: l.origem === 'manual'
      ? <>Incluída manualmente pelo RH. Cargo alvo: <strong>{l.cargo_alvo ?? '—'}</strong> (cargo do gestor).</>
      : l.origem === 'importacao'
      ? <>Importada da planilha de indicados do ciclo {l.ano} (pré-work feito na Mindsight). Gestor que indicou: <strong>{l.gestor_informado ?? l.gestor_nome ?? '—'}</strong>{l.area_informada && <>, área {l.area_informada}</>}. Cargo alvo: <strong>{l.cargo_alvo ?? '—'}</strong> (cargo do gestor).</>
      : <>No pré-work, {l.gestor_nome ?? 'o gestor'} respondeu <strong>Sim</strong> para "possível par" e, em "Em quais cargos?", escreveu: <strong>“{l.cargo_informado || 'sem resposta'}”</strong>.<br />Cargo do gestor: <strong>{l.cargo_alvo ?? '—'}</strong>. Só vale a indicação para o cargo do próprio gestor.</>,
    avd: <>Ciclo Avaliativo {l.ano}: {l.faixa ? <>faixa <strong>{l.faixa}</strong>{l.nota != null && <> (nota {num(l.nota, 2)})</>}</> : 'resultado ainda não calculado'}. Regra: ter sido classificado como Consolidado.</>,
    cargo: <>Cargo à sucessão: <strong>{l.cargo_alvo ?? '—'}</strong>: {l.cargo_pontos == null ? 'não está na lista de cargos críticos' : <><strong>{l.cargo_pontos} pontos</strong> (mínimo {cfg.criticidade_minima})</>}. <Link to="/rh/sucessao?aba=cargos">Ver cargos críticos</Link></>,
    teste: <>Match <strong>{num(l.match, 2)}</strong> (mínimo {cfg.match_entrada}) e fit cultural <strong>{num(l.fit, 2)}</strong> (mínimo {cfg.fit_minimo}).{prontidao(l, cfg) && <> Prontidão <strong>{prontidao(l, cfg)}</strong>.</>}{l.match != null && Number(l.match) < cfg.match_promocao && <> Match abaixo de {cfg.match_promocao}: participa do programa, mas ainda não é elegível à promoção sem abertura de vaga.</>}</>,
    comite: <>Decisão final do Comitê de Gente com base nas quatro etapas anteriores.</>,
  }

  return (
    <div className="gaveta-fundo" onClick={onFechar}>
      <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`Sucessão: ${l.nome}`} onClick={(e) => e.stopPropagation()}>
        <div className="linha entre">
          <div><span className="muted">Programa de Sucessão · Ciclo AVD {l.ano}</span><h2 style={{ fontSize: 22 }}>{l.nome}</h2>
            <span className="muted">{l.cargo ?? '—'}{l.area ? ` · ${l.area}` : ''}{l.data_admissao ? ` · admissão ${data(l.data_admissao)}` : ''}</span></div>
          <button className="pequeno" onClick={onFechar}>Fechar</button>
        </div>
        {conflito && <div className="aviso pend">{conflito.qtd} indicados pelo mesmo gestor. Regra: 1 por time; quando houver 2, fica quem tiver a maior nota na AVD{conflito.maior ? ' (é esta pessoa)' : ''}.</div>}
        {erro && <div className="aviso erro">{erro}</div>}

        {ETAPAS.map((e, i) => {
          const v = l.validacoes[e.id]
          const anteriorOk = ETAPAS.slice(0, i).every((x) => l.validacoes[x.id]?.decisao === 'aprovado')
          const seguinte = ETAPAS.slice(i + 1).some((x) => l.validacoes[x.id])
          const a = auto(l, e.id, cfg)
          return (
            <section key={e.id} className={`etapa-suc${v ? ` ${v.decisao}` : ''}`} style={{ opacity: anteriorOk || v ? 1 : 0.55 }}>
              <div className="linha entre">
                <strong>{i + 1}. {e.nome}</strong>
                {v ? <span className={`pill ${v.decisao === 'aprovado' ? 'ok' : 'erro'}`}>{v.decisao === 'aprovado' ? 'Aprovado' : 'Reprovado'} pelo RH</span>
                  : e.id !== 'comite' && <span className={`pill ${a === true ? 'ok' : a === false ? 'erro' : 'neutro'}`}>{a == null ? 'Sem dado' : a ? 'Sistema: atende' : 'Sistema: não atende'}</span>}
              </div>
              <p className="muted" style={{ margin: 0 }}>{evidencia[e.id]}</p>
              {e.id === 'teste' && !v && (
                <div className="linha" style={{ gap: 8 }}>
                  <label className="campo" style={{ width: 110 }}>Match<input inputMode="decimal" value={teste.match} onChange={(x) => setTeste({ ...teste, match: x.target.value })} /></label>
                  <label className="campo" style={{ width: 110 }}>Fit cultural<input inputMode="decimal" value={teste.fit} onChange={(x) => setTeste({ ...teste, fit: x.target.value })} /></label>
                  <button className="pequeno" style={{ alignSelf: 'flex-end' }} onClick={salvarTeste}>Salvar notas</button>
                  {l.teste_origem && <span className="muted" style={{ alignSelf: 'flex-end' }}>{l.teste_origem === 'manual' ? 'digitado pelo RH' : 'importado da planilha'}</span>}
                </div>
              )}
              {v ? (
                <div className="linha entre">
                  <span className="muted">{v.por_nome ?? 'RH'} em {new Date(v.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{v.obs ? `: ${v.obs}` : ''}</span>
                  <button className="pequeno" disabled={seguinte} title={seguinte ? 'Desfaça antes a etapa seguinte' : undefined} onClick={() => decidir(e.id, null)}>Desfazer</button>
                </div>
              ) : anteriorOk ? (
                <>
                  <input placeholder="Observação (obrigatória para reprovar)" value={obs[e.id] ?? ''} onChange={(x) => setObs({ ...obs, [e.id]: x.target.value })} aria-label={`Observação: ${e.nome}`} />
                  <div className="linha">
                    <button className="primario pequeno" onClick={() => decidir(e.id, 'aprovado')}>Aprovar</button>
                    <button className="pequeno perigo" onClick={() => decidir(e.id, 'reprovado')}>Reprovar</button>
                  </div>
                </>
              ) : <span className="muted">Aguardando a validação da etapa anterior.</span>}
            </section>
          )
        })}

        {Object.keys(l.validacoes).length === 0 && <div><button className="pequeno perigo" onClick={remover}>Retirar da lista</button></div>}
      </aside>
    </div>
  )
}

function IncluirManual({ ano, onIncluiu, onErro }: { ano: number; onIncluiu: (t: string) => void; onErro: (t: string) => void }) {
  const [aberto, setAberto] = useState(false)
  const [pessoas, setPessoas] = useState<{ id: string; nome: string; cargo: string | null }[]>([])
  const [txt, setTxt] = useState('')
  useEffect(() => {
    if (aberto && !pessoas.length) supabase.from('pessoas').select('id, nome, cargo').eq('ativo', true).order('nome').range(0, 999)
      .then(({ data: d }) => setPessoas((d as { id: string; nome: string; cargo: string | null }[]) ?? []))
  }, [aberto])
  async function incluir() {
    const p = pessoas.find((x) => `${x.nome}${x.cargo ? ` · ${x.cargo}` : ''}` === txt)
    if (!p) return onErro('Escolha a pessoa na lista.')
    try { await rpc('incluir_indicacao_sucessao', { p_ano: ano, p_pessoa: p.id }); setTxt(''); setAberto(false); onIncluiu(`${p.nome} incluído(a) manualmente. Valide a indicação para seguir o funil.`) }
    catch (e) { onErro((e as Error).message) }
  }
  if (!aberto) return <button className="pequeno" onClick={() => setAberto(true)}>+ Incluir indicação</button>
  return (
    <div className="linha">
      <input list="pessoas-sucessao" placeholder="Nome do colaborador" value={txt} onChange={(e) => setTxt(e.target.value)} style={{ minWidth: 280 }} aria-label="Colaborador" />
      <datalist id="pessoas-sucessao">{pessoas.map((p) => <option key={p.id} value={`${p.nome}${p.cargo ? ` · ${p.cargo}` : ''}`} />)}</datalist>
      <button className="primario pequeno" onClick={incluir}>Incluir</button>
      <button className="pequeno" onClick={() => setAberto(false)}>Cancelar</button>
    </div>
  )
}

interface Cargo { cargo_norm: string; cargo: string; setor: string | null; nivel: string | null; c1: number; c2: number; c3: number; c4: number; c5: number; c6: number; soma: number }
function CargosCriticos({ cfg }: { cfg: Config }) {
  const [cargos, setCargos] = useState<Cargo[] | null>(null)
  const [crit, setCrit] = useState<{ ordem: number; descricao: string; peso: number }[]>([])
  const [busca, setBusca] = useState('')
  const [so, setSo] = useState(true)
  useEffect(() => {
    supabase.from('cargos_criticos').select('*').order('soma', { ascending: false }).then(({ data: d }) => setCargos((d as Cargo[]) ?? []))
    supabase.from('sucessao_criterios').select('*').order('ordem').then(({ data: d }) => setCrit((d as typeof crit) ?? []))
  }, [])
  const vis = (cargos ?? []).filter((c) => (!so || c.soma >= cfg.criticidade_minima) && (!busca || norm(`${c.cargo} ${c.setor ?? ''}`).includes(norm(busca))))
  const pag = usePagina(vis, [busca, so])
  return (
    <>
      <section className="card">
        <div className="linha entre"><h2>Critérios de criticidade</h2><Link className="botao pequeno" to="/rh/configuracao?aba=importar&tipo=cargos">Importar planilha de cargos</Link></div>
        <span className="muted">Cada cargo recebe pontos em 6 critérios. É crítico quando soma {cfg.criticidade_minima} pontos ou mais.</span>
        <div className="tabela-box"><table>
          <thead><tr><th className="c">#</th><th>Critério</th><th className="c">Peso máximo</th></tr></thead>
          <tbody>{crit.map((c) => <tr key={c.ordem}><td className="c">{c.ordem}</td><td>{c.descricao}</td><td className="c">{c.peso}</td></tr>)}</tbody>
        </table></div>
      </section>
      <section className="card" style={{ padding: 8 }}>
        <div className="linha" style={{ padding: '12px 12px 4px' }}>
          <input type="search" placeholder="Buscar cargo ou setor" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '1 1 260px', maxWidth: 380 }} aria-label="Buscar cargo" />
          <label className="linha" style={{ fontSize: 14 }}><input type="checkbox" checked={so} onChange={(e) => setSo(e.target.checked)} style={{ minHeight: 0, width: 18, height: 18 }} />Só cargos críticos</label>
          <span className="muted">{(cargos ?? []).filter((c) => c.soma >= cfg.criticidade_minima).length} críticos de {(cargos ?? []).length} cargos pontuados</span>
        </div>
        {cargos && cargos.length === 0 ? <div className="aviso neutro" style={{ margin: 12 }}>Nenhum cargo pontuado ainda. Importe a planilha de mapeamento de cargos críticos em Configuração &gt; Importações.</div> : (
          <div className="tabela-box"><table>
            <thead><tr><th>Cargo</th><th>Setor</th><th>Nível</th>{[1, 2, 3, 4, 5, 6].map((i) => <th key={i} className="c" title={crit[i - 1]?.descricao}>{i}</th>)}<th className="c">Total</th><th /></tr></thead>
            <tbody>{pag.fatia.map((c) => (
              <tr key={c.cargo_norm}><td><strong>{c.cargo}</strong></td><td>{c.setor ?? '—'}</td><td>{c.nivel ?? '—'}</td>
                {[c.c1, c.c2, c.c3, c.c4, c.c5, c.c6].map((v, i) => <td key={i} className="c">{v || <span className="muted">0</span>}</td>)}
                <td className="c"><strong>{c.soma}</strong></td><td>{c.soma >= cfg.criticidade_minima ? <span className="pill erro">Crítico</span> : <span className="pill neutro">Não crítico</span>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
        <div style={{ padding: '8px 12px 12px' }}><Paginacao total={vis.length} pagina={pag.pagina} onPagina={pag.setPagina} nome="cargos" /></div>
      </section>
    </>
  )
}

function Regras({ cfg, onSalvou, onErro }: { cfg: Config; onSalvou: (c: Config) => void; onErro: (t: string) => void }) {
  const [f, setF] = useState(cfg)
  useEffect(() => setF(cfg), [cfg])
  const campos: [keyof Config, string, string][] = [
    ['match_entrada', 'Match mínimo para entrar no programa', 'Cartilha: 45'],
    ['prontidao_a', 'Prontidão A: Match acima de', 'Entre o mínimo de entrada e este valor: Prontidão B'],
    ['match_promocao', 'Match mínimo para promoção sem abertura de vaga', 'Regras e cartilha: 55'],
    ['fit_minimo', 'Fit cultural mínimo', 'Vale para entrada e promoção: 65'],
    ['criticidade_minima', 'Pontuação mínima de cargo crítico', 'Soma dos 6 critérios: 50'],
  ]
  async function salvar() {
    const { error } = await supabase.from('sucessao_config').update({ ...f, atualizado_em: new Date().toISOString() }).eq('id', 1)
    if (error) onErro(error.message); else onSalvou(f)
  }
  return (
    <>
      <section className="card">
        <h2>Notas de corte</h2>
        <div className="grade" style={{ ['--min' as string]: '240px' }}>
          {campos.map(([k, rot, dica]) => (
            <label key={k} className="campo">{rot}
              <input type="number" min={0} max={100} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} />
              <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}>{dica}</span>
            </label>
          ))}
        </div>
        <div className="linha"><button className="primario" onClick={salvar}>Salvar regras</button></div>
      </section>
      <section className="card">
        <h2>Como funciona</h2>
        <ol className="regras-suc">
          <li><strong>Indicação:</strong> no pré-work do Ciclo Avaliativo, o gestor responde Sim em "possível par" e informa o próprio cargo em "Em quais cargos?". Cargo abaixo ou outro cargo não vale. O gestor indica 1 por time (exceto sucessão de Diretoria ou Presidência); com 2 indicados, fica o de maior nota na AVD.</li>
          <li><strong>AVD:</strong> ter sido classificado como Consolidado no ciclo.</li>
          <li><strong>Cargo crítico:</strong> o cargo à sucessão (cargo do gestor) precisa somar a pontuação mínima nos 6 critérios.</li>
          <li><strong>Teste Mindsight:</strong> Match e fit cultural nas notas mínimas. A prontidão (A ou B) sai do Match.</li>
          <li><strong>Comitê de Gente:</strong> aprova o sucessor para o ciclo de sucessão (abril a março).</li>
        </ol>
        <span className="muted">O sistema sugere se cada etapa atende, mas toda etapa só avança com a validação do RH, em ordem. Reprovar exige motivo. Tudo fica registrado com quem validou e quando.</span>
      </section>
    </>
  )
}
