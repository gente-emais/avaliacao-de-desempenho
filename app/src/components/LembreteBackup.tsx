import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { diasDesde, ultimoBackup } from '../lib/backup'

// Aviso no painel do RH administrador quando o backup passa de 7 dias (ou nunca foi feito).
export default function LembreteBackup() {
  const { ehAdmin } = useAuth()
  const [dias, setDias] = useState<number | null | undefined>(undefined)

  useEffect(() => {
    if (!ehAdmin) return
    ultimoBackup().then((u) => setDias(u ? diasDesde(u.gerado_em) : null)).catch(() => setDias(undefined))
  }, [ehAdmin])

  if (!ehAdmin || dias === undefined || (dias !== null && dias <= 7)) return null
  return (
    <div className="aviso pend" style={{ marginBottom: 16 }}>
      {dias === null ? 'Nenhum backup das avaliações foi feito ainda.' : `O último backup das avaliações foi há ${dias} dias.`}{' '}
      <Link to="/rh/configuracao?aba=backup">Baixar backup agora</Link>
    </div>
  )
}
