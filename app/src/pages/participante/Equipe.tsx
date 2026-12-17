import { useEffect, useState } from 'react'
import Paginacao, { usePagina } from '../../components/Paginacao'
import { Link } from 'react-router-dom'
import { supabase, PESSOA_COLS, type Pessoa, type Grupo, type StatusAvaliacao, type TipoRodada } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { STATUS, iniciais, umAceite } from '../../lib/format'
import AvaliacoesPessoa from '../../components/AvaliacoesPessoa'
import HistoricoRespostas from '../../components/HistoricoRespostas'
import { carregarJornada, type Jornada } from '../../components/JornadaAvd'

interface Av { id: string; grupo: Grupo; status: StatusAvaliacao; avaliado_id: string; avaliador_id: string; rodada: { id: string; nome: string; tipo: TipoRodada; status: string }; aceite: { aceito_em: string } | { aceito_em: string }[] | null }
interface Res { pessoa_id: string; nota_final: number | null; faixa_nome: string | null; rodada: { nome: string } }

const TIPO_CURTO: Record<TipoRodada, string> = { contratacao: 'Contratação', avaliativo: 'Avaliação', feedback: 'Feedback' }

export default function Equipe() {
  const { eu } = useAuth()
  const [time, setTime] = useState<Pessoa[]>([])
  const [avs, setAvs] = useState<Av[]>([])
  const [res, setRes] = useState<Res[]>([])
  // rodadas abertas em que a pessoa está fora por elegibilidade (menos de 6 meses no ano)
  const [jornada, setJornada] = useState<Record<string, Jornada>>({})
  const [fora, setFora] = useState<{ pessoa_id: string; motivo_inelegivel: string | null; rodada: { nome: string; tipo: TipoRodada } }[]>([])
  const [perfis, setPerfis] = useState<Record<number, string>>({})
  const [ver, setVer] = useState<{ rodada: string; pessoa: string; nome: string } | null>(null)
  const [hist, setHist] = useState<{ id: string; nome: string } | null>(null)

  useEffect(() => {
    if (!eu) return
    ;(async () => {
      const { data: p } = await supabase.from('pessoas').select(PESSOA_COLS).eq('gestor_id', eu.id).eq('ativo', true).order('nome')
      const pessoas = (p as Pessoa[]) ?? []
      setTime(pessoas)
      const ids = pessoas.map((x) => x.id)
      if (!ids.length) return
      const [a, r, pf, fe] = await Promise.all([
        supabase.from('avaliacoes').select('id, grupo, status, avaliado_id, avaliador_id, rodada:rodadas!inner(id, nome, tipo, status), aceite:aceites(aceito_em)')
          .in('avaliado_id', ids).eq('rodada.status', 'aberta').neq('status', 'cancelada'),
        supabase.from('resultados').select('pessoa_id, nota_final, faixa_nome, rodada:rodadas(nome)').in('pessoa_id', ids).order('calculado_em', { ascending: false }),
        supabase.from('perfis').select('id, nome'),
        supabase.from('rodada_participantes').select('pessoa_id, motivo_inelegivel, rodada:rodadas!inner(nome, tipo, status)')
          .in('pessoa_id', ids).eq('aprovado', false).eq('rodada.status', 'aberta'),
      ])
      setFora((fe.data as unknown as typeof fora) ?? [])
      setJornada(await carregarJornada(ids))
      setAvs((a.data as unknown as Av[]) ?? [])
      setRes((r.data as unknown as Res[]) ?? [])
      setPerfis(Object.fromEntries(((pf.data as { id: number; nome: string }[]) ?? []).map((x) => [x.id, x.nome])))
    })()
  }, [eu?.id])

  const pagTime = usePagina(time, [time.length])
  return (
    <>
      <div className="cabecalho">
        <div><div className="migalha">Visão do gestor</div><h1>Pessoas da equipe</h1></div>
        <span className="muted">{time.length} liderados · tudo de cada pessoa num cartão</span>
      </div>
      <div className="grade" style={{ ['--min' as string]: '300px' }}>
        {pagTime.fatia.map((p) => {
          const minhas = avs.filter((a) => a.avaliado_id === p.id && a.grupo === 'gestor' && a.avaliador_id === eu?.id)
          const auto = avs.filter((a) => a.avaliado_id === p.id && a.grupo === 'auto')
          const ultimo = res.find((r) => r.pessoa_id === p.id)
          const pendente = minhas.find((a) => ['pendente', 'em_andamento'].includes(a.status))
          return (
            <article className="card" key={p.id}>
              <div className="linha">
                <div className="avatar">{iniciais(p.nome)}</div>
                <div><strong>{p.nome}</strong><div className="muted">{p.cargo ?? '—'}</div></div>
              </div>
              <div className="linha">
                {p.perfil_id && <span className="pill roxo">{perfis[p.perfil_id]}</span>}
                {p.acesso_assistido && <span className="pill pend">Você preenche por ele</span>}
              </div>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 12px', fontSize: 13 }}>
                {minhas.map((a) => (
                  <Linha key={a.id} k={TIPO_CURTO[a.rodada.tipo]}
                    v={a.rodada.tipo === 'contratacao' && a.status === 'concluida' ? (umAceite(a.aceite) ? 'Ciente' : 'Sem aceite') : STATUS[a.status].rotulo}
                    c={a.rodada.tipo === 'contratacao' && a.status === 'concluida' && !umAceite(a.aceite) ? 'pend' : STATUS[a.status].classe} />
                ))}
                {auto.map((a) => <Linha key={a.id} k={a.rodada.tipo === 'feedback' ? 'Resposta ao feedback' : 'Autoavaliação'} v={STATUS[a.status].rotulo} c={STATUS[a.status].classe} />)}
                {fora.filter((f) => f.pessoa_id === p.id).map((f) => (
                  <Linha key={f.rodada.nome} k={TIPO_CURTO[f.rodada.tipo]} v="Não elegível nesta rodada" c="neutro" t={f.motivo_inelegivel ?? undefined} />
                ))}
                {jornada[p.id]?.ultimo_feedback_ano != null && (
                  <Linha k={`PDI ${jornada[p.id].pdi_ano}`} v={jornada[p.id].objetivos_pdi ? `Montado (${jornada[p.id].objetivos_pdi})` : 'Recomendado'} c={jornada[p.id].objetivos_pdi ? 'ok' : 'pend'}
                    t={jornada[p.id].objetivos_pdi ? undefined : `Opcional: a partir do feedback de ${jornada[p.id].ultimo_feedback_ano}`} />
                )}
                {ultimo && <Linha k="Último resultado" v={ultimo.faixa_nome ?? '—'} c="neutro" />}
                {!minhas.length && !auto.length && !ultimo && !fora.some((f) => f.pessoa_id === p.id) && <Linha k="Rodadas" v="Nenhuma aberta" c="neutro" />}
              </dl>
              <Link className="botao acao-equipe" to={`/gestor/diario?pessoa=${p.id}`}>Diário de bordo</Link>
              <Link className="botao acao-equipe" to={`/pdi?pessoa=${p.id}`}>PDI</Link>
              <button className="acao-equipe" onClick={() => setHist({ id: p.id, nome: p.nome })}>Histórico de avaliações</button>
              {[...new Map(avs.filter((a) => a.avaliado_id === p.id).map((a) => [a.rodada.id, a.rodada])).values()].map((ro) => (
                <button key={ro.id} className="acao-equipe" onClick={() => setVer({ rodada: ro.id, pessoa: p.id, nome: p.nome })}>Quem avalia · {ro.nome}</button>
              ))}
              {pendente
                ? <Link className="botao primario acao-equipe" to={`/avaliacao/${pendente.id}`}>{pendente.status === 'pendente' ? 'Começar' : 'Continuar'}</Link>
                : <Link className="botao acao-equipe" to="/one-a-one">Abrir One a One</Link>}
            </article>
          )
        })}
      </div>
      <Paginacao total={time.length} pagina={pagTime.pagina} onPagina={pagTime.setPagina} nome="pessoas" />
      {hist && (
        <div className="gaveta-fundo" onClick={() => setHist(null)}>
          <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`Histórico de ${hist.nome}`} onClick={(e) => e.stopPropagation()}>
            <div className="linha entre"><h2>Histórico de {hist.nome}</h2><button className="pequeno" onClick={() => setHist(null)}>Fechar</button></div>
            <HistoricoRespostas pessoaId={hist.id} titulo="Rodadas anteriores" />
            <p className="muted">Se não aparecer nada, a pessoa não tem rodadas anteriores importadas.</p>
          </aside>
        </div>
      )}
      {ver && <AvaliacoesPessoa rodadaId={ver.rodada} pessoaId={ver.pessoa} nome={ver.nome} podeAgir={false} onFechar={() => setVer(null)} />}
    </>
  )
}

function Linha({ k, v, c, t }: { k: string; v: string; c: string; t?: string }) {
  return (<><dt className="muted">{k}</dt><dd style={{ margin: 0, textAlign: 'right' }}><span className={`pill ${c}`} title={t}>{v}</span>{t && <div className="muted" style={{ fontSize: 11 }}>{t}</div>}</dd></>)
}
