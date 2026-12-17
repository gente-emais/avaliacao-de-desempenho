import { useEffect, useMemo, useState } from 'react'
import { supabase, rpc, PESSOA_COLS, type Pessoa } from '../../lib/supabase'
import { baixarCsv } from '../../lib/format'
import { useAuth } from '../../lib/auth'

// Organograma: quem está abaixo de quem, a partir do gestor de cada pessoa na Base de colaboradores.
// É essa ligação que define o time de cada gestor nas rodadas (quem avalia quem, Pessoas da equipe, painéis).
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function Organograma() {
  const { ehAdmin } = useAuth()
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [carregando, setCarregando] = useState(true)
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<Pessoa | null>(null)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)

  async function carregar() {
    const { data } = await supabase.from('pessoas').select(PESSOA_COLS).eq('ativo', true).order('nome').limit(5000)
    setPessoas((data as Pessoa[]) ?? [])
    setCarregando(false)
  }
  useEffect(() => { carregar() }, [])

  const porId = useMemo(() => new Map(pessoas.map((p) => [p.id, p])), [pessoas])
  const filhos = useMemo(() => {
    const m = new Map<string, Pessoa[]>()
    pessoas.forEach((p) => { if (p.gestor_id && porId.has(p.gestor_id) && p.gestor_id !== p.id) m.set(p.gestor_id, [...(m.get(p.gestor_id) ?? []), p]) })
    return m
  }, [pessoas, porId])
  // Topo: quem não tem gestor ativo na base
  const raizes = useMemo(() => pessoas.filter((p) => !p.gestor_id || !porId.has(p.gestor_id) || p.gestor_id === p.id), [pessoas, porId])
  const total = useMemo(() => {
    const m = new Map<string, number>()
    const conta = (id: string, visto: Set<string>): number => {
      if (m.has(id)) return m.get(id)!
      if (visto.has(id)) return 0
      visto.add(id)
      const n = (filhos.get(id) ?? []).reduce((s, f) => s + 1 + conta(f.id, visto), 0)
      m.set(id, n); return n
    }
    pessoas.forEach((p) => conta(p.id, new Set()))
    return m
  }, [pessoas, filhos])
  const gestores = pessoas.filter((p) => filhos.has(p.id)).length
  const semGestor = pessoas.filter((p) => !p.gestor_id).length

  // Busca: mostra quem bate e o caminho até o topo
  const visiveis = useMemo(() => {
    const b = norm(busca.trim())
    if (!b) return null
    const s = new Set<string>()
    pessoas.filter((p) => norm(`${p.nome} ${p.cargo ?? ''} ${p.area ?? ''}`).includes(b)).forEach((p) => {
      let x: Pessoa | undefined = p; const visto = new Set<string>()
      while (x && !visto.has(x.id)) { visto.add(x.id); s.add(x.id); x = x.gestor_id ? porId.get(x.gestor_id) : undefined }
    })
    return s
  }, [busca, pessoas, porId])
  const aberto = (id: string) => (visiveis ? visiveis.has(id) : abertos.has(id))
  const alternar = (id: string) => setAbertos((a) => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n })

  function exportar() {
    const linhas: (string | number | null)[][] = [['Nível', 'Colaborador', 'Cargo', 'Área', 'Gestor', 'Liderados diretos', 'Total abaixo']]
    const andar = (p: Pessoa, nivel: number, visto: Set<string>) => {
      if (visto.has(p.id)) return; visto.add(p.id)
      linhas.push([nivel, p.nome, p.cargo, p.area, p.gestor_id ? porId.get(p.gestor_id)?.nome ?? '' : '', filhos.get(p.id)?.length ?? 0, total.get(p.id) ?? 0])
      ;(filhos.get(p.id) ?? []).forEach((f) => andar(f, nivel + 1, visto))
    }
    const visto = new Set<string>()
    raizes.forEach((r) => andar(r, 1, visto))
    baixarCsv('organograma.csv', linhas)
  }

  function No({ p, nivel, visto }: { p: Pessoa; nivel: number; visto: Set<string> }) {
    if (visto.has(p.id)) return null
    const v2 = new Set(visto); v2.add(p.id)
    const fs = (filhos.get(p.id) ?? []).filter((f) => !visiveis || visiveis.has(f.id))
    const temFilhos = (filhos.get(p.id)?.length ?? 0) > 0
    const ab = aberto(p.id)
    const destaque = !!busca.trim() && norm(`${p.nome} ${p.cargo ?? ''} ${p.area ?? ''}`).includes(norm(busca.trim()))
    return (
      <li className="org-no">
        <div className={`org-cartao${destaque ? ' destaque' : ''}${temFilhos ? ' gestor' : ''}`}>
          {temFilhos
            ? <button type="button" className="org-seta" aria-expanded={ab} aria-label={ab ? 'Recolher' : 'Expandir'} onClick={() => alternar(p.id)}>{ab ? '▾' : '▸'}</button>
            : <span className="org-seta vazio" aria-hidden="true">•</span>}
          <div className="org-info">
            <strong>{p.nome}</strong>
            <span className="muted">{[p.cargo, p.area].filter(Boolean).join(' · ')}</span>
          </div>
          {temFilhos && <span className="pill info" title={`${total.get(p.id)} pessoas no total abaixo`}>{filhos.get(p.id)!.length} direto{filhos.get(p.id)!.length > 1 ? 's' : ''} · {total.get(p.id)} no total</span>}
          {ehAdmin && <button type="button" className="pequeno" onClick={() => setEditando(p)}>Trocar gestor</button>}
        </div>
        {temFilhos && ab && fs.length > 0 && (
          <ul className="org-filhos">{fs.map((f) => <No key={f.id} p={f} nivel={nivel + 1} visto={v2} />)}</ul>
        )}
      </li>
    )
  }

  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">Visão Gente e Gestão</div><h1>Organograma</h1>
          <span className="muted">Quem está abaixo de quem. É essa ligação que define o time de cada gestor nas rodadas.</span></div>
        <div className="linha">
          <button onClick={() => setAbertos(new Set(pessoas.filter((p) => filhos.has(p.id)).map((p) => p.id)))}>Expandir tudo</button>
          <button onClick={() => setAbertos(new Set())}>Recolher</button>
          <button onClick={exportar}>Exportar planilha</button>
        </div>
      </div>
      {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}
      {carregando ? <div className="card"><p className="muted">Carregando…</p></div> : <>
        <div className="grade" style={{ ['--min' as string]: '170px' }}>
          <div className="card"><span className="muted">Colaboradores ativos</span><span className="kpi">{pessoas.length}</span></div>
          <div className="card"><span className="muted">Gestores</span><span className="kpi">{gestores}</span><span className="muted">com pelo menos 1 liderado</span></div>
          <div className="card"><span className="muted">Sem gestor</span><span className="kpi">{semGestor}</span><span className="muted">ficam no topo do organograma</span></div>
        </div>
        <section className="card">
          <input type="search" placeholder="Buscar pessoa, cargo ou área" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar no organograma" />
          <ul className="org-arvore">
            {raizes.filter((r) => !visiveis || visiveis.has(r.id)).map((r) => <No key={r.id} p={r} nivel={1} visto={new Set()} />)}
          </ul>
          {visiveis && visiveis.size === 0 && <p className="muted">Ninguém encontrado.</p>}
        </section>
      </>}
      {editando && <TrocarGestor pessoa={editando} pessoas={pessoas} filhos={filhos} onFechar={(ok) => { setEditando(null); if (ok) { setMsg({ t: ok, c: 'ok' }); carregar() } }} />}
    </>
  )
}

