// Regras de campo usadas nas telas. O banco aplica as mesmas regras; aqui é para avisar antes de salvar.

export const LIMITE_TEXTO = 4000

export function cpfValido(cpf: string): boolean {
  const d = cpf.replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const dig = (n: number) => {
    let soma = 0
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i)
    const r = (soma * 10) % 11
    return r === 10 ? 0 : r
  }
  return dig(9) === Number(d[9]) && dig(10) === Number(d[10])
}

export function emailValido(email: string): boolean {
  return email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
}

export const hojeLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Traduz as recusas do banco para uma frase que a pessoa entende.
export function mensagemErro(e: { message?: string } | null | undefined): string {
  const m = e?.message ?? 'Não foi possível salvar.'
  if (m.includes('_tamanho')) return `O texto passou do limite de ${LIMITE_TEXTO.toLocaleString('pt-BR')} caracteres.`
  if (m.includes('pessoas_cpf_digito')) return 'CPF inválido: confira os números.'
  if (m.includes('pessoas_cpf_key') || (m.includes('duplicate key') && m.includes('cpf'))) return 'Já existe uma pessoa com este CPF.'
  if (m.includes('encontros_proximo_depois')) return 'O próximo encontro não pode ser antes da data deste encontro.'
  if (m.includes('pdi_carga_positiva')) return 'A carga horária não pode ser negativa.'
  if (m.includes('pdi_objetivos_check') || m.includes('fim >= inicio')) return 'A data de fim não pode ser antes do início.'
  return m
}
