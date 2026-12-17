// Listas e rankings mostram no máximo 10 itens; "Ver todos" abre a lista inteira
export const LIMITE = 10

export default function VerMais({ total, aberto, onTrocar, nome }: { total: number; aberto: boolean; onTrocar: () => void; nome: string }) {
  if (total <= LIMITE) return null
  return (
    <button type="button" className="pequeno ver-mais" onClick={onTrocar} aria-expanded={aberto}>
      {aberto ? 'Ver menos' : `Ver todos (${total} ${nome})`}
    </button>
  )
}