function TrocarGestor({ pessoa, pessoas, filhos, onFechar }: { pessoa: Pessoa; pessoas: Pessoa[]; filhos: Map<string, Pessoa[]>; onFechar: (ok?: string) => void }) {
  const [gestor, setGestor] = useState(pessoa.gestor_id ?? '')
  const [busca, setBusca] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  // não pode escolher a própria pessoa nem alguém que está abaixo dela (faria um ciclo)
  const abaixo = useMemo(() => {
    const s = new Set<string>([pessoa.id])
    const pilha = [pessoa.id]
    while (pilha.length) { const id = pilha.pop()!; (filhos.get(id) ?? []).forEach((f) => { if (!s.has(f.id)) { s.add(f.id); pilha.push(f.id) } }) }
    return s
  }, [pessoa.id, filhos])
  const opcoes = pessoas.filter((p) => !abaixo.has(p.id) && (!busca.trim() || norm(`${p.nome} ${p.cargo ?? ''}`).includes(norm(busca.trim())))).slice(0, 200)

  async function salvar() {
    setErro('')
    if ((gestor || null) === (pessoa.gestor_id ?? null)) return onFechar()
    setSalvando(true)
    try {
      const { error } = await supabase.from('pessoas').update({ gestor_id: gestor || null }).eq('id', pessoa.id)
      if (error) return setErro(error.message)
      // rodadas abertas: refaz a foto da pessoa e os formulários com o novo gestor
      let extra = ''
      try {
        const r = await rpc<{ rodadas: number; canceladas: number; criadas: number }>('atualizar_participante', { p_pessoa: pessoa.id })
        if (r.rodadas) extra = ` Rodadas abertas atualizadas: ${r.rodadas} (${r.criadas} formulário(s) para o novo gestor).`
      } catch { /* sem rodada aberta */ }
      const novo = pessoas.find((p) => p.id === gestor)?.nome
      onFechar(`${pessoa.nome} agora está abaixo de ${novo ?? 'ninguém (topo)'}.${extra}`)
    } finally { setSalvando(false) }
  }

  return (
    <div className="gaveta-fundo" onClick={() => onFechar()}>
      <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`Trocar gestor de ${pessoa.nome}`} onClick={(e) => e.stopPropagation()}>
        <div className="linha entre"><div><div className="migalha">Organograma</div><h2>Gestor de {pessoa.nome}</h2></div><button className="pequeno" onClick={() => onFechar()}>Fechar</button></div>
        <p className="muted" style={{ margin: 0 }}>Gestor atual: <strong>{pessoas.find((p) => p.id === pessoa.gestor_id)?.nome ?? 'nenhum'}</strong>. Nas rodadas abertas, a avaliação do gestor passa para o novo gestor; o que já foi enviado continua salvo.</p>
        <input type="search" placeholder="Buscar novo gestor" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar novo gestor" autoFocus />
        <select size={10} value={gestor} onChange={(e) => setGestor(e.target.value)} aria-label="Novo gestor">
          <option value="">Sem gestor (topo do organograma)</option>
          {opcoes.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.cargo ? ` · ${p.cargo}` : ''}</option>)}
        </select>
        {erro && <div className="aviso erro">{erro}</div>}
        <div className="linha"><button className="primario" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button><button onClick={() => onFechar()}>Cancelar</button></div>
      </aside>
    </div>
  )
}
