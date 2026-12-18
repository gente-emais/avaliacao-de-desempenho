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
const ORDEM_TIPO: Record<TipoRodada, number> = { contratacao: 1, avaliativo: 2, feedback: 3 }
const ORDEM_LINHA: Record<TipoRodada, number> = { contratacao: 1, avaliativo: 3, feedback: 4 }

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
          const pendente = [...minhas].sort((a, b) => ORDEM_TIPO[a.rodada.tipo] - ORDEM_TIPO[b.rodada.tipo]).find((a) => ['pendente', 'em_andamento'].includes(a.status))
          const foraDela = fora.filter((f) => f.pessoa_id === p.id)
          // Sempre na mesma ordem: Contratação, Autoavaliação, Avaliação, Feedback, Resposta ao feedback, PDI, Último resultado
          const linhas: { o: number; k: string; v: string; c: string; t?: string }[] = [
            ...minhas.map((a) => ({
              o: ORDEM_LINHA[a.rodada.tipo], k: TIPO_CURTO[a.rodada.tipo],
              v: a.rodada.tipo === 'contratacao' && a.status === 'concluida' ? (umAceite(a.aceite) ? 'Ciente' : 'Sem aceite') : STATUS[a.status].rotulo,
              c: a.rodada.tipo === 'contratacao' && a.status === 'concluida' && !umAceite(a.aceite) ? 'pend' : STATUS[a.status].classe,
            })),
            ...auto.map((a) => ({ o: a.rodada.tipo === 'feedback' ? 5 : 2, k: a.rodada.tipo === 'feedback' ? 'Resposta ao feedback' : 'Autoavaliação', v: STATUS[a.status].rotulo, c: STATUS[a.status].classe })),
            ...foraDela.map((f) => ({ o: ORDEM_LINHA[f.rodada.tipo], k: TIPO_CURTO[f.rodada.tipo], v: 'Não elegível', c: 'neutro', t: f.motivo_inelegivel ?? undefined })),
          ]
          const j = jornada[p.id]
          if (j?.ultimo_feedback_ano != null) linhas.push({ o: 6, k: `PDI ${j.pdi_ano}`, v: j.objetivos_pdi ? `Montado (${j.objetivos_pdi})` : 'Recomendado', c: j.objetivos_pdi ? 'ok' : 'pend', t: j.objetivos_pdi ? undefined : `Opcional, a partir do feedback de ${j.ultimo_feedback_ano}` })
          if (ultimo) linhas.push({ o: 7, k: 'Último resultado', v: ultimo.faixa_nome ?? '—', c: 'neutro' })
          if (!linhas.length) linhas.push({ o: 8, k: 'Rodadas', v: 'Nenhuma aberta', c: 'neutro' })
          linhas.sort((a, b) => a.o - b.o)
          const rodadas = [...new Map(avs.filter((a) => a.avaliado_id === p.id).map((a) => [a.rodada.id, a.rodada])).values()]
            .sort((a, b) => ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo])
          return (
            <article className="card equipe-card" key={p.id}>
              <div className="equipe-topo">
                <div className="avatar">{iniciais(p.nome)}</div>
                <div className="equipe-quem">
                  <strong className="equipe-nome" title={p.nome}>{p.nome}</strong>
                  <span className="muted equipe-cargo" title={p.cargo ?? undefined}>{p.cargo ?? '—'}</span>
                </div>
              </div>
              <div className="linha equipe-pills">
                {p.perfil_id && <span className="pill roxo">{perfis[p.perfil_id]}</span>}
                {p.acesso_assistido && <span className="pill pend">Você preenche por ele</span>}
              </div>
              <dl className="equipe-status">
                {linhas.map((l, i) => <Linha key={i} k={l.k} v={l.v} c={l.c} t={l.t} />)}
              </dl>
              <div className="equipe-acoes">
                <Link className="botao" to={`/gestor/diario?pessoa=${p.id}`}>Diário de bordo</Link>
                <Link className="botao" to={`/pdi?pessoa=${p.id}`}>PDI</Link>
                <button type="button" onClick={() => setHist({ id: p.id, nome: p.nome })}>Histórico</button>
                <Link className="botao" to="/one-a-one">One a One</Link>
                {rodadas.map((ro, i) => (
                  <button type="button" key={ro.id} className={rodadas.length % 2 === 1 && i === rodadas.length - 1 ? 'largo' : undefined} title={`Quem avalia: ${ro.nome}`} onClick={() => setVer({ rodada: ro.id, pessoa: p.id, nome: p.nome })}>Quem avalia: {TIPO_CURTO[ro.tipo]}</button>
                ))}
                {pendente
                  ? <Link className="botao primario largo" to={`/avaliacao/${pendente.id}`}>{pendente.status === 'pendente' ? 'Começar' : 'Continuar'}: {TIPO_CURTO[pendente.rodada.tipo]}</Link>
                  : <span className="largo muted equipe-sem-pendencia">Sem formulário pendente seu</span>}
              </div>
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
  return (<><dt className="muted">{k}</dt><dd><span className={`pill ${c}`} title={t}>{v}</span>{t && <div className="muted equipe-dica">{t}</div>}</dd></>)
}
