// Primeiro acesso e troca de senha por código (mesmo padrão do Portal de Treinamentos).
// A pessoa informa o CPF; o Supabase gera um código de 6 dígitos e o n8n envia ao e-mail do cadastro.
// Responde sempre do mesmo jeito, para não revelar quais CPFs têm acesso.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const DOMINIO_LOGIN = 'login.emais.app' // e-mail técnico do Auth: <cpf>@login.emais.app (nunca recebe mensagens)
const INTERVALO_SEGUNDOS = 60 // um código por minuto para cada CPF
const MAXIMO_POR_DIA = 5 // pedidos por CPF no dia (vale para qualquer CPF, exista ou não)
const MAXIMO_POR_HORA = 60 // códigos enviados por hora no total (protege a cota do n8n e as caixas de e-mail)
const hojeBrasilia = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)

const cabecalhos = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const responder = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos, 'Content-Type': 'application/json' } })

const primeiroNome = (nome: string) => {
  const p = (nome ?? '').trim().split(/\s+/)[0] ?? ''
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ''
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cabecalhos })
  if (req.method !== 'POST') return responder(405, { erro: 'Use POST' })

  let cpf = ''
  try { cpf = String((await req.json())?.cpf ?? '').replace(/\D/g, '') } catch { /* corpo inválido */ }
  if (cpf.length !== 11) return responder(400, { erro: 'Digite os 11 números do CPF.' })

  const servico = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Sem o n8n configurado, ninguém recebe código (a resposta é a mesma para todos os CPFs).
  const { data: conf } = await servico.from('configuracao_privada').select('chave, valor').in('chave', ['n8n_codigo_url', 'n8n_codigo_chave'])
  const valor = (k: string) => conf?.find((c) => c.chave === k)?.valor ?? ''
  if (!valor('n8n_codigo_url') || !valor('n8n_codigo_chave')) {
    return responder(503, { erro: 'O envio do código ainda não foi ativado. Procure o time de Gente e Gestão.' })
  }

  // Limites por CPF (registrados para qualquer CPF, exista ou não): um por minuto e até 5 no dia.
  const { data: ultimo } = await servico.from('codigos_acesso_envios').select('enviado_em, dia, pedidos_dia').eq('cpf', cpf).maybeSingle()
  if (ultimo && Date.now() - new Date(ultimo.enviado_em).getTime() < INTERVALO_SEGUNDOS * 1000) {
    return responder(429, { erro: 'Aguarde um minuto para pedir outro código.' })
  }
  const hoje = hojeBrasilia()
  const pedidosHoje = ultimo?.dia === hoje ? ultimo.pedidos_dia ?? 0 : 0
  if (pedidosHoje >= MAXIMO_POR_DIA) {
    return responder(429, { erro: 'Limite de códigos de hoje atingido. Use o último código que chegou no e-mail ou tente amanhã. Se precisar, procure o time de Gente e Gestão.' })
  }
  await servico.from('codigos_acesso_envios').upsert({ cpf, enviado_em: new Date().toISOString(), dia: hoje, pedidos_dia: pedidosHoje + 1 })
  // Libera um novo pedido na hora se o envio falhar, sem zerar a contagem do dia.
  const liberarNovoPedido = () => servico.from('codigos_acesso_envios').update({ enviado_em: '2000-01-01T00:00:00Z' }).eq('cpf', cpf)

  const { data: p } = await servico.from('pessoas')
    .select('id, nome, email, email_ficticio, user_id, acesso_assistido')
    .eq('cpf', cpf).eq('ativo', true).maybeSingle()
  // CPF inexistente, inativo, sem acesso próprio ou sem e-mail real: mesma resposta de sucesso.
  if (!p || p.acesso_assistido || !p.email || p.email_ficticio) return responder(200, { ok: true })

  // E-mail usado por outra pessoa ativa: não envia (o código chegaria na caixa de outra pessoa).
  // O RH vê esse caso marcado como "E-mail repetido" na base de colaboradores.
  const { count: repetidos } = await servico.from('pessoas').select('id', { count: 'exact', head: true })
    .eq('email', p.email.trim().toLowerCase()).eq('ativo', true).eq('email_ficticio', false).neq('id', p.id)
  if ((repetidos ?? 0) > 0) {
    await servico.from('notificacoes').insert({
      tipo: 'codigo_acesso', destinatario_id: p.id, chave: `codigo:${p.id}:${Date.now()}`,
      status: 'ignorado', erro: 'E-mail repetido com outra pessoa: código não enviado',
    })
    return responder(200, { ok: true })
  }

  // Teto geral por hora: muitos pedidos ao mesmo tempo indicam abuso (vale igual para todos os CPFs).
  const umaHoraAtras = new Date(Date.now() - 3600 * 1000).toISOString()
  const { count: naHora } = await servico.from('notificacoes').select('id', { count: 'exact', head: true })
    .eq('tipo', 'codigo_acesso').eq('status', 'enviado').gte('criado_em', umaHoraAtras)
  if ((naHora ?? 0) >= MAXIMO_POR_HORA) {
    await liberarNovoPedido()
    return responder(429, { erro: 'Muitos pedidos de código neste momento. Tente de novo em alguns minutos.' })
  }

  const loginTecnico = `${cpf}@${DOMINIO_LOGIN}`
  // Cria o login na hora, se ainda não existir (o RH não precisa mais criar antes).
  if (!p.user_id) {
    const senhaProvisoria = crypto.randomUUID() + crypto.randomUUID()
    await servico.auth.admin.createUser({ email: loginTecnico, password: senhaProvisoria, email_confirm: true })
    // Se já existia (ex.: pessoa reativada), o generateLink abaixo devolve o usuário e o vínculo é feito.
  }

  const { data: link, error } = await servico.auth.admin.generateLink({ type: 'magiclink', email: loginTecnico })
  const codigo = link?.properties?.email_otp
  if (error || !codigo || !link?.user) {
    await liberarNovoPedido()
    return responder(500, { erro: 'Não foi possível gerar o código. Tente de novo.' })
  }
  if (p.user_id !== link.user.id) await servico.from('pessoas').update({ user_id: link.user.id }).eq('id', p.id)

  const r = await fetch(valor('n8n_codigo_url'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-chave-desempenho': valor('n8n_codigo_chave') },
    body: JSON.stringify({ email: p.email, nome: primeiroNome(p.nome), codigo }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null)

  await servico.from('notificacoes').insert({
    tipo: 'codigo_acesso', destinatario_id: p.id, chave: `codigo:${p.id}:${Date.now()}`,
    status: r?.ok ? 'enviado' : 'erro', enviado_em: r?.ok ? new Date().toISOString() : null,
    erro: r?.ok ? null : `n8n respondeu ${r?.status ?? 'sem resposta'}`,
  })

  if (!r?.ok) {
    await liberarNovoPedido()
    return responder(502, { erro: 'O envio do e-mail falhou. Tente de novo em instantes.' })
  }
  return responder(200, { ok: true })
})
