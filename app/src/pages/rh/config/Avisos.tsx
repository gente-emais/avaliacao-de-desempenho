import { useEffect, useState } from 'react'
import { supabase, rpc } from '../../../lib/supabase'
import Paginacao, { usePagina } from '../../../components/Paginacao'
import { useAuth } from '../../../lib/auth'

interface Config { ativo: boolean; email_teste: string | null; link_site: string; atualizado_em: string }
interface Modelo { tipo: string; nome: string; quando: string; para: string; assunto: string; corpo: string; ativo: boolean; ordem: number }
interface Item { id: number; tipo: string; status: string; erro: string | null; criado_em: string; enviado_em: string | null; nome: string | null; assunto: string | null }
interface Historico { totais: Record<string, number>; itens: Item[] }

const CAMPOS = ['{nome}', '{rodada}', '{etapa}', '{prazo}', '{dias}', '{pendencias}', '{liderados}', '{link}']
const AJUDA: Record<string, string> = {
  '{nome}': 'primeiro nome', '{rodada}': 'nome da rodada', '{etapa}': 'nome da etapa', '{prazo}': 'fim da etapa',
  '{dias}': 'dias que faltam ou que passaram', '{pendencias}': 'lista do que falta fazer', '{liderados}': 'lista da equipe pendente (aviso ao gestor)',
  '{link}': 'endereço do sistema',
}
const SITUACAO: Record<string, [string, string]> = {
  enviado: ['Enviado', 'ok'], pendente: ['Na fila', 'info'], erro: ['Erro', 'erro'], ignorado: ['Não enviado', 'neutro'],
}
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const emailValido = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

