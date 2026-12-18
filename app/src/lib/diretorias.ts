import { supabase } from './supabase'

// Diretoria de cada pessoa = primeiro líder de diretoria (tabela diretorias) subindo pelo organograma.
// O líder entra na própria diretoria. Quem não está abaixo de nenhum líder (o presidente) fica em SEM_DIR.
export interface Diretoria { id: string; titulo: string; diretor: string }
export const SEM_DIR: Diretoria = { id: 'sem', titulo: 'Presidência', diretor: '' }

export const nomeProprio = (s: string | null) => (s ?? '').toLowerCase()
  .replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
  .replace(/\b(De|Da|Do|Dos|Das|E)\b/g, (m) => m.toLowerCase())

export async function carregarLideres(): Promise<Record<string, string>> {
  const { data } = await supabase.from('diretorias').select('lider_id, nome')
  return Object.fromEntries(((data as { lider_id: string; nome: string }[]) ?? []).map((x) => [x.lider_id, x.nome]))
}

type PessoaOrg = { id: string; nome: string; gestor_id: string | null }

export function montarDiretoriaDe(pessoas: PessoaOrg[], lideres: Record<string, string>) {
  const mapa = new Map(pessoas.map((p) => [p.id, p]))
  const cache: Record<string, Diretoria> = {}
  return (id: string): Diretoria => {
    if (cache[id]) return cache[id]
    const vistos = new Set<string>()
    let p = mapa.get(id)
    let r = SEM_DIR
    while (p && !vistos.has(p.id)) {
      if (lideres[p.id]) { r = { id: p.id, titulo: lideres[p.id], diretor: nomeProprio(p.nome) }; break }
      vistos.add(p.id)
      p = p.gestor_id ? mapa.get(p.gestor_id) : undefined
    }
    return (cache[id] = r)
  }
}

// Lista para filtros, em ordem alfabética
export function listaDiretorias(pessoas: PessoaOrg[], lideres: Record<string, string>): Diretoria[] {
  const mapa = new Map(pessoas.map((p) => [p.id, p]))
  return Object.entries(lideres).map(([id, titulo]) => ({ id, titulo, diretor: nomeProprio(mapa.get(id)?.nome ?? '') }))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'))
}
