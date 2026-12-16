// Visões da plataforma: cada pessoa vê só as que o acesso dela permite.
// Colaborador: todo mundo. Gestor: quem tem equipe. Gente e Gestão: RH administrador ou BP.
// A escolha vale para a aba do navegador (como no Portal de Treinamentos).

export type Visao = 'colaborador' | 'gestor' | 'rh'

export const NOME_VISAO: Record<Visao, string> = { colaborador: 'Colaborador', gestor: 'Gestor', rh: 'Gente e Gestão' }
export const INICIO_VISAO: Record<Visao, string> = { colaborador: '/', gestor: '/gestor', rh: '/rh' }

const CHAVE = 'avd:visao'

export function opcoesVisao(temEquipe: boolean, ehRh: boolean): Visao[] {
  const o: Visao[] = ['colaborador']
  if (temEquipe) o.push('gestor')
  if (ehRh) o.push('rh')
  return o
}

export function visaoGuardada(): Visao | null {
  try { return (sessionStorage.getItem(CHAVE) as Visao | null) ?? null } catch { return null }
}

export function guardarVisao(v: Visao | null) {
  try { if (v) sessionStorage.setItem(CHAVE, v); else sessionStorage.removeItem(CHAVE) } catch { /* sem storage */ }
}

// Páginas que pertencem a uma visão só. As demais (PDI, One a One, uma avaliação aberta)
// ficam na visão em que a pessoa já estava.
export function visaoDoCaminho(pathname: string, search: string): Visao | null {
  if (pathname.startsWith('/rh')) return 'rh'
  if (pathname === '/gestor' || pathname.startsWith('/gestor/') || pathname.startsWith('/equipe')) return 'gestor'
  if (pathname === '/' || pathname === '/resultado') return 'colaborador'
  if (pathname === '/diario') return new URLSearchParams(search).get('pessoa') ? 'gestor' : 'colaborador'
  if (pathname === '/pdi' && new URLSearchParams(search).get('pessoa')) return 'gestor'
  return null
}

export function visaoAtual(opcoes: Visao[], pathname: string, search: string): Visao {
  const v = visaoDoCaminho(pathname, search) ?? visaoGuardada() ?? 'colaborador'
  return opcoes.includes(v) ? v : 'colaborador'
}
