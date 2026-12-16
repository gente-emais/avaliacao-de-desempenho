import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { marcarSenhaPendente, useAuth } from '../lib/auth'

// Mesma regra do Portal de Treinamentos: pelo menos 10 caracteres, com letras e números.
const TAMANHO_MINIMO = 10
const temLetra = (s: string) => /[A-Za-zÀ-ÿ]/.test(s)
const temNumero = (s: string) => /[0-9]/.test(s)

// Aberta depois que a pessoa confirma o código (primeiro acesso ou troca de senha).
export default function DefinirSenha() {
  const nav = useNavigate()
  const { carregando, sessao } = useAuth()
  const [senha, setSenha] = useState('')
  const [conf, setConf] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  if (carregando && !sessao) return <div className="login"><div className="card">Carregando…</div></div>

  if (!sessao) {
    return (
      <div className="login"><div className="card">
        <h1>Acesso vencido</h1>
        <p className="muted">O código já foi usado ou passou do prazo. Peça um novo código para criar a sua senha.</p>
        <Link className="botao primario" to="/primeiro-acesso">Pedir novo código</Link>
      </div></div>
    )
  }

  const curta = senha.length > 0 && senha.length < TAMANHO_MINIMO
  const semMistura = senha.length > 0 && !(temLetra(senha) && temNumero(senha))
  const valida = senha.length >= TAMANHO_MINIMO && temLetra(senha) && temNumero(senha)
  const diferente = conf.length > 0 && conf !== senha

  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (!valida || senha !== conf) return
    setErro(''); setSalvando(true)
    const { error } = await supabase.auth.updateUser({ password: senha })
    setSalvando(false)
    if (error) return setErro(/weak|short|characters/i.test(error.message)
      ? 'Essa senha não foi aceita. Use uma senha mais forte.'
      : 'Não foi possível salvar a senha. Peça um novo código e tente de novo.')
    marcarSenhaPendente(false)
    nav('/', { replace: true })
  }

  return (
    <div className="login">
      <form className="card" onSubmit={salvar} noValidate>
        <h1>Crie sua senha</h1>
        <p className="muted">Use pelo menos {TAMANHO_MINIMO} caracteres, com letras e números. Depois disso, você entra sempre com o seu CPF e esta senha.</p>
        <label className="campo">Nova senha
          <input type="password" autoComplete="new-password" value={senha} aria-invalid={curta || semMistura} onChange={(e) => setSenha(e.target.value)} />
          {curta && <small>Faltam {TAMANHO_MINIMO - senha.length} caracteres.</small>}
          {!curta && semMistura && <small>Use letras e números juntos.</small>}
        </label>
        <label className="campo">Repita a senha
          <input type="password" autoComplete="new-password" value={conf} aria-invalid={diferente} onChange={(e) => setConf(e.target.value)} />
          {diferente && <small>As duas senhas não estão iguais.</small>}
        </label>
        {erro && <div className="aviso erro" role="alert">{erro}</div>}
        <button className="primario" disabled={salvando || !valida || senha !== conf}>{salvando ? 'Salvando…' : 'Salvar senha'}</button>
      </form>
    </div>
  )
}
