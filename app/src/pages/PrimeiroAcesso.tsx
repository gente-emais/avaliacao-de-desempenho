import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { confirmarCodigo, pedirCodigo } from '../lib/auth'

const mascaraCpf = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11)
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}

// Primeiro acesso e troca de senha: CPF, código no e-mail do cadastro, depois a pessoa cria a senha.
export default function PrimeiroAcesso() {
  const nav = useNavigate()
  const veio = (useLocation().state as { cpf?: string } | null)?.cpf ?? ''
  const [cpf, setCpf] = useState(mascaraCpf(veio))
  const [codigo, setCodigo] = useState('')
  const [etapa, setEtapa] = useState<'cpf' | 'codigo'>('cpf')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const cpfOk = cpf.replace(/\D/g, '').length === 11

  async function receber(e?: FormEvent) {
    e?.preventDefault()
    setErro(''); setAviso(''); setEnviando(true)
    try {
      await pedirCodigo(cpf)
      setEtapa('codigo')
      if (!e) setAviso('Enviamos um novo código. Use o mais recente.')
    } catch (err) { setErro((err as Error).message) } finally { setEnviando(false) }
  }

  async function continuar(e: FormEvent) {
    e.preventDefault()
    setErro(''); setAviso(''); setEnviando(true)
    try {
      await confirmarCodigo(cpf, codigo)
      nav('/definir-senha', { replace: true })
    } catch (err) { setErro((err as Error).message) } finally { setEnviando(false) }
  }

  return (
    <div className="login">
      {etapa === 'cpf' ? (
        <form className="card" onSubmit={receber} noValidate>
          <h1>Primeiro acesso ou nova senha</h1>
          <p className="muted">Digite o seu CPF. Vamos mandar um código para o e-mail do seu cadastro, e com ele você cria a sua senha.</p>
          <label className="campo">CPF
            <input autoComplete="username" inputMode="numeric" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))} placeholder="000.000.000-00" required />
          </label>
          {erro && <div className="aviso erro" role="alert">{erro}</div>}
          <button className="primario" disabled={enviando || !cpfOk}>{enviando ? 'Enviando…' : 'Receber código'}</button>
          <Link to="/login">Voltar para a entrada</Link>
        </form>
      ) : (
        <form className="card" onSubmit={continuar} noValidate>
          <h1>Digite o código</h1>
          <p className="muted">Se o CPF {cpf} estiver cadastrado, chega em instantes um e-mail com o código de 6 números. Se não aparecer, confira a caixa de spam.</p>
          <label className="campo">Código
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} required />
          </label>
          {aviso && <div className="aviso ok" role="status">{aviso}</div>}
          {erro && <div className="aviso erro" role="alert">{erro}</div>}
          <button className="primario" disabled={enviando || codigo.length < 6}>{enviando ? 'Conferindo…' : 'Continuar'}</button>
          <button type="button" disabled={enviando} onClick={() => void receber()}>Enviar outro código</button>
          <button type="button" onClick={() => { setEtapa('cpf'); setCodigo(''); setErro(''); setAviso('') }}>Usar outro CPF</button>
          <p className="muted" style={{ fontSize: 13 }}>Não recebeu nada? Pode ser que o seu e-mail não esteja no cadastro. Fale com o time de Gente e Gestão.</p>
        </form>
      )}
    </div>
  )
}
