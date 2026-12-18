import { useEffect, useRef, useState } from 'react'
import { LIMITE } from '../../components/VerMais'
import Paginacao from '../../components/Paginacao'
import LembreteBackup from '../../components/LembreteBackup'
import { Barra, CabecalhoPainel, GavetaDetalhe, sem, usePainel } from './PainelComum'

// Painel estratégico · Rodadas: tudo das rodadas do ano (etapas da jornada, adesão, funil do Ciclo Avaliativo
// e os pontos de atenção das rodadas abertas).
export default function PainelRodadas() {
  const pn = usePainel()
  const { ano, d, c, erro, dir, gestor, det, setDet } = pn
  const raiz = useRef<HTMLDivElement>(null)
  const [pg, setPg] = useState(1)
  useEffect(() => setPg(1), [ano, dir, gestor])

  const cab = <CabecalhoPainel pn={pn} raiz={raiz} titulo="Rodadas" sub="Status das avaliações e funil das rodadas do ano. Clique em qualquer número para ver quem está por trás." />
  if (erro) return <div className="aviso erro">{erro}</div>
  if (!d || !c) return <>{cab}<div className="card"><p>Carregando…</p></div></>
  const alertas = c.alertas.filter((a) => a.tela === 'rodadas')

  return (
    <div ref={raiz} className="estrategico">
      {cab}
      <LembreteBackup />

      <section className="card">
        <div className="linha entre"><h2>Jornada da AVD · etapas do ano</h2><span className="muted">Clique em uma etapa para ver o detalhe</span></div>
        <div className="trilha">
          {c.jornada.map((j, i) => (
            <div key={j.chave} className="passo">
              <span className={`passo-num${j.pct == null ? ' off' : ''}`}>{i + 1}</span>
              <button className="etapa" onClick={() => setDet(j.detalhe)} disabled={j.pct == null && !j.detalhe.linhas.length}>
                <strong style={{ fontSize: 17 }}>{j.nome}</strong>
                <span className="muted">{j.desc}</span>
                <span className="etapa-p">{j.pct == null ? '—' : `${j.pct}%`}</span>
                <Barra p={j.pct} />
                <span className={`tag t${sem(j.pct)}`}>{j.resumo}</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      <div className="kpis">
        {c.kpis.map((k) => (
          <button key={k.t} className="kpi-card" onClick={() => setDet(k.detalhe)}>
            <span className="kpi-t">{k.t}</span><span className="kpi-n">{k.v}</span><span className="muted">{k.d}</span>
          </button>
        ))}
      </div>

      <div className="painel-duas">
        <section className="card">
          <h2>Funil do Ciclo Avaliativo</h2>
          {c.funil.length === 0 && <p className="muted">Nenhum Ciclo Avaliativo aberto ou encerrado em {ano}.</p>}
          {c.funil.map((f) => (
            <button key={f.nome} className="funil-linha" onClick={() => setDet(f.detalhe)}>
              <span>{f.nome}</span><Barra p={f.pct} alto /><b>{f.pct ?? 0}%</b>
            </button>
          ))}
          {c.gargalo && <span className="muted">{c.gargalo}</span>}
        </section>

        <section className="card">
          <h2>Pontos de atenção das rodadas</h2>
          {alertas.length === 0 && <p className="em-dia">✓ Nenhum ponto de atenção nas rodadas com os filtros atuais.</p>}
          {alertas.slice((pg - 1) * LIMITE, pg * LIMITE).map((a, i) => (
            <button key={i} className="alerta" onClick={() => setDet(a.detalhe)}>
              <span className={`tag t${a.nivel}`}>{a.tag}</span><span>{a.texto}</span>
            </button>
          ))}
          <Paginacao total={alertas.length} pagina={pg} onPagina={setPg} nome="pontos de atenção" />
        </section>
      </div>

      {det && <GavetaDetalhe key={det.titulo} det={det} onFechar={() => setDet(null)} />}
    </div>
  )
}
