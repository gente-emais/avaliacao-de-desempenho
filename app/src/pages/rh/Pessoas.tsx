import { useEffect, useMemo, useState } from 'react'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { useNavigate } from 'react-router-dom'
import { supabase, rpc, PESSOA_COLS, type Pessoa } from '../../lib/supabase'
import FormColaborador from '../../components/FormColaborador'
import HistoricoRespostas from '../../components/HistoricoRespostas'
import { data as dataBr } from '../../lib/format'
import { useAuth } from '../../lib/auth'

type PessoaLista = Pessoa & { user_id: string | null }
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')

export default function Pessoas() {
  const { ehAdmin } = useAuth()
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)
  const [base, setBase] = useState<PessoaLista[]>([])
  const [perfis, setPerfis] = useState<{ id: number; nome: string }[]>([])
  const [busca, setBusca] = useState('')
  const [fArea, setFArea] = useState('')
  const [fPerfil, setFPerfil] = useState('')
  const [fGestor, setFGestor] = useState('')
  const [fSit, setFSit] = useState<'ativos' | 'inativos' | 'todos'>('ativos')
  const [fKpi, setFKpi] = useState<'' | 'semLogin' | 'semGestor' | 'semPerfil' | 'emailRepetido'>('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [editar, setEditar] = useState<PessoaLista | 'novo' | null>(null)
  const [historico, setHistorico] = useState<{ id: string; nome: string; linhas: { ano: number; rodada: string; faixa: string | null; nota: number | null }[] } | null>(null)
  const navigate = useNavigate()

  async function carregarBase() {
    const { data, error } = await supabase.from('pessoas').select(`${PESSOA_COLS}, user_id`).order('nome')
    if (error) setMsg({ t: 'Não foi possível carregar a base: ' + error.message, c: 'erro' })
    setBase((data as unknown as PessoaLista[]) ?? [])
  }
  useEffect(() => {
    carregarBase()
    supabase.from('perfis').select('id, nome').order('ordem').then(({ data }) => setPerfis((data as { id: number; nome: string }[]) ?? []))
  }, [])

  async function criarLogins() {
    setMsg({ t: 'Criando logins…', c: 'info' })
    const { data, error } = await supabase.functions.invoke('provisionar-acessos', { body: {} })
    if (error) return setMsg({ t: 'Não foi possível criar os logins agora.', c: 'erro' })
    const r = data as { criados: number; falhas: number }
    setMsg({ t: `${r.criados} logins criados${r.falhas ? `, ${r.falhas} com falha` : ''}. Cada pessoa cria a senha em Primeiro acesso, na tela de entrada, com o código que chega no e-mail.`, c: 'ok' })
    carregarBase()
  }

  const porId = useMemo(() => new Map(base.map((p) => [p.id, p])), [base])
  const lideradosDe = useMemo(() => { const m: Record<string, number> = {}; base.forEach((p) => { if (p.ativo && p.gestor_id) m[p.gestor_id] = (m[p.gestor_id] ?? 0) + 1 }); return m }, [base])
  const perfilNome = (id: number | null) => perfis.find((x) => x.id === id)?.nome
  const ativos = base.filter((p) => p.ativo)
  const semLogin = (p: PessoaLista) => !p.user_id && !p.acesso_assistido
  // E-mail repetido entre pessoas ativas: o código de acesso não é enviado para nenhuma delas.
  const contaEmail = new Map<string, number>()
  ativos.forEach((p) => { if (p.email && !p.email_ficticio) contaEmail.set(p.email.toLowerCase(), (contaEmail.get(p.email.toLowerCase()) ?? 0) + 1) })
  const emailRepetido = (p: PessoaLista) => p.ativo && !!p.email && !p.email_ficticio && (contaEmail.get(p.email.toLowerCase()) ?? 0) > 1
  const kpis = { emailRepetido: ativos.filter(emailRepetido).length, ativos: ativos.length, semLogin: ativos.filter(semLogin).length, semGestor: ativos.filter((p) => !p.gestor_id).length, semPerfil: ativos.filter((p) => !p.perfil_id).length }
  const areas = [...new Set(base.map((p) => p.area).filter(Boolean))].sort() as string[]
  const gestoresLista = Object.keys(lideradosDe).map((id) => porId.get(id)).filter(Boolean).sort((a, b) => a!.nome.localeCompare(b!.nome)) as PessoaLista[]
  const filtrada = useMemo(() => {
    const b = normal(busca)
    return base.filter((p) => (fSit === 'todos' || (fSit === 'ativos') === p.ativo)
      && (!fArea || p.area === fArea) && (!fPerfil || String(p.perfil_id) === fPerfil) && (!fGestor || p.gestor_id === fGestor)
      && (fKpi !== 'semLogin' || semLogin(p)) && (fKpi !== 'semGestor' || !p.gestor_id) && (fKpi !== 'semPerfil' || !p.perfil_id) && (fKpi !== 'emailRepetido' || emailRepetido(p))
      && (!b || normal(`${p.nome} ${p.email ?? ''} ${p.cargo ?? ''} ${p.cpf_mascarado}`).includes(b)))
  }, [base, busca, fArea, fPerfil, fGestor, fSit, fKpi])
  const todosMarcados = filtrada.length > 0 && filtrada.every((p) => sel.has(p.id))
  const pag = usePagina(filtrada, [busca, fArea, fPerfil, fGestor, fSit, fKpi])
  const marcar = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function emMassa(campo: 'gestor_id' | 'perfil_id' | 'ativo', valor: string | number | boolean | null) {
    const ids = [...sel]
    if (!ids.length) return
    if (campo === 'ativo' && !window.confirm(`Inativar ${ids.length} pessoa(s)? Elas saem das próximas rodadas.`)) return
    if (campo === 'gestor_id' && ids.includes(String(valor))) return setMsg({ t: 'Uma pessoa não pode ser gestora de si mesma.', c: 'erro' })
    const { error } = await supabase.from('pessoas').update({ [campo]: valor }).in('id', ids)
    if (error) return setMsg({ t: error.message, c: 'erro' })
    let rodadas = 0
    if (campo !== 'ativo') for (const id of ids) { try { const r = await rpc<{ rodadas: number }>('atualizar_participante', { p_pessoa: id }); rodadas += r.rodadas } catch { /* segue */ } }
    setMsg({ t: `${ids.length} pessoa(s) atualizadas.${rodadas ? ' Rodadas abertas ajustadas.' : ''}`, c: 'ok' })
    setSel(new Set()); carregarBase()
  }
  async function inativarUm(p: PessoaLista) {
    if (!window.confirm(`Inativar ${p.nome}? A pessoa sai das próximas rodadas.`)) return
    const { error } = await supabase.from('pessoas').update({ ativo: false }).eq('id', p.id)
    setMsg(error ? { t: error.message, c: 'erro' } : { t: `${p.nome} inativado(a).`, c: 'ok' }); carregarBase()
  }
  async function verHistorico(p: PessoaLista) {
    // a nota em número só vem pela função do RH administrador
    const data = await rpc<{ rodada_id: string; faixa_nome: string | null; nota_final: number | null }[]>('resultados_com_nota', { p_pessoa: p.id }).catch(() => [])
    const { data: rs } = data.length ? await supabase.from('rodadas').select('id, nome, ano').in('id', data.map((x) => x.rodada_id)) : { data: [] }
    const rMap = Object.fromEntries(((rs as { id: string; nome: string; ano: number }[]) ?? []).map((x) => [x.id, x]))
    const l = data.filter((x) => rMap[x.rodada_id])
      .map((x) => ({ ano: rMap[x.rodada_id].ano, rodada: rMap[x.rodada_id].nome, faixa: x.faixa_nome, nota: x.nota_final })).sort((a, b) => b.ano - a.ano)
    setHistorico({ id: p.id, nome: p.nome, linhas: l })
  }
  function exportarBase() {
    const csv = [['Nome', 'E-mail', 'CPF', 'Cargo', 'Área', 'Perfil', 'Gestor', 'Gestor secundário', 'Papel', 'Ativo', 'Login'],
      ...filtrada.map((p) => [p.nome, p.email ?? '', p.cpf_mascarado, p.cargo ?? '', p.area ?? '', perfilNome(p.perfil_id) ?? '', porId.get(p.gestor_id ?? '')?.nome ?? '', porId.get(p.gestor_secundario_id ?? '')?.nome ?? '', p.papel, p.ativo ? 'Sim' : 'Não', p.user_id ? 'Sim' : 'Não'])]
    const blob = new Blob(['\ufeff' + csv.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'base_colaboradores.csv'; a.click()
  }



  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">Visão Gente e Gestão</div><h1>Base de colaboradores</h1></div>
        {ehAdmin && (
          <div className="linha">
            <button onClick={criarLogins}>Criar logins pendentes</button>
            <button className="primario" onClick={() => { setEditar('novo'); window.scrollTo({ top: 0 }) }}>+ Adicionar colaborador</button>
          </div>
        )}
      </div>
      {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}

      {editar && (
        <FormColaborador pessoa={editar === 'novo' ? null : editar} pessoas={base} perfis={perfis}
          onFechar={() => setEditar(null)} onErro={(t) => setMsg({ t, c: 'erro' })}
          onSalvo={(t) => { setMsg({ t, c: 'ok' }); setEditar(null); carregarBase() }} />
      )}

      <div className="grade" style={{ ['--min' as string]: '180px' }}>
        {([['', 'Ativos', kpis.ativos], ['semLogin', 'Sem login', kpis.semLogin], ['semGestor', 'Sem gestor', kpis.semGestor], ['semPerfil', 'Sem perfil de avaliação', kpis.semPerfil], ...(kpis.emailRepetido ? [['emailRepetido', 'E-mail repetido', kpis.emailRepetido] as const] : [])] as const).map(([k, t, n]) => (
          <button key={t} className="kpi-filtro" aria-pressed={fKpi === k && (k !== '' || fSit === 'ativos')} onClick={() => { setFKpi(k); setFSit('ativos') }}>
            <span className="muted">{t}</span><b>{n}</b>
          </button>
        ))}
      </div>

      <section className="card" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', padding: '16px 20px' }}>
        <label className="campo" style={{ flex: '3 1 260px', fontWeight: 400 }}>Buscar<input type="search" placeholder="Nome, e-mail, CPF ou cargo" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
        <label className="campo" style={{ flex: '1 1 140px', fontWeight: 400 }}>Área<select value={fArea} onChange={(e) => setFArea(e.target.value)}><option value="">Todas</option>{areas.map((a) => <option key={a}>{a}</option>)}</select></label>
        <label className="campo" style={{ flex: '1 1 140px', fontWeight: 400 }}>Perfil<select value={fPerfil} onChange={(e) => setFPerfil(e.target.value)}><option value="">Todos</option>{perfis.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
        <label className="campo" style={{ flex: '1 1 160px', fontWeight: 400 }}>Gestor<select value={fGestor} onChange={(e) => setFGestor(e.target.value)}><option value="">Todos</option>{gestoresLista.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select></label>
        <label className="campo" style={{ flex: '1 1 120px', fontWeight: 400 }}>Situação<select value={fSit} onChange={(e) => setFSit(e.target.value as typeof fSit)}><option value="ativos">Ativos</option><option value="inativos">Inativos</option><option value="todos">Todos</option></select></label>
        <button onClick={exportarBase}>Exportar</button>
      </section>

      {ehAdmin && sel.size > 0 && (
        <div className="barra-massa">
          <strong>{sel.size} selecionado(s)</strong>
          <select aria-label="Trocar gestor" defaultValue="" onChange={(e) => { if (e.target.value) emMassa('gestor_id', e.target.value); e.target.value = '' }}>
            <option value="" disabled>Trocar gestor…</option>
            {ativos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
          <select aria-label="Trocar perfil" defaultValue="" onChange={(e) => { if (e.target.value) emMassa('perfil_id', Number(e.target.value)); e.target.value = '' }}>
            <option value="" disabled>Trocar perfil…</option>
            {perfis.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
          <button onClick={() => emMassa('ativo', false)}>Inativar</button>
          <button onClick={() => setSel(new Set())}>Limpar seleção</button>
        </div>
      )}

      <section className="card" style={{ padding: 8 }}>
        <div className="tabela-box" style={{ overflow: 'visible' }}><table className="tabela-base">
          <thead><tr>
            {ehAdmin && <th style={{ width: 36 }}><input type="checkbox" aria-label={`Marcar todos os ${filtrada.length} do filtro`} title={`Marcar todos os ${filtrada.length} do filtro`} checked={todosMarcados} onChange={() => setSel(todosMarcados ? new Set() : new Set(filtrada.map((p) => p.id)))} style={{ minHeight: 0, width: 18, height: 18 }} /></th>}
            <th>Colaborador</th><th>Gestores</th><th>Cargo e área</th><th>Perfil (nível)</th><th>Marcadores</th>{ehAdmin && <th></th>}
          </tr></thead>
          <tbody>{pag.fatia.map((p) => (
            <tr key={p.id} style={{ opacity: p.ativo ? 1 : 0.6 }}>
              {ehAdmin && <td><input type="checkbox" aria-label={`Marcar ${p.nome}`} checked={sel.has(p.id)} onChange={() => marcar(p.id)} style={{ minHeight: 0, width: 18, height: 18 }} /></td>}
              <td>{ehAdmin ? <button className="link-nome" onClick={() => { setEditar(p); window.scrollTo({ top: 0 }) }}>{p.nome}</button> : <strong>{p.nome}</strong>}
                <div className="muted">{p.acesso_assistido ? 'sem e-mail · preenchimento assistido' : p.email ?? 'sem e-mail'}</div>
                <div className="muted">Admissão: {p.data_admissao ? p.data_admissao.split('-').reverse().join('/') : '—'}</div></td>
              <td>{p.gestor_id ? <div>{porId.get(p.gestor_id)?.nome ?? '—'}</div> : <span className="marcador m-alerta">Sem gestor</span>}
                {p.gestor_secundario_id && <div className="muted">2º: {porId.get(p.gestor_secundario_id)?.nome ?? '—'}</div>}</td>
              <td>{p.cargo ?? '—'}<div className="muted">{p.area ?? ''}</div></td>
              <td>{perfilNome(p.perfil_id) ?? <span className="marcador m-alerta">Sem perfil</span>}</td>
              <td className="marcadores">
                {p.gestor_id && <span className="marcador m-lid">Liderado</span>}
                {lideradosDe[p.id] > 0 && <span className="marcador m-ges">Gestor · {lideradosDe[p.id]}</span>}
                {p.papel === 'admin_rh' && <span className="marcador m-rh">RH administrador</span>}
                {p.ativo && semLogin(p) && <span className="marcador m-alerta">Sem login</span>}
                {emailRepetido(p) && <span className="marcador m-erro" title="Outra pessoa ativa usa o mesmo e-mail. O código de acesso não é enviado até corrigir.">E-mail repetido</span>}
                {!p.ativo && <span className="pill neutro">Inativo</span>}
              </td>
              {ehAdmin && (
                <td style={{ textAlign: 'right', width: 1 }}>
                  <details className="acoes-menu">
                    <summary>Ações ▾</summary>
                    <div>
                      <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; setEditar(p); window.scrollTo({ top: 0 }) }}>Editar cadastro</button>
                      <button onClick={() => navigate(`/rh/acompanhamento?pessoa=${p.id}`)}>Ver avaliações da rodada</button>
                      <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; verHistorico(p) }}>Ver histórico de resultados</button>
                      {p.ativo && <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; inativarUm(p) }}>Inativar</button>}
                    </div>
                  </details>
                </td>
              )}
            </tr>
          ))}</tbody>
        </table></div>
        <div style={{ padding: '8px 12px' }}><Paginacao total={filtrada.length} pagina={pag.pagina} onPagina={pag.setPagina} nome={filtrada.length === 1 ? 'colaborador' : 'colaboradores'} /></div>
        <p className="muted" style={{ padding: '0 12px 8px' }}>{filtrada.length} {filtrada.length === 1 ? 'colaborador' : 'colaboradores'}{ehAdmin ? ' · clique no nome para editar o cadastro' : ''}</p>
      </section>

      {historico && (
        <div className="gaveta-fundo" onClick={() => setHistorico(null)}>
          <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`Histórico de ${historico.nome}`} onClick={(e) => e.stopPropagation()}>
            <div className="linha entre"><h2>Histórico de {historico.nome}</h2><button className="pequeno" onClick={() => setHistorico(null)}>Fechar</button></div>
            {historico.linhas.length === 0 ? <p className="muted">Sem resultados registrados.</p> : (
              <div className="tabela-box"><table>
                <thead><tr><th>Ano</th><th>Rodada</th><th>Classificação</th></tr></thead>
                <tbody>{historico.linhas.map((l, i) => <tr key={i}><td>{l.ano}</td><td>{l.rodada}</td><td>{l.faixa ?? '—'}</td></tr>)}</tbody>
              </table></div>
            )}
            <HistoricoRespostas pessoaId={historico.id} titulo="Respostas das rodadas históricas" />
            <p className="muted">Consultado em {dataBr(new Date().toISOString())}</p>
          </aside>
        </div>
      )}
    </>
  )
}
