import { useEffect, useState } from 'react'
// Paginação de 10 em 10: Anterior, números das páginas e Próxima
import { LIMITE } from './VerMais'

export default function Paginacao({ total, pagina, onPagina, nome = 'itens' }: { total: number; pagina: number; onPagina: (p: number) => void; nome?: string }) {
  const paginas = Math.ceil(total / LIMITE)
  if (paginas <= 1) return null
  const ini = (pagina - 1) * LIMITE + 1
  const fim = Math.min(pagina * LIMITE, total)
  // mostra no máximo 7 números: primeira, última e as vizinhas da atual
  const nums = [...new Set([1, pagina - 1, pagina, pagina + 1, paginas].filter((n) => n >= 1 && n <= paginas))].sort((a, b) => a - b)
  return (
    <nav className="paginacao" aria-label="Páginas">
      <span className="muted">{ini}–{fim} de {total} {nome}</span>
      <div className="linha" style={{ gap: 4 }}>
        <button type="button" className="pequeno" disabled={pagina === 1} onClick={() => onPagina(pagina - 1)}>‹ Anterior</button>
        {nums.map((n, i) => (
          <span key={n} className="linha" style={{ gap: 4 }}>
            {i > 0 && n - nums[i - 1] > 1 && <span className="muted" aria-hidden="true">…</span>}
            <button type="button" className={`pequeno${n === pagina ? ' primario' : ''}`} aria-current={n === pagina ? 'page' : undefined} onClick={() => onPagina(n)}>{n}</button>
          </span>
        ))}
        <button type="button" className="pequeno" disabled={pagina === paginas} onClick={() => onPagina(pagina + 1)}>Próxima ›</button>
      </div>
    </nav>
  )
}

// Página atual de uma lista (10 por página). Volta para a 1 quando os filtros mudam ou a lista encolhe.
export function usePagina<T>(lista: T[], filtros: unknown[] = []) {
  const [pagina, setPagina] = useState(1)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPagina(1) }, filtros)
  const ultima = Math.max(1, Math.ceil(lista.length / LIMITE))
  const atual = Math.min(pagina, ultima)
  return { pagina: atual, setPagina, fatia: lista.slice((atual - 1) * LIMITE, atual * LIMITE) }
}
