import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { entrarComCpf, useAuth } from '../lib/auth'

const mascaraCpf = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11)
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}

export default function Login() {
  const { sessao } = useAuth()
  const nav = useNavigate()
  const [cpf, setCpf] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  if (sessao) return <Navigate to="/" replace />

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setErro(''); setEnviando(true)
    try { await entrarComCpf(cpf, senha); nav('/') } catch (err) { setErro((err as Error).message) } finally { setEnviando(false) }
  }

  return (
    <div className="entrada">
      <section className="entrada-marca" aria-hidden="true">
        <div className="entrada-quadros"><i /><i /><b /><i /><i /><i /><b /><i /><i /></div>
        <div className="entrada-texto">
          <span>Gente e Gestão</span>
          <strong>Avaliação de Desempenho</strong>
          <p>Autoavaliação, avaliação da equipe, PDI e One a One em um só lugar.</p>
        </div>
      </section>
      <section className="entrada-form">
        <form className="card" onSubmit={entrar}>
          <img className="entrada-logo" src={`${import.meta.env.BASE_URL}logo-emais.png`} alt="Emais" />
          <h1>Entrar</h1>
          <label className="campo">CPF
            <input autoComplete="username" inputMode="numeric" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))} placeholder="000.000.000-00" required />
          </label>
          <label className="campo">Senha
            <input type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
          </label>
          {erro && <div className="aviso erro">{erro}</div>}
          <button className="primario grande" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
          <div className="separador"><span>Primeira vez aqui ou esqueceu a senha?</span></div>
          <button type="button" className="contorno grande" onClick={() => nav('/primeiro-acesso', { state: { cpf } })}>Primeiro acesso</button>
        </form>
        <div className="passos-acesso">
          <span className="muted"><strong>Como funciona o primeiro acesso</strong></span>
          <ol>
            <li><b>1</b>Digite o CPF</li>
            <li><b>2</b>Receba o código no e-mail</li>
            <li><b>3</b>Crie sua senha</li>
          </ol>
          <span className="muted">Não recebeu? Fale com o time de Gente e Gestão.</span>
        </div>
      </section>
    </div>
  )
}