// Avisos das rodadas por e-mail: liga/desliga, modo teste, textos e histórico de envios.
export default function Avisos() {
  const { ehAdmin, eu } = useAuth()
  const [cfg, setCfg] = useState<Config | null>(null)
  const [teste, setTeste] = useState('')
  const [modelos, setModelos] = useState<Modelo[]>([])
  const [hist, setHist] = useState<Historico | null>(null)
  const [previa, setPrevia] = useState<{ tipo: string; assunto: string; corpo_html: string } | null>(null)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)

  async function carregar() {
    const [{ data: c }, { data: m }] = await Promise.all([
      supabase.from('avisos_config').select('ativo, email_teste, link_site, atualizado_em').eq('id', true).maybeSingle(),
      supabase.from('modelos_email').select('*').order('ordem'),
    ])
    setCfg(c as Config | null); setTeste((c as Config | null)?.email_teste ?? '')
    setModelos((m as Modelo[]) ?? [])
    rpc<Historico>('avisos_historico', { p_dias: 30 }).then(setHist).catch(() => setHist(null))
  }
  useEffect(() => { carregar() }, [])

  async function salvarConfig(mudanca: Partial<Config>) {
    setMsg(null)
    const { error } = await supabase.from('avisos_config').update({ ...mudanca, atualizado_em: new Date().toISOString(), atualizado_por: eu?.id }).eq('id', true)
    if (error) return setMsg({ t: 'Não foi possível salvar: ' + error.message, c: 'erro' })
    setMsg({ t: 'Configuração salva. Vale a partir do próximo envio (todo dia às 8h).', c: 'ok' })
    carregar()
  }

  function alterar(tipo: string, campo: keyof Modelo, v: string | boolean) {
    setModelos((ms) => ms.map((m) => (m.tipo === tipo ? { ...m, [campo]: v } : m)))
  }

  async function salvarModelo(m: Modelo) {
    setMsg(null)
    const { error } = await supabase.from('modelos_email').update({ assunto: m.assunto, corpo: m.corpo, ativo: m.ativo }).eq('tipo', m.tipo)
    if (error) return setMsg({ t: `"${m.nome}": ${error.message}`, c: 'erro' })
    setMsg({ t: `Texto de "${m.nome}" salvo.`, c: 'ok' })
    carregar()
  }

  async function verPrevia(m: Modelo) {
    try { setPrevia({ tipo: m.tipo, ...(await rpc<{ assunto: string; corpo_html: string }>('previa_aviso', { p_tipo: m.tipo, p_assunto: m.assunto, p_corpo: m.corpo })) }) }
    catch (e) { setMsg({ t: (e as Error).message, c: 'erro' }) }
  }

  const pagHist = usePagina(hist?.itens ?? [], [hist])
  if (!cfg) return <section className="card" style={{ marginTop: 16 }}><p>Carregando…</p></section>
  const modoTeste = !!cfg.email_teste?.trim()
  const situacao = cfg.ativo ? (modoTeste ? ['Ligado em modo teste', 'pend'] : ['Ligado', 'ok']) : (modoTeste ? ['Só modo teste', 'pend'] : ['Desligado', 'neutro'])

  return (
    <>
      <section className="card" style={{ marginTop: 16 }}>
        <div className="linha entre"><h2>Avisos por e-mail</h2><span className={`pill ${situacao[1]}`}>{situacao[0]}</span></div>
        <p className="muted">
          Todo dia às 8h o sistema avisa quem tem tarefa: quando a etapa abre, 7 e 2 dias antes do fim, e 1 e 8 dias depois do prazo
          (com cópia ao gestor). No Operacional Obras o aviso vai para o gestor. Ninguém recebe o mesmo aviso duas vezes.
        </p>
        <div className="grade" style={{ ['--min' as string]: '260px' }}>
          <label className="campo">Envio dos avisos
            <select value={cfg.ativo ? 'sim' : 'nao'} disabled={!ehAdmin} onChange={(e) => salvarConfig({ ativo: e.target.value === 'sim' })}>
              <option value="nao">Desligado</option>
              <option value="sim">Ligado</option>
            </select>
            <small>Deixe desligado até o go-live.</small>
          </label>
          <label className="campo">E-mail de teste
            <input type="email" value={teste} disabled={!ehAdmin} placeholder="ex.: gente@emais.com" onChange={(e) => setTeste(e.target.value)} />
            <small>Preenchido: todos os avisos vão só para este e-mail, com uma faixa dizendo para quem iriam. Funciona mesmo com o envio desligado.</small>
          </label>
        </div>
        {ehAdmin && (
          <div className="linha">
            <button onClick={() => {
              const v = teste.trim()
              if (v && !emailValido(v)) return setMsg({ t: 'E-mail de teste inválido.', c: 'erro' })
              salvarConfig({ email_teste: v || null })
            }}>Salvar e-mail de teste</button>
            {modoTeste && <button onClick={() => { setTeste(''); salvarConfig({ email_teste: null }) }}>Sair do modo teste</button>}
          </div>
        )}
        {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <h2>Textos dos avisos</h2>
        <p className="muted">Campos que você pode usar no assunto e no texto: {CAMPOS.map((c) => <code key={c} title={AJUDA[c]} style={{ marginRight: 6 }}>{c}</code>)}</p>
        {modelos.map((m) => (
          <details key={m.tipo} className="card" style={{ padding: 16, gap: 10 }}>
            <summary style={{ cursor: 'pointer' }}>
              <strong>{m.nome}</strong> <span className={`pill ${m.ativo ? 'ok' : 'neutro'}`} style={{ marginLeft: 8 }}>{m.ativo ? 'Ativo' : 'Desligado'}</span>
              <div className="muted">{m.quando} · Para: {m.para}</div>
            </summary>
            <label className="linha" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={m.ativo} disabled={!ehAdmin} onChange={(e) => alterar(m.tipo, 'ativo', e.target.checked)} style={{ minHeight: 0, width: 18, height: 18 }} />
              Enviar este aviso
            </label>
            <label className="campo">Assunto
              <input value={m.assunto} disabled={!ehAdmin} onChange={(e) => alterar(m.tipo, 'assunto', e.target.value)} />
            </label>
            <label className="campo">Texto
              <textarea rows={9} value={m.corpo} disabled={!ehAdmin} onChange={(e) => alterar(m.tipo, 'corpo', e.target.value)} />
            </label>
            <div className="linha">
              <button onClick={() => verPrevia(m)}>Ver como fica</button>
              {ehAdmin && <button className="primario" onClick={() => salvarModelo(m)}>Salvar texto</button>}
            </div>
            {previa?.tipo === m.tipo && (
              <div className="card" style={{ padding: 12, gap: 6, background: '#f7faf9' }}>
                <div className="muted">Prévia com dados de exemplo</div>
                <strong>{previa.assunto}</strong>
                <iframe title="Prévia do e-mail" sandbox="" srcDoc={previa.corpo_html} style={{ width: '100%', height: 320, border: '1px solid var(--borda)', borderRadius: 8, background: '#fff' }} />
              </div>
            )}
          </details>
        ))}
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="linha entre"><h2>Envios dos últimos 30 dias</h2>
          <div className="linha">{Object.entries(hist?.totais ?? {}).map(([k, v]) => <span key={k} className={`pill ${SITUACAO[k]?.[1] ?? 'neutro'}`}>{SITUACAO[k]?.[0] ?? k}: {v}</span>)}</div>
        </div>
        {!hist?.itens.length ? <p className="muted">Nenhum aviso nos últimos 30 dias.</p> : (
          <div className="tabela-box"><table>
            <thead><tr><th>Criado em</th><th>Aviso</th><th>Para</th><th>Assunto</th><th>Situação</th></tr></thead>
            <tbody>{pagHist.fatia.map((i) => (
              <tr key={i.id}>
                <td>{quando(i.criado_em)}</td>
                <td>{modelos.find((m) => m.tipo === i.tipo)?.nome ?? i.tipo}</td>
                <td>{i.nome ?? '—'}</td>
                <td>{i.assunto ?? '—'}</td>
                <td><span className={`pill ${SITUACAO[i.status]?.[1] ?? 'neutro'}`}>{SITUACAO[i.status]?.[0] ?? i.status}</span>
                  {i.status === 'enviado' && <div className="muted">{quando(i.enviado_em)}</div>}
                  {i.erro && <div className="muted">{i.erro}</div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {hist && <Paginacao total={hist.itens.length} pagina={pagHist.pagina} onPagina={pagHist.setPagina} nome="avisos" />}
      </section>
    </>
  )
}
