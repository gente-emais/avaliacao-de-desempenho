import { useEffect, useMemo, useState } from 'react'
import { supabase, type Rodada } from '../../lib/supabase'
import { baixarCsv } from '../../lib/format'
import { LIMITE } from '../../components/VerMais'
import Paginacao from '../../components/Paginacao'
import HistoricoRespostas from '../../components/HistoricoRespostas'
import RespostasRodadaPessoa from '../../components/RespostasRodadaPessoa'

// Rodadas sem nota (Contratação de Desempenho e Ciclo de Feedback): consulta, colaborador por colaborador,
// do que foi registrado. Nas rodadas históricas (Mindsight) abre as respostas importadas; nas rodadas
// do sistema abre o painel de avaliações da pessoa.
interface Linha { pessoa_id: string; nome: string; area: string | null; cargo: string | null; gestor: string | null; gestor_resp: boolean; colab_resp: boolean; fora: string | null }

const ROTULOS = {
  contratacao: { gestor: 'Registro do gestor', colab: null },
  feedback: { gestor: 'Feedback do gestor', colab: 'Resposta do colaborador' },
  avaliativo: { gestor: 'Avaliação do gestor', colab: 'Autoavaliação' },
} as const

export default function RespostasRodada({ rodada }: { rodada: Rodada }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [busca, setBusca] = useState('')
  const [area, setArea] = useState('')
  const [situacao, setSituacao] = useState('')
  const [pagina, setPagina] = useState(1)
  const [ver, setVer] = useState<Linha | null>(null)
  // formulários que cada pessoa ainda tem para preencher nesta rodada (como gestor, autoavaliação etc.)
  const [pendentes, setPendentes] = useState<Record<string, number>>({})
  const historica = rodada.status === 'historica'
  const rot = ROTULOS[rodada.tipo]

  useEffect(() => {
    setLinhas(null); setBusca(''); setArea(''); setSituacao('')
    ;(async () => {
      const [{ data: part }, { data: resp }, { data: pend }] = await Promise.all([
        supabase.from('rodada_participantes').select('pessoa_id, nome, area, cargo, gestor_id, aprovado, motivo_inelegivel').eq('rodada_id', rodada.id).limit(5000),
        historica
          ? supabase.from('historico_respostas').select('avaliado_id, grupo').eq('rodada_id', rodada.id).limit(20000)
          : supabase.from('avaliacoes').select('avaliado_id, grupo, status').eq('rodada_id', rodada.id).in('status', ['enviada', 'concluida']).limit(20000),
        historica ? Promise.resolve({ data: [] }) : supabase.from('avaliacoes').select('avaliador_id').eq('rodada_id', rodada.id).in('status', ['pendente', 'em_andamento']).limit(20000),
      ])
      const ps = (part as { pessoa_id: string; nome: string; area: string | null; cargo: string | null; gestor_id: string | null; aprovado: boolean; motivo_inelegivel: string | null }[]) ?? []
      const rs = (resp as { avaliado_id: string; grupo: string }[]) ?? []
      const ids = [...new Set(ps.map((p) => p.gestor_id).filter(Boolean))] as string[]
      const nomes: Record<string, string> = {}
      const lotes = []
      for (let i = 0; i < ids.length; i += 150) lotes.push(supabase.from('pessoas').select('id, nome').in('id', ids.slice(i, i + 150)))
      ;(await Promise.all(lotes)).forEach(({ data }) => ((data as { id: string; nome: string }[]) ?? []).forEach((g) => { nomes[g.id] = g.nome }))
      const pc: Record<string, number> = {}
      ;((pend as { avaliador_id: string }[]) ?? []).forEach((x) => { pc[x.avaliador_id] = (pc[x.avaliador_id] ?? 0) + 1 })
      setPendentes(pc)
      const tem = (id: string, g: string) => rs.some((r) => r.avaliado_id === id && r.grupo === g)
      setLinhas(ps.map((p) => ({
        pessoa_id: p.pessoa_id, nome: p.nome, area: p.area, cargo: p.cargo, gestor: p.gestor_id ? nomes[p.gestor_id] ?? null : null,
        gestor_resp: tem(p.pessoa_id, 'gestor'), colab_resp: tem(p.pessoa_id, 'auto'), fora: p.aprovado ? null : p.motivo_inelegivel ?? 'Não elegível',
      })).sort((a, b) => a.nome.localeCompare(b.nome)))
    })()
  }, [rodada.id])

  useEffect(() => { setPagina(1) }, [busca, area, situacao])
  const areas = useMemo(() => [...new Set((linhas ?? []).map((l) => l.area ?? 'Sem área'))].sort(), [linhas])
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const lista = useMemo(() => (linhas ?? []).filter((l) =>
    (!busca || norm(`${l.nome} ${l.cargo ?? ''}`).includes(norm(busca)))
    && (!area || (l.area ?? 'Sem área') === area)
    && (!situacao || (situacao === 'gestor' ? l.gestor_resp : situacao === 'colab' ? l.colab_resp : situacao === 'fora' ? !!l.fora : !l.fora && !l.gestor_resp && !l.colab_resp))), [linhas, busca, area, situacao])

  if (linhas === null) return <section className="card"><p className="muted">Carregando…</p></section>
  const comGestor = linhas.filter((l) => l.gestor_resp).length
  const comColab = linhas.filter((l) => l.colab_resp).length
  const sem = linhas.filter((l) => !l.fora && !l.gestor_resp && !l.colab_resp).length
  const foraN = linhas.filter((l) => l.fora).length

  function exportar() {
    baixarCsv(`respostas_${rodada.nome}.csv`, [
      ['Nome', 'Cargo', 'Área', 'Gestor', rot.gestor, ...(rot.colab ? [rot.colab] : [])],
      ...linhas!.map((l) => [l.nome, l.cargo, l.area, l.gestor, l.gestor_resp ? 'Sim' : 'Não', ...(rot.colab ? [l.colab_resp ? 'Sim' : 'Não'] : [])]),
    ])
  }

  return (
    <>
      <div className="aviso neutro">Este processo não tem nota. Abra cada colaborador para consultar o que foi registrado{historica ? ' (respostas importadas da Mindsight, somente leitura)' : ''}.</div>
      <div className="grade" style={{ ['--min' as string]: '180px' }}>
        <div className="card"><span className="muted">Participantes</span><span className="kpi">{linhas.length - foraN}</span><span className="muted">{foraN ? `+ ${foraN} fora do ciclo (não elegíveis)` : 'na foto da rodada'}</span></div>
        <div className="card"><span className="muted">{rot.gestor}</span><span className="kpi">{comGestor}</span><span className="muted">{linhas.length ? Math.round((comGestor / linhas.length) * 100) : 0}% com registro</span></div>
        {rot.colab && <div className="card"><span className="muted">{rot.colab}</span><span className="kpi">{comColab}</span><span className="muted">{linhas.length ? Math.round((comColab / linhas.length) * 100) : 0}% responderam</span></div>}
        <div className="card"><span className="muted">Sem registro</span><span className="kpi">{sem}</span><span className="muted">ninguém preencheu</span></div>
      </div>

      <section className="card" style={{ padding: 8 }}>
        <div className="linha entre" style={{ padding: '12px 12px 0', flexWrap: 'wrap', gap: 8 }}>
          <h2>Respostas por colaborador</h2>
          <button className="pequeno" onClick={exportar}>Exportar planilha</button>
        </div>
        <div className="linha" style={{ padding: '8px 12px', flexWrap: 'wrap', gap: 8 }}>
          <input type="search" placeholder="Buscar colaborador por nome ou cargo" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: '1 1 240px' }} aria-label="Buscar" />
          <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Área" style={{ flex: '0 1 220px' }}>
            <option value="">Todas as áreas</option>
            {areas.map((a) => <option key={a}>{a}</option>)}
          </select>
          <select value={situacao} onChange={(e) => setSituacao(e.target.value)} aria-label="Situação" style={{ flex: '0 1 220px' }}>
            <option value="">Todas as situações</option>
            <option value="gestor">Com {rot.gestor.toLowerCase()}</option>
            {rot.colab && <option value="colab">Com {rot.colab.toLowerCase()}</option>}
            <option value="sem">Sem registro</option>
            {foraN > 0 && <option value="fora">Não elegíveis</option>}
          </select>
        </div>
        <div className="tabela-box"><table>
          <thead><tr><th>Colaborador</th><th>Gestor</th><th>{rot.gestor}</th>{rot.colab && <th>{rot.colab}</th>}<th /></tr></thead>
          <tbody>{lista.slice((pagina - 1) * LIMITE, pagina * LIMITE).map((l) => (
            <tr key={l.pessoa_id}>
              <td><strong>{l.nome}</strong>{pendentes[l.pessoa_id] ? <span className="bolinha-pend" title={`${pendentes[l.pessoa_id]} ${pendentes[l.pessoa_id] === 1 ? 'formulário pendente' : 'formulários pendentes'} para preencher nesta rodada`}>{pendentes[l.pessoa_id]}</span> : null}<div className="muted">{[l.cargo, l.area].filter(Boolean).join(' · ')}</div></td>
              <td>{l.gestor ?? '—'}</td>
              {l.fora ? <td colSpan={rot.colab ? 2 : 1}><span className="pill neutro" title={l.fora}>Não elegível</span> <span className="muted">{l.fora}</span></td> : <>
              <td>{l.gestor_resp ? <span className="pill ok">Registrado</span> : <span className="pill neutro">Sem registro</span>}</td>
              {rot.colab && <td>{l.colab_resp ? <span className="pill ok">Respondeu</span> : <span className="pill neutro">Não respondeu</span>}</td>}</>}
              <td style={{ textAlign: 'right' }}>
                <button className="pequeno" disabled={!l.gestor_resp && !l.colab_resp && historica} onClick={() => setVer(l)}>Ver respostas</button>
              </td>
            </tr>
          ))}
          {lista.length === 0 && <tr><td colSpan={5} className="muted">Ninguém encontrado com esses filtros.</td></tr>}
          </tbody>
        </table></div>
        <div style={{ padding: '8px 12px 12px' }}><Paginacao total={lista.length} pagina={pagina} onPagina={setPagina} nome="pessoas" /></div>
      </section>

      {ver && (
        <div className="gaveta-fundo" onClick={() => setVer(null)}>
          <aside className="gaveta" role="dialog" aria-modal="true" aria-label={`Respostas de ${ver.nome}`} onClick={(e) => e.stopPropagation()}>
            <div className="linha entre">
              <div><div className="migalha">{rodada.nome}</div><h2>{ver.nome}</h2><span className="muted">{[ver.cargo, ver.area, ver.gestor && `gestor: ${ver.gestor}`].filter(Boolean).join(' · ')}</span></div>
              <button className="pequeno" onClick={() => setVer(null)}>Fechar</button>
            </div>
            {historica
              ? <HistoricoRespostas key={ver.pessoa_id} pessoaId={ver.pessoa_id} titulo="O que foi registrado" rodadaInicial={rodada.id} somenteRodada />
              : <RespostasRodadaPessoa key={ver.pessoa_id} rodadaId={rodada.id} tipo={rodada.tipo} pessoaId={ver.pessoa_id} />}
          </aside>
        </div>
      )}
    </>
  )
}
