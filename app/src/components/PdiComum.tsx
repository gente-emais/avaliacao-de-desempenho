// Peças comuns do PDI: situação (com "Em atraso" calculado), barra de progresso e tabela de tarefas.
import { data } from '../lib/format'

export type StatusPdi = 'nao_iniciado' | 'em_andamento' | 'concluido'
export type SituacaoPdi = StatusPdi | 'em_atraso'

export const HOJE = new Date().toISOString().slice(0, 10)

export const SITUACAO: Record<SituacaoPdi, { rotulo: string; pill: string; cor: string }> = {
  concluido: { rotulo: 'Concluído', pill: 'ok', cor: 'v' },
  em_andamento: { rotulo: 'Em andamento', pill: 'info', cor: 'a' },
  nao_iniciado: { rotulo: 'Não iniciado', pill: 'neutro', cor: 'n' },
  em_atraso: { rotulo: 'Em atraso', pill: 'erro', cor: 'l' },
}
export const ORDEM_SITUACAO: SituacaoPdi[] = ['concluido', 'em_andamento', 'nao_iniciado', 'em_atraso']

// Em atraso: a data final já passou e ainda não está concluído (o portal calcula, ninguém marca).
export function situacao(status: StatusPdi, fim: string | null | undefined): SituacaoPdi {
  if (status !== 'concluido' && fim && fim < HOJE) return 'em_atraso'
  return status
}

export function PillSituacao({ s }: { s: SituacaoPdi }) {
  return <span className={`pill ${SITUACAO[s].pill}`}>{SITUACAO[s].rotulo}</span>
}

export function contarSituacoes<T>(lista: T[], f: (x: T) => SituacaoPdi) {
  const c: Record<SituacaoPdi, number> = { concluido: 0, em_andamento: 0, nao_iniciado: 0, em_atraso: 0 }
  lista.forEach((x) => { c[f(x)]++ })
  return c
}

// Barra empilhada por situação (Concluído, Em andamento, Não iniciado, Em atraso)
export function BarraSituacoes({ c, alta }: { c: Record<SituacaoPdi, number>; alta?: boolean }) {
  const total = ORDEM_SITUACAO.reduce((s, k) => s + c[k], 0)
  if (!total) return <div className={`barra${alta ? ' alta' : ''}`} aria-label="Sem itens" />
  return (
    <div className={`barra pilha${alta ? ' alta' : ''}`} role="img"
      aria-label={ORDEM_SITUACAO.filter((k) => c[k]).map((k) => `${SITUACAO[k].rotulo}: ${c[k]}`).join(', ')}>
      {ORDEM_SITUACAO.filter((k) => c[k]).map((k) => (
        <i key={k} className={SITUACAO[k].cor} style={{ width: `${(c[k] / total) * 100}%` }} title={`${SITUACAO[k].rotulo}: ${c[k]}`} />
      ))}
    </div>
  )
}

export function LegendaSituacoes() {
  return (
    <div className="linha legenda-pdi" style={{ gap: 14 }}>
      {ORDEM_SITUACAO.map((k) => <span key={k} className="linha" style={{ gap: 6 }}><i className={`ponto-s ${SITUACAO[k].cor}`} />{SITUACAO[k].rotulo}</span>)}
    </div>
  )
}

// Progresso "x / y concluídos" com barra e percentual, como no acompanhamento da equipe
export function Progresso({ feitos, total }: { feitos: number; total: number }) {
  const pct = total ? Math.round((feitos / total) * 100) : 0
  return (
    <div className="progresso-pdi">
      <div className="linha entre"><span className="muted">{feitos}/{total}</span><strong>{pct}%</strong></div>
      <div className="barra"><i className={pct === 100 ? 'v' : pct > 0 ? 'a' : 'n'} style={{ width: `${Math.max(pct, total ? 3 : 0)}%` }} /></div>
    </div>
  )
}

export interface TarefaPdi {
  id: string; ordem: number; nome: string; descricao: string | null
  inicio: string | null; fim: string | null; status: StatusPdi; concluida: boolean
}

// Tabela de tarefas (ações). Com onStatus, o status vira uma lista para alterar.
export function TabelaTarefas({ tarefas, onStatus, acoes }: {
  tarefas: TarefaPdi[]
  onStatus?: (t: TarefaPdi, s: StatusPdi) => void
  acoes?: (t: TarefaPdi) => React.ReactNode
}) {
  if (!tarefas.length) return <p className="muted" style={{ margin: 0 }}>Não há tarefas cadastradas.</p>
  return (
    <div className="tabela-box"><table className="tabela-tarefas">
      <thead><tr><th>Tarefa</th><th>Início</th><th>Final</th><th>Status</th>{acoes && <th />}</tr></thead>
      <tbody>{[...tarefas].sort((a, b) => a.ordem - b.ordem).map((t) => {
        const s = situacao(t.status, t.fim)
        return (
          <tr key={t.id}>
            <td><strong>{t.nome}</strong>{t.descricao && <div className="muted texto-longo">{t.descricao}</div>}</td>
            <td>{t.inicio ? data(t.inicio) : '—'}</td>
            <td>{t.fim ? data(t.fim) : '—'}</td>
            <td>
              {onStatus ? (
                <div style={{ display: 'grid', gap: 4 }}>
                  <select value={t.status} onChange={(e) => onStatus(t, e.target.value as StatusPdi)} aria-label={`Status de ${t.nome}`}>
                    <option value="nao_iniciado">Não iniciado</option><option value="em_andamento">Em andamento</option><option value="concluido">Concluído</option>
                  </select>
                  {s === 'em_atraso' && <span className="pill erro">Em atraso</span>}
                </div>
              ) : <PillSituacao s={s} />}
            </td>
            {acoes && <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{acoes(t)}</td>}
          </tr>
        )
      })}</tbody>
    </table></div>
  )
}

// Objetivo sem tarefas cadastradas conta como uma tarefa só, com o status do próprio objetivo,
// para os totais de tarefas e ações não ficarem distorcidos (ex.: curso concluído sem tarefas).
export function acoesDoObjetivo<O extends { id: string; nome: string; descricao: string | null; inicio: string; fim: string; status: StatusPdi; tarefas: TarefaPdi[] }>(o: O): (TarefaPdi & { doObjetivo?: boolean })[] {
  if (o.tarefas.length) return o.tarefas
  return [{ id: `objetivo-${o.id}`, ordem: 0, nome: o.nome, descricao: null, inicio: o.inicio, fim: o.fim, status: o.status, concluida: o.status === 'concluido', doObjetivo: true }]
}
