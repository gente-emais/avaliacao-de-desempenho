import { useEffect, useState } from 'react'
import { useAuth } from '../../../lib/auth'
import { baixarBackup, diasDesde, ultimoBackup, type UltimoBackup } from '../../../lib/backup'

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

// Backup em planilha, feito pelo RH administrador (semanal durante as rodadas, mensal depois do ciclo).
export default function Backup() {
  const { ehAdmin } = useAuth()
  const [ultimo, setUltimo] = useState<UltimoBackup | null>(null)
  const [gerando, setGerando] = useState(false)
  const [msg, setMsg] = useState<{ t: string; c: string } | null>(null)

  const carregar = () => ultimoBackup().then(setUltimo).catch(() => setUltimo(null))
  useEffect(() => { carregar() }, [])

  async function gerar() {
    setMsg(null); setGerando(true)
    try {
      const totais = await baixarBackup()
      setMsg({ t: `Backup baixado: ${Object.entries(totais).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')}. Guarde o arquivo na pasta restrita de Gente e Gestão.`, c: 'ok' })
      carregar()
    } catch (e) {
      setMsg({ t: 'Não foi possível gerar o backup: ' + (e as Error).message, c: 'erro' })
    } finally { setGerando(false) }
  }

  const dias = ultimo ? diasDesde(ultimo.gerado_em) : null
  const atrasado = dias == null || dias > 7

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2>Backup das avaliações e da base de colaboradores</h2>
      <p className="muted">
        Gera uma planilha com a base de colaboradores, as rodadas, as avaliações, todas as respostas, os resultados, o PDI e o One a One
        (sem as notas privadas). Baixe <strong>uma vez por semana</strong> enquanto houver rodada aberta e <strong>uma vez por mês</strong> depois que o ciclo encerrar.
      </p>
      <div className={`aviso ${atrasado ? 'pend' : 'ok'}`}>
        {ultimo
          ? <>Último backup: <strong>{quando(ultimo.gerado_em)}</strong>{ultimo.nome ? `, por ${ultimo.nome}` : ''} ({dias === 0 ? 'hoje' : `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`}).</>
          : <>Nenhum backup feito ainda.</>}
      </div>
      {ehAdmin
        ? <div className="linha"><button className="primario" onClick={gerar} disabled={gerando}>{gerando ? 'Gerando a planilha…' : 'Baixar backup'}</button></div>
        : <p className="muted">Só o RH administrador baixa o backup.</p>}
      {msg && <div className={`aviso ${msg.c}`}>{msg.t}</div>}
      <p className="muted" style={{ fontSize: 13 }}>
        A planilha tem CPF completo e respostas das avaliações. Guarde na pasta restrita de Gente e Gestão e não envie por e-mail.
        Para restaurar a base de colaboradores, suba o arquivo em Configuração &gt; Importações &gt; Base de colaboradores.
      </p>
    </section>
  )
}
