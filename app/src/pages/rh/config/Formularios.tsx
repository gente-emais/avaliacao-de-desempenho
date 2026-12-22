import { useEffect, useState } from 'react'
import { supabase, rpc, type TipoRodada } from '../../../lib/supabase'
import { TIPO_RODADA, data } from '../../../lib/format'

// Formulários com versão.
// A versão vigente só pode ser consultada: o que já está em uso por uma rodada aberta ou encerrada não muda.
// Para revisar, o RH abre uma revisão do tipo de rodada (cópia de todos os formulários daquele tipo), ajusta as
// perguntas e, ao concluir, escolhe a partir de qual rodada a nova versão vale.
interface Pergunta {
  id: number; bloco_id: number; ordem: number; texto: string; tipo: 'escala' | 'aberta' | 'sim_nao' | 'escolha'
  escala_id: number | null; opcoes: string[] | null; obrigatoria: boolean; pede_evidencia: boolean; ativa: boolean; origem_id: number | null
  pergunta_mae_id?: number | null; condicao_valor?: string | null
}
interface ItemForm { id: number; ordem: number; grupo: string; entra_na_nota: boolean; bloco: { id: number; nome: string; tipo: string; perguntas: Pergunta[] } }
interface Form { id: number; codigo: string; nome: string; tipo_rodada: TipoRodada; perfil_id: number | null; versao: number; revisao_id: number | null }
interface Revisao { id: number; tipo_rodada: TipoRodada; versao: number; situacao: 'rascunho' | 'concluida'; vale_desde_texto: string | null; criado_em: string; concluida_em: string | null; criador: { nome: string } | null; concluinte: { nome: string } | null }
interface RodadaMin { id: string; nome: string; ano: number; status: string }
type Origem = Pick<Pergunta, 'id' | 'texto' | 'obrigatoria' | 'pede_evidencia' | 'ativa'>
interface Mudanca { bloco: string; tipo: 'nova' | 'alterada' | 'removida' | 'reativada'; antes?: string; depois: string; detalhe?: string }

const GRUPOS: Record<string, string> = {
  auto: 'Colaborador responde (pré-work e autoavaliação)',
  gestor: 'Gestor responde',
  lider: 'Colaborador avalia o gestor',
  par: 'Pares avaliam',
}
const TIPOS: Record<string, string> = { escala: 'Escala', aberta: 'Texto', sim_nao: 'Sim/Não', escolha: 'Escolha' }
const ORDEM_TIPOS: TipoRodada[] = ['contratacao', 'avaliativo', 'feedback']
const STATUS_RODADA: Record<string, string> = { rascunho: 'ainda não aberta', aberta: 'aberta', encerrada: 'encerrada', historica: 'histórico' }

// Compara a pergunta da revisão com a de origem (versão vigente)
function mudancaDe(p: Pergunta, o: Origem | undefined): Mudanca['tipo'] | null {
  if (!o) return p.ativa ? 'nova' : null
  if (o.ativa && !p.ativa) return 'removida'
  if (!o.ativa && p.ativa) return 'reativada'
  if (!p.ativa) return null
  if (o.texto !== p.texto || o.obrigatoria !== p.obrigatoria || o.pede_evidencia !== p.pede_evidencia) return 'alterada'
  return null
}
const ROTULO_MUD: Record<Mudanca['tipo'], [string, string]> = { nova: ['Nova', 'ok'], alterada: ['Alterada', 'pend'], removida: ['Removida', 'erro'], reativada: ['Reativada', 'info'] }

