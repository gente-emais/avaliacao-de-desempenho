// Avisos das rodadas. Chamada só pelo n8n (fluxo diário das 8h), com a chave no cabeçalho x-chave-desempenho
// (a mesma do código de acesso, guardada em configuracao_privada).
//   { "acao": "buscar" }                         gera os avisos do dia e devolve a fila pronta para enviar
//   { "acao": "registrar", "id": 1, "ok": true }  marca um aviso como enviado (ou com erro, com "erro": "...")
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const responder = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })

// Comparação em tempo constante, para não vazar a chave por tempo de resposta.
function iguais(a: string, b: string) {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let dif = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) dif |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return dif === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { erro: 'Use POST' })
  const servico = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: conf } = await servico.from('configuracao_privada').select('valor').eq('chave', 'n8n_codigo_chave').maybeSingle()
  const chave = req.headers.get('x-chave-desempenho') ?? ''
  if (!conf?.valor || !chave || !iguais(chave, conf.valor)) return responder(401, { erro: 'Chave inválida' })

  let corpo: Record<string, unknown> = {}
  try { corpo = await req.json() } catch { /* corpo vazio */ }

  if (corpo.acao === 'buscar') {
    const { data: resumo, error: e1 } = await servico.rpc('gerar_avisos_do_dia', {})
    if (e1) return responder(500, { erro: 'Falha ao gerar os avisos: ' + e1.message })
    const limite = Math.min(Math.max(Number(corpo.limite) || 300, 1), 1000)
    const { data: avisos, error: e2 } = await servico.rpc('avisos_pendentes', { p_limite: limite })
    if (e2) return responder(500, { erro: 'Falha ao ler a fila: ' + e2.message })
    return responder(200, { resumo, total: avisos?.length ?? 0, avisos: avisos ?? [] })
  }

  if (corpo.acao === 'registrar') {
    const id = Number(corpo.id)
    if (!Number.isInteger(id) || id <= 0) return responder(400, { erro: 'Informe o id do aviso' })
    const ok = corpo.ok === true || corpo.ok === 'true'
    const { error } = await servico.rpc('registrar_aviso', { p_id: id, p_ok: ok, p_erro: ok ? null : String(corpo.erro ?? 'Falha no envio') })
    if (error) return responder(500, { erro: error.message })
    return responder(200, { ok: true })
  }

  return responder(400, { erro: 'Ação desconhecida. Use "buscar" ou "registrar".' })
})
