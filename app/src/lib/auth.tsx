import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, PESSOA_COLS, type Pessoa } from './supabase'

interface AuthCtx {
  carregando: boolean
  sessao: Session | null
  eu: Pessoa | null
  ehRh: boolean
  ehAdmin: boolean
  temEquipe: boolean
  temAutoavaliacao: boolean
  sair: () => Promise<void>
}

const Ctx = createContext<AuthCtx>({
  carregando: true, sessao: null, eu: null, ehRh: false, ehAdmin: false, temEquipe: false, temAutoavaliacao: false, sair: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [eu, setEu] = useState<Pessoa | null>(null)
  const [temEquipe, setTemEquipe] = useState(false)
  const [temAuto, setTemAuto] = useState(false)
  const [carregando, setCarregando] = useState(true)
  // Só decide 'sem login' depois de ler a sessão guardada; antes disso um link direto (ex.: do e-mail) caía na entrada.
  const [sessaoLida, setSessaoLida] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSessao(data.session); setSessaoLida(true) })
    // Se outra aba do mesmo navegador entrar com outro login, esta aba recarrega já com o novo usuário,
    // para ninguém registrar nada achando que está em outra pessoa.
    let ultimo: string | null = null
    supabase.auth.getSession().then(({ data: d }) => { ultimo = d.session?.user.id ?? null })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      const novo = s?.user.id ?? null
      if (ultimo && novo && novo !== ultimo) {
        try { sessionStorage.setItem('troca-login', '1') } catch { /* sem storage */ }
        window.location.replace(import.meta.env.BASE_URL)
        return
      }
      ultimo = novo
      setSessao(s)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    let ativo = true
    async function carregar() {
      if (!sessaoLida) return
      if (!sessao) { setEu(null); setCarregando(false); return }
      setCarregando(true)
      const { data } = await supabase.from('pessoas').select(PESSOA_COLS).eq('user_id', sessao.user.id).maybeSingle()
      const p = data as Pessoa | null
      let equipe = false
      let auto = false
      if (p) {
        const { count } = await supabase.from('pessoas').select('id', { count: 'exact', head: true }).eq('gestor_id', p.id).eq('ativo', true)
        equipe = (count ?? 0) > 0
        // Autoavaliação: o perfil tem esse bloco no Ciclo Avaliativo, ou a pessoa já teve uma
        const [{ count: jaTeve }, { count: perfilTem }] = await Promise.all([
          supabase.from('avaliacoes').select('id, rodada:rodadas!inner(tipo)', { count: 'exact', head: true })
            .eq('avaliado_id', p.id).eq('avaliador_id', p.id).eq('grupo', 'auto').eq('rodada.tipo', 'avaliativo'),
          p.perfil_id
            ? supabase.from('formulario_blocos').select('id, formulario:formularios!inner(perfil_id, tipo_rodada, ativo)', { count: 'exact', head: true })
                .eq('grupo', 'auto').eq('formulario.perfil_id', p.perfil_id).eq('formulario.tipo_rodada', 'avaliativo').eq('formulario.ativo', true)
            : Promise.resolve({ count: 0 }),
        ])
        auto = (jaTeve ?? 0) > 0 || (perfilTem ?? 0) > 0
      }
      if (ativo) { setEu(p); setTemEquipe(equipe); setTemAuto(auto); setCarregando(false) }
    }
    carregar()
    return () => { ativo = false }
  }, [sessao, sessaoLida])

  const valor: AuthCtx = {
    carregando,
    sessao,
    eu,
    ehRh: eu?.papel === 'admin_rh' || eu?.papel === 'bp_rh',
    ehAdmin: eu?.papel === 'admin_rh',
    temEquipe,
    temAutoavaliacao: temAuto,
    sair: async () => { marcarSenhaPendente(false); await supabase.auth.signOut() },
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)

// Login por CPF: no Auth o login técnico é <cpf>@login.emais.app (nunca recebe e-mail).
export const DOMINIO_LOGIN = 'login.emais.app'

// Login só por CPF (colaboradores e RH).
export async function entrarComCpf(cpf: string, senha: string) {
  const digitos = cpf.replace(/\D/g, '')
  if (digitos.length !== 11) throw new Error('Digite os 11 números do CPF.')
  const email = `${digitos}@${DOMINIO_LOGIN}`
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
  if (error) throw new Error(/rate|many/i.test(error.message) ? 'Muitas tentativas. Aguarde alguns minutos.' : 'CPF ou senha incorretos.')
  marcarSenhaPendente(false) // entrou com senha: não há senha pendente neste navegador
}

// Primeiro acesso / troca de senha por código (mesmo padrão do Portal de Treinamentos).
// O código é gerado no Supabase e enviado ao e-mail do cadastro pelo n8n.
export async function pedirCodigo(cpf: string) {
  const digitos = cpf.replace(/\D/g, '')
  if (digitos.length !== 11) throw new Error('Digite os 11 números do CPF.')
  const { error } = await supabase.functions.invoke('enviar-codigo', { body: { cpf: digitos } })
  if (error) {
    let msg = 'Não foi possível enviar o código agora. Tente de novo em instantes.'
    try {
      const corpo = await (error as { context?: Response }).context?.json()
      if (corpo?.erro) msg = corpo.erro
    } catch { /* mantém a mensagem padrão */ }
    throw new Error(msg)
  }
}

// Confere o código. Se estiver certo, a pessoa entra e vai direto para a tela de criar a senha.
export async function confirmarCodigo(cpf: string, codigo: string) {
  const email = `${cpf.replace(/\D/g, '')}@${DOMINIO_LOGIN}`
  const { error } = await supabase.auth.verifyOtp({ email, token: codigo.trim(), type: 'email' })
  if (error) {
    throw new Error(/expired|invalid/i.test(error.message)
      ? 'Código inválido ou vencido. Confira os números ou peça um novo código.'
      : /rate|many/i.test(error.message) ? 'Muitas tentativas. Aguarde alguns minutos.' : 'Não foi possível conferir o código agora.')
  }
  marcarSenhaPendente(true)
}

// Enquanto a pessoa não cria a senha depois do código, o sistema a mantém na tela de senha.
const CHAVE_SENHA_PENDENTE = 'emais-desempenho:senha-pendente'
export function marcarSenhaPendente(pendente: boolean) {
  try {
    if (pendente) localStorage.setItem(CHAVE_SENHA_PENDENTE, '1')
    else localStorage.removeItem(CHAVE_SENHA_PENDENTE)
  } catch { /* navegador sem armazenamento */ }
}
export function senhaPendente() {
  try { return localStorage.getItem(CHAVE_SENHA_PENDENTE) === '1' } catch { return false }
}
