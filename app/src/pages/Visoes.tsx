import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { iniciais, primeiroNome } from '../lib/format'
import { INICIO_VISAO, NOME_VISAO, guardarVisao, opcoesVisao, type Visao } from '../lib/visao'

// Tela intermediária: a pessoa escolhe por qual visão quer entrar. Só aparecem as visões do acesso dela.
const DESCRICAO: Record<Visao, string> = {
  colaborador: 'Suas avaliações, diário de bordo, resultado, PDI e One a One com seu gestor.',
  gestor: 'Avaliar e acompanhar sua equipe: avaliações, revisões, aceites, PDI e One a One.',
  rh: 'Painel da empresa, rodadas, status das avaliações, base de colaboradores e configuração.',
}
const PENDENTE = ['pendente', 'em_andamento']

function Icone({ v }: { v: Visao }) {
  const p = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (v === 'colaborador') return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></svg>
  if (v === 'gestor') return <svg {...p}><circle cx="9" cy="8" r="3.5" /><circle cx="17" cy="9" r="2.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M15.5 14.2c3.3-.6 6 1.6 6 5" /></svg>
  return <svg {...p}><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></svg>
}

export default function Visoes() {
  const { eu, ehRh, temEquipe, sair } = useAuth()
  const nav = useNavigate()
  const opcoes = opcoesVisao(temEquipe, ehRh)
  const [info, setInfo] = useState<Partial<Record<Visao, string>>>({})

  useEffect(() => {
    if (!eu || opcoes.length < 2) return
    ;(async () => {
      const base = () => supabase.from('avaliacoes').select('id, grupo, status, avaliador:pessoas!avaliacoes_avaliador_id_fkey(gestor_id), rodada:rodadas!inner(status)').eq('rodada.status', 'aberta')
      const [minhas, revisoes] = await Promise.all([
        base().eq('avaliador_id', eu.id).in('status', PENDENTE),
        temEquipe ? base().eq('grupo', 'gestor').eq('status', 'enviada').neq('avaliador_id', eu.id) : Promise.resolve({ data: [] }),
      ])
      const m = (minhas.data as unknown as { grupo: string }[]) ?? []
      const rev = ((revisoes.data as unknown as { avaliador: { gestor_id: string | null } | null }[]) ?? []).filter((r) => r.avaliador?.gestor_id === eu.id).length
      const txt = (n: number) => (n ? `${n} ${n === 1 ? 'pendente' : 'pendentes'}` : 'Em dia')
      const novo: Partial<Record<Visao, string>> = { colaborador: txt(m.filter((x) => x.grupo !== 'gestor').length) }
      if (temEquipe) novo.gestor = txt(m.filter((x) => x.grupo === 'gestor').length + rev)
      if (ehRh) {
        const { data } = await supabase.from('avaliacoes').select('status, rodada:rodadas!inner(status)').eq('rodada.status', 'aberta').neq('status', 'cancelada')
        const todas = (data as unknown as { status: string }[]) ?? []
        const feitas = todas.filter((x) => !PENDENTE.includes(x.status)).length
        novo.rh = todas.length ? `${Math.round((feitas / todas.length) * 100)}% concluído` : 'Sem rodada aberta'
      }
      setInfo(novo)
    })()
  }, [eu?.id, temEquipe, ehRh])

  if (opcoes.length < 2) return <Navigate to="/" replace />

  function entrar(v: Visao) { guardarVisao(v); nav(INICIO_VISAO[v]) }
  const hora = new Date().getHours()
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'

  return (
    <div className="pagina-visoes">
      <header className="topo">
        <span className="topo-marca"><img src={`${import.meta.env.BASE_URL}logo-emais.png`} alt="Emais" /><span>Avaliação de Desempenho</span></span>
        <div className="topo-usuario">
          <span className="avatar-topo" aria-hidden="true">{iniciais(eu?.nome ?? '')}</span>
          <span className="topo-nome"><strong>{eu?.nome}</strong></span>
          <button type="button" className="pequeno" onClick={() => { guardarVisao(null); sair() }}>Sair</button>
        </div>
      </header>
      <main className="visoes">
        <div className="visoes-titulo">
          <h1>{saudacao}, {primeiroNome(eu?.nome ?? '')}</h1>
          <p>Por onde você quer entrar? Dá para trocar depois pela barra do topo, sem sair.</p>
        </div>
        <div className="visoes-opcoes">
          {opcoes.map((v) => (
            <button key={v} type="button" className={`visao-card visao-${v}`} onClick={() => entrar(v)}>
              <span className="visao-faixa" aria-hidden="true" />
              <span className="visao-topo">
                <span className="visao-icone"><Icone v={v} /></span>
                {info[v] && <span className={`visao-info${/pendente/.test(info[v]!) ? ' pend' : ''}`}>{info[v]}</span>}
              </span>
              <strong>Visão {v === 'rh' ? NOME_VISAO[v] : `do ${NOME_VISAO[v].toLowerCase()}`}</strong>
              <span className="visao-desc">{DESCRICAO[v]}</span>
              <span className="visao-ir">Entrar →</span>
            </button>
          ))}
        </div>
      </main>
    </div>
  )
}