export default function Formularios() {
  const [tipo, setTipo] = useState<TipoRodada>('avaliativo')
  const [vigentes, setVigentes] = useState<Form[]>([])
  const [revisoes, setRevisoes] = useState<Revisao[]>([])
  const [revForms, setRevForms] = useState<Form[]>([])
  const [modo, setModo] = useState<'vigente' | 'revisao'>('vigente')
  const [perfilSel, setPerfilSel] = useState<number | null | undefined>(undefined)
  const [itens, setItens] = useState<ItemForm[]>([])
  const [origem, setOrigem] = useState<Record<number, Origem>>({})
  const [usos, setUsos] = useState<Record<number, number>>({})
  const [emUso, setEmUso] = useState<RodadaMin[]>([])
  const [rodadasTipo, setRodadasTipo] = useState<RodadaMin[]>([])
  const [escalaComp, setEscalaComp] = useState<number | null>(null)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [verInativas, setVerInativas] = useState(false)
  const [concluindo, setConcluindo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [perfis, setPerfis] = useState<{ id: number; nome: string; fora_dos_ciclos: TipoRodada[] }[]>([])
  const carregarPerfis = () => supabase.from('perfis').select('id, nome, fora_dos_ciclos').order('ordem').order('id')
    .then(({ data }) => setPerfis((data as { id: number; nome: string; fora_dos_ciclos: TipoRodada[] }[]) ?? []))
  useEffect(() => { carregarPerfis() }, [])
  async function participacao(pf: { id: number; nome: string }, participa: boolean) {
    const txt = participa
      ? `${pf.nome} volta a participar do ${TIPO_RODADA[tipo]}? Nas rodadas abertas desse tipo, essas pessoas voltam a receber os formulários.`
      : `Tirar ${pf.nome} do ${TIPO_RODADA[tipo]}? Nas rodadas abertas desse tipo, essas pessoas ficam fora do ciclo e o que estiver pendente sobre elas é cancelado. O que já foi respondido fica guardado.`
    if (!window.confirm(txt)) return
    try {
      const r = await rpc<{ pessoas_ajustadas: number }>('definir_participacao_perfil', { p_perfil: pf.id, p_tipo: tipo, p_participa: participa })
      setMsg({ t: `${pf.nome} ${participa ? 'volta a participar' : 'fora'} do ${TIPO_RODADA[tipo]}${r.pessoas_ajustadas ? ` (${r.pessoas_ajustadas} pessoas ajustadas nas rodadas abertas)` : ''}.`, c: 'ok' })
      carregarPerfis()
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) }
  }

  const rascunho = revisoes.find((r) => r.situacao === 'rascunho') ?? null
  const forms = modo === 'revisao' ? revForms : vigentes
  const atual = forms.find((f) => f.perfil_id === perfilSel) ?? forms[0]
  const editavel = modo === 'revisao' && !!rascunho

  async function carregarTipo() {
    const [{ data: v }, { data: rv }, { data: rd }] = await Promise.all([
      supabase.from('formularios').select('id, codigo, nome, tipo_rodada, perfil_id, versao, revisao_id').eq('tipo_rodada', tipo).eq('ativo', true).order('id'),
      supabase.from('formulario_revisoes').select('id, tipo_rodada, versao, situacao, vale_desde_texto, criado_em, concluida_em, criador:pessoas!formulario_revisoes_criado_por_fkey(nome), concluinte:pessoas!formulario_revisoes_concluida_por_fkey(nome)').eq('tipo_rodada', tipo).order('versao', { ascending: false }),
      supabase.from('rodadas').select('id, nome, ano, status').eq('tipo', tipo).order('ano'),
    ])
    const vig = (v as Form[]) ?? []
    const revs = (rv as unknown as Revisao[]) ?? []
    setVigentes(vig); setRevisoes(revs); setRodadasTipo((rd as RodadaMin[]) ?? [])
    const rasc = revs.find((r) => r.situacao === 'rascunho')
    if (rasc) {
      const { data: rf } = await supabase.from('formularios').select('id, codigo, nome, tipo_rodada, perfil_id, versao, revisao_id').eq('revisao_id', rasc.id).order('id')
      setRevForms((rf as Form[]) ?? [])
    } else { setRevForms([]); setModo('vigente') }
    const ids = vig.map((f) => f.id)
    const { data: uso } = ids.length ? await supabase.from('rodada_formularios').select('rodada:rodadas(id, nome, ano, status)').in('formulario_id', ids) : { data: [] }
    const m = new Map<string, RodadaMin>()
    ;((uso as unknown as { rodada: RodadaMin }[]) ?? []).forEach((x) => x.rodada && m.set(x.rodada.id, x.rodada))
    setEmUso([...m.values()].sort((a, b) => a.ano - b.ano))
  }
  useEffect(() => { setPerfilSel(undefined); setConcluindo(false); setMsg(null); carregarTipo() }, [tipo])

  useEffect(() => {
    supabase.from('formulario_blocos').select('bloco_id, formulario_id').then(({ data }) => {
      const m: Record<number, Set<number>> = {}
      ;((data as { bloco_id: number; formulario_id: number }[]) ?? []).forEach((x) => { (m[x.bloco_id] ||= new Set()).add(x.formulario_id) })
      setUsos(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.size])))
    })
    supabase.from('escalas').select('id').eq('codigo', 'competencia').single().then(({ data }) => setEscalaComp(data?.id ?? null))
  }, [revForms])

  async function carregar() {
    if (!atual) return setItens([])
    const { data: d } = await supabase.from('formulario_blocos')
      .select('id, ordem, grupo, entra_na_nota, bloco:blocos(id, nome, tipo, perguntas(id, bloco_id, ordem, texto, tipo, escala_id, opcoes, obrigatoria, pede_evidencia, ativa, origem_id, pergunta_mae_id, condicao_valor))')
      .eq('formulario_id', atual.id).order('ordem')
    const l = ((d as unknown as ItemForm[]) ?? []).map((i) => ({ ...i, bloco: { ...i.bloco, perguntas: i.bloco.perguntas.sort((a, b) => a.ordem - b.ordem) } }))
    setItens(l)
    const ori = l.flatMap((i) => i.bloco.perguntas.map((p) => p.origem_id)).filter((x): x is number => !!x)
    if (modo === 'revisao' && ori.length) {
      const { data: o } = await supabase.from('perguntas').select('id, texto, obrigatoria, pede_evidencia, ativa').in('id', ori)
      setOrigem(Object.fromEntries(((o as Origem[]) ?? []).map((x) => [x.id, x])))
    } else setOrigem({})
  }
  useEffect(() => { carregar() }, [atual?.id, modo])

  async function iniciar() {
    setOcupado(true); setMsg(null)
    try {
      await rpc('iniciar_revisao_formularios', { p_tipo: tipo })
      await carregarTipo(); setModo('revisao')
      setMsg({ t: `Revisão aberta: os formulários de ${TIPO_RODADA[tipo]} foram copiados. Ajuste as perguntas aqui; nada muda nas rodadas até você concluir.`, c: 'ok' })
    } catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) } finally { setOcupado(false) }
  }
  async function descartar() {
    if (!rascunho || !window.confirm('Descartar a revisão? As mudanças feitas nela são apagadas. A versão vigente não muda.')) return
    try { await rpc('descartar_revisao_formularios', { p_revisao: rascunho.id }); setModo('vigente'); setConcluindo(false); await carregarTipo(); setMsg({ t: 'Revisão descartada.', c: 'ok' }) }
    catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) }
  }

  async function atualizar(p: Pergunta, campos: Partial<Pergunta>) {
    const { error } = await supabase.from('perguntas').update(campos).eq('id', p.id)
    if (error) setMsg({ t: error.message, c: 'erro' }); else { setMsg({ t: 'Salvo na revisão.', c: 'ok' }); carregar() }
  }
  async function mover(lista: Pergunta[], i: number, dir: -1 | 1) {
    const a = lista[i], b = lista[i + dir]
    if (!b) return
    await supabase.from('perguntas').update({ ordem: -1 }).eq('id', a.id)
    await supabase.from('perguntas').update({ ordem: a.ordem }).eq('id', b.id)
    await supabase.from('perguntas').update({ ordem: b.ordem }).eq('id', a.id)
    carregar()
  }
  async function nova(it: ItemForm, texto: string, tp: Pergunta['tipo']) {
    if (texto.trim().length < 5) return setMsg({ t: 'Escreva o texto da pergunta.', c: 'erro' })
    const ordem = Math.max(0, ...it.bloco.perguntas.map((p) => p.ordem)) + 1
    const escala = tp === 'escala' ? it.bloco.perguntas.find((p) => p.escala_id)?.escala_id ?? escalaComp : null
    const { error } = await supabase.from('perguntas').insert({
      bloco_id: it.bloco.id, ordem, texto: texto.trim(), tipo: tp, escala_id: escala,
      opcoes: tp === 'sim_nao' ? ['Sim', 'Não'] : null, obrigatoria: true, pede_evidencia: tp === 'escala' && it.bloco.tipo === 'competencia',
    })
    if (error) setMsg({ t: error.message, c: 'erro' }); else { setMsg({ t: 'Pergunta incluída na revisão.', c: 'ok' }); carregar() }
  }
  async function nota(it: ItemForm, v: boolean) {
    const { error } = await supabase.from('formulario_blocos').update({ entra_na_nota: v }).eq('id', it.id)
    if (error) setMsg({ t: error.message, c: 'erro' }); else carregar()
  }

  const grupos = [...new Set(itens.map((i) => i.grupo))]
  const ultimaConcluida = revisoes.find((r) => r.situacao === 'concluida')
  const versaoVigente = vigentes[0]?.versao ?? 1

  return (
    <>
      <section className="card">
        <div className="seg" role="tablist" aria-label="Tipo de rodada">
          {ORDEM_TIPOS.map((t) => <button key={t} type="button" role="tab" aria-selected={tipo === t} onClick={() => setTipo(t)}>{TIPO_RODADA[t]}</button>)}
        </div>

        <div className="linha entre" style={{ alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong style={{ fontSize: 16 }}>Versão vigente: v{versaoVigente}</strong>
            <span className="muted">{emUso.length ? `Em uso em: ${emUso.map((r) => `${r.nome} (${STATUS_RODADA[r.status] ?? r.status})`).join(', ')}` : 'Ainda não usada por nenhuma rodada.'}</span>
            {ultimaConcluida && <span className="muted">Revisada em {ultimaConcluida.concluida_em ? data(ultimaConcluida.concluida_em.slice(0, 10)) : '—'}{ultimaConcluida.concluinte ? ` por ${ultimaConcluida.concluinte.nome}` : ''} · vale a partir de: {ultimaConcluida.vale_desde_texto}</span>}
          </div>
          {!rascunho
            ? <button className="primario" disabled={ocupado || !vigentes.length} onClick={iniciar}>{ocupado ? 'Abrindo…' : 'Revisar perguntas'}</button>
            : <div className="seg" role="tablist" aria-label="Versão">
                <button type="button" role="tab" aria-selected={modo === 'vigente'} onClick={() => setModo('vigente')}>Vigente v{versaoVigente}</button>
                <button type="button" role="tab" aria-selected={modo === 'revisao'} onClick={() => setModo('revisao')}>Revisão v{rascunho.versao} (rascunho)</button>
              </div>}
        </div>

        {modo === 'vigente' && perfis.length > 0 && (
          <div className="perfis-ciclo">
            <span className="muted">Perfis que participam do {TIPO_RODADA[tipo]}:</span>
            {perfis.map((pf) => {
              const dentro = !pf.fora_dos_ciclos?.includes(tipo)
              return (
                <label key={pf.id} className={`chip${dentro ? ' on' : ''}`} title={dentro ? 'Participa' : 'Fora deste ciclo'}>
                  <input type="checkbox" checked={dentro} onChange={(e) => participacao(pf, e.target.checked)} style={{ minHeight: 0, width: 14, height: 14 }} />
                  {pf.nome}
                </label>
              )
            })}
          </div>
        )}
        {modo === 'vigente' && atual && perfis.find((pf) => pf.id === atual.perfil_id)?.fora_dos_ciclos?.includes(tipo) && (
          <div className="aviso pend">Este perfil está fora do {TIPO_RODADA[tipo]}: o formulário abaixo não é aplicado enquanto ele não voltar a participar.</div>
        )}
        {modo === 'vigente' && (
          <div className="aviso neutro">
            A versão vigente é só para consulta: o que já foi usado em rodadas não muda. Para alterar perguntas, clique em <strong>{rascunho ? `Revisão v${rascunho.versao}` : 'Revisar perguntas'}</strong>.
            A revisão é uma cópia de todos os formulários de {TIPO_RODADA[tipo]}; ao concluir, você escolhe a partir de qual rodada ela vale.
          </div>
        )}
        {modo === 'revisao' && rascunho && (
          <div className="aviso pend linha entre" style={{ alignItems: 'center' }}>
            <span>Revisão v{rascunho.versao} em rascunho{rascunho.criador ? `, aberta por ${rascunho.criador.nome}` : ''} em {data(rascunho.criado_em.slice(0, 10))}. As mudanças ficam salvas aqui e só passam a valer quando você concluir.</span>
            <span className="linha">
              <button className="primario pequeno" onClick={() => setConcluindo((v) => !v)}>{concluindo ? 'Voltar à edição' : 'Revisar e concluir'}</button>
              <button className="pequeno perigo" onClick={descartar}>Descartar</button>
            </span>
          </div>
        )}
        {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}

        {!concluindo && (
          <div className="linha entre">
            <label className="campo" style={{ flex: '1 1 320px' }}>Formulário (perfil)
              <select value={atual ? String(atual.perfil_id ?? '') : ''} onChange={(e) => setPerfilSel(e.target.value === '' ? null : Number(e.target.value))}>
                {forms.map((f) => <option key={f.id} value={String(f.perfil_id ?? '')}>{f.nome}</option>)}
              </select>
            </label>
            <label className="linha" style={{ fontSize: 14 }}>
              <input type="checkbox" checked={verInativas} onChange={(e) => setVerInativas(e.target.checked)} style={{ minHeight: 0, width: 18, height: 18 }} />
              Mostrar perguntas removidas
            </label>
          </div>
        )}
      </section>

      {concluindo && rascunho && (
        <Concluir revisao={rascunho} tipo={tipo} revForms={revForms} rodadas={rodadasTipo}
          onFeito={async (t) => { setConcluindo(false); setModo('vigente'); await carregarTipo(); setMsg({ t, c: 'ok' }) }}
          onErro={(t) => setMsg({ t, c: 'erro' })} />
      )}

      {!concluindo && grupos.map((g) => (
        <section className="card" key={g}>
          <h2>{GRUPOS[g] ?? g}</h2>
          {itens.filter((i) => i.grupo === g).map((it) => {
            const lista = it.bloco.perguntas.filter((p) => verInativas || p.ativa || (editavel && mudancaDe(p, p.origem_id ? origem[p.origem_id] : undefined) === 'removida'))
            return (
              <div key={it.id} className="form-bloco">
                <div className="linha entre">
                  <div className="linha">
                    <strong>{it.bloco.nome}</strong>
                    {(usos[it.bloco.id] ?? 0) > 1 && <span className="pill roxo" title="Mudar aqui muda em todos os formulários que usam este bloco">compartilhado · {usos[it.bloco.id]} formulários</span>}
                  </div>
                  {atual?.tipo_rodada === 'avaliativo' && g === 'gestor' && it.bloco.tipo === 'competencia' && (
                    <label className="linha" style={{ fontSize: 13 }}>
                      <input type="checkbox" checked={it.entra_na_nota} disabled={!editavel} onChange={(e) => nota(it, e.target.checked)} style={{ minHeight: 0, width: 18, height: 18 }} />
                      Entra na nota
                    </label>
                  )}
                </div>
                {lista.map((p, i) => {
                  const o = p.origem_id ? origem[p.origem_id] : undefined
                  const mud = editavel ? mudancaDe(p, o) : null
                  return (
                    <div key={p.id} className={`form-pergunta${mud ? ` mud-${mud}` : ''}`} style={{ opacity: p.ativa ? 1 : 0.55 }}>
                      {editavel ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <button className="pequeno" aria-label="Subir" disabled={i === 0} onClick={() => mover(lista, i, -1)}>↑</button>
                          <button className="pequeno" aria-label="Descer" disabled={i === lista.length - 1} onClick={() => mover(lista, i, 1)}>↓</button>
                        </div>
                      ) : <span className="form-num">{i + 1}</span>}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {editavel
                          ? <textarea aria-label="Texto da pergunta" rows={2} defaultValue={p.texto} key={p.id + p.texto}
                              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.texto && atualizar(p, { texto: e.target.value.trim() })} />
                          : <p style={{ margin: 0 }}>{p.texto}</p>}
                        {p.pergunta_mae_id && <span className="muted" style={{ fontSize: 12.5 }}>↳ Só aparece se a resposta de “{it.bloco.perguntas.find((m) => m.id === p.pergunta_mae_id)?.texto ?? 'pergunta anterior'}” for {p.condicao_valor ?? 'Sim'}</span>}
                        {mud === 'alterada' && o && o.texto !== p.texto && <span className="muted" style={{ fontSize: 12.5 }}>Antes: {o.texto}</span>}
                        <div className="linha" style={{ fontSize: 13 }}>
                          {mud && <span className={`pill ${ROTULO_MUD[mud][1]}`}>{ROTULO_MUD[mud][0]}</span>}
                          <span className="pill neutro">{TIPOS[p.tipo]}</span>
                          {editavel ? (
                            <>
                              <label className="linha"><input type="checkbox" checked={p.obrigatoria} onChange={(e) => atualizar(p, { obrigatoria: e.target.checked })} style={{ minHeight: 0, width: 16, height: 16 }} />Obrigatória</label>
                              <label className="linha"><input type="checkbox" checked={p.pede_evidencia} onChange={(e) => atualizar(p, { pede_evidencia: e.target.checked })} style={{ minHeight: 0, width: 16, height: 16 }} />Pede evidência</label>
                              {p.ativa
                                ? <button className="pequeno perigo" onClick={() => atualizar(p, { ativa: false })}>Remover</button>
                                : <button className="pequeno" onClick={() => atualizar(p, { ativa: true })}>Reativar</button>}
                            </>
                          ) : (
                            <>
                              {p.obrigatoria ? <span className="muted">Obrigatória</span> : <span className="muted">Opcional</span>}
                              {p.pede_evidencia && <span className="muted">· pede evidência</span>}
                              {!p.ativa && <span className="pill neutro">Removida</span>}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
                {editavel && <NovaPergunta escalaPadrao={it.bloco.tipo === 'competencia'} onCriar={(t, tp) => nova(it, t, tp)} />}
              </div>
            )
          })}
        </section>
      ))}
      {!concluindo && !forms.length && <div className="card"><p className="muted">Nenhum formulário de {TIPO_RODADA[tipo]}.</p></div>}
    </>
  )
}

// Revisar as mudanças e escolher a partir de qual rodada a nova versão vale
function Concluir({ revisao, tipo, revForms, rodadas, onFeito, onErro }: {
  revisao: Revisao; tipo: TipoRodada; revForms: Form[]; rodadas: RodadaMin[]
  onFeito: (t: string) => void; onErro: (t: string) => void
}) {
  const [mudancas, setMudancas] = useState<Mudanca[] | null>(null)
  // Pode receber a revisão: rodada ainda não aberta ou aberta sem nenhuma resposta
  const [semResp, setSemResp] = useState<Record<string, boolean>>({})
  useEffect(() => {
    rodadas.filter((r) => r.status === 'aberta').forEach((r) => {
      rpc<boolean>('rodada_sem_respostas', { p_rodada: r.id }).then((ok) => setSemResp((s) => ({ ...s, [r.id]: !!ok }))).catch(() => {})
    })
  }, [rodadas])
  const naoAbertas = rodadas.filter((r) => r.status === 'rascunho' || (r.status === 'aberta' && semResp[r.id]))
  const jaUsadas = rodadas.filter((r) => r.status !== 'rascunho' && r.status !== 'historica' && !(r.status === 'aberta' && semResp[r.id]))
  const [alvo, setAlvo] = useState<string>('')
  useEffect(() => { if (!alvo && naoAbertas[0]) setAlvo(naoAbertas[0].id) }, [naoAbertas.length])
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    ;(async () => {
      const ids = revForms.map((f) => f.id)
      if (!ids.length) return setMudancas([])
      const { data: fb } = await supabase.from('formulario_blocos').select('bloco:blocos(id, nome, perguntas(id, ordem, texto, tipo, obrigatoria, pede_evidencia, ativa, origem_id, bloco_id, escala_id, opcoes))').in('formulario_id', ids)
      const blocos = new Map<number, { nome: string; perguntas: Pergunta[] }>()
      ;((fb as unknown as { bloco: { id: number; nome: string; perguntas: Pergunta[] } }[]) ?? []).forEach((x) => blocos.set(x.bloco.id, x.bloco))
      const todas = [...blocos.values()].flatMap((b) => b.perguntas.map((p) => ({ b: b.nome, p })))
      const ori = todas.map((x) => x.p.origem_id).filter((x): x is number => !!x)
      const o: Record<number, Origem> = {}
      for (let i = 0; i < ori.length; i += 200) {
        const { data: d } = await supabase.from('perguntas').select('id, texto, obrigatoria, pede_evidencia, ativa').in('id', ori.slice(i, i + 200))
        ;((d as Origem[]) ?? []).forEach((x) => { o[x.id] = x })
      }
      const l: Mudanca[] = []
      todas.forEach(({ b, p }) => {
        const or = p.origem_id ? o[p.origem_id] : undefined
        const t = mudancaDe(p, or)
        if (!t) return
        const det = t === 'alterada' && or ? [or.obrigatoria !== p.obrigatoria ? (p.obrigatoria ? 'passou a ser obrigatória' : 'deixou de ser obrigatória') : '', or.pede_evidencia !== p.pede_evidencia ? (p.pede_evidencia ? 'passou a pedir evidência' : 'deixou de pedir evidência') : ''].filter(Boolean).join(', ') : ''
        l.push({ bloco: b, tipo: t, antes: or && or.texto !== p.texto ? or.texto : undefined, depois: p.texto, detalhe: det || undefined })
      })
      setMudancas(l.sort((a, b) => a.bloco.localeCompare(b.bloco, 'pt-BR')))
    })()
  }, [revForms])

  async function concluir() {
    const nomeAlvo = naoAbertas.find((r) => r.id === alvo)?.nome
    if (!window.confirm(`Concluir a revisão v${revisao.versao} de ${TIPO_RODADA[tipo]}?\n\nVale a partir de: ${nomeAlvo ?? 'próxima rodada que for criada'}.${jaUsadas.length ? `\nContinuam com a versão atual: ${jaUsadas.map((r) => r.nome).join(', ')}.` : ''}`)) return
    setSalvando(true)
    try {
      const r = await rpc<{ rodadas_trocadas: number; avaliacoes_trocadas: number }>('concluir_revisao_formularios', { p_revisao: revisao.id, p_rodada: alvo || null })
      onFeito(`Revisão v${revisao.versao} concluída: vale a partir de ${nomeAlvo ?? 'a próxima rodada criada'}${r.avaliacoes_trocadas ? ` (${r.avaliacoes_trocadas} formulários da rodada passaram para a versão revisada)` : ''}. O que já foi usado continua com a versão anterior.`)
    } catch (e) { onErro((e as Error).message) } finally { setSalvando(false) }
  }

  const porTipo = (t: Mudanca['tipo']) => mudancas?.filter((m) => m.tipo === t).length ?? 0
  return (
    <section className="card">
      <h2>Revisar e concluir · v{revisao.versao} de {TIPO_RODADA[tipo]}</h2>
      {!mudancas ? <p className="muted">Comparando com a versão vigente…</p> : (
        <>
          <div className="linha" style={{ gap: 8 }}>
            {(['alterada', 'nova', 'removida', 'reativada'] as const).map((t) => <span key={t} className={`pill ${ROTULO_MUD[t][1]}`}>{ROTULO_MUD[t][0]}: {porTipo(t)}</span>)}
          </div>
          {mudancas.length === 0 ? <div className="aviso neutro">Nenhuma pergunta mudou em relação à versão vigente.</div> : (
            <div className="tabela-box"><table>
              <thead><tr><th>Bloco</th><th>Mudança</th><th>Pergunta</th></tr></thead>
              <tbody>{mudancas.map((m, i) => (
                <tr key={i}>
                  <td>{m.bloco}</td>
                  <td><span className={`pill ${ROTULO_MUD[m.tipo][1]}`}>{ROTULO_MUD[m.tipo][0]}</span></td>
                  <td>{m.antes && <div className="muted" style={{ textDecoration: 'line-through' }}>{m.antes}</div>}<div>{m.depois}</div>{m.detalhe && <div className="muted">{m.detalhe}</div>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      )}

      <label className="campo" style={{ maxWidth: 520 }}>A partir de qual rodada a revisão vale?
        <select value={alvo} onChange={(e) => setAlvo(e.target.value)}>
          {naoAbertas.map((r) => <option key={r.id} value={r.id}>{r.nome} ({r.status === 'aberta' ? 'aberta, ainda sem respostas' : 'ainda não aberta'})</option>)}
          <option value="">Próxima rodada que for criada</option>
        </select>
      </label>
      <div className="aviso neutro">
        {jaUsadas.length ? <>Continuam com a versão atual, sem nenhuma mudança: <strong>{jaUsadas.map((r) => r.nome).join(', ')}</strong>. </> : null}
        Só recebem a revisão rodadas ainda não abertas ou abertas sem nenhuma resposta; nessas, os formulários gerados passam para a versão revisada. {alvo ? 'Rodadas ainda não abertas de anos anteriores à escolhida ficam com a versão atual.' : 'As rodadas ainda não abertas também passam a usar a revisão.'}
      </div>
      <div className="linha"><button className="primario" disabled={salvando || !mudancas} onClick={concluir}>{salvando ? 'Concluindo…' : 'Concluir revisão'}</button></div>
    </section>
  )
}

function NovaPergunta({ escalaPadrao, onCriar }: { escalaPadrao: boolean; onCriar: (t: string, tipo: Pergunta['tipo']) => void }) {
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<Pergunta['tipo']>(escalaPadrao ? 'escala' : 'aberta')
  return (
    <form className="linha" onSubmit={(e) => { e.preventDefault(); onCriar(texto, tipo); setTexto('') }} style={{ borderTop: '1px dashed var(--borda-forte)', paddingTop: 10 }}>
      <input aria-label="Nova pergunta" placeholder="Nova pergunta" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ flex: '1 1 320px' }} />
      <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as Pergunta['tipo'])}>
        <option value="escala">Escala (A desenvolver a Consolidado)</option>
        <option value="aberta">Texto</option>
        <option value="sim_nao">Sim/Não</option>
      </select>
      <button className="pequeno">+ Incluir</button>
    </form>
  )
}

