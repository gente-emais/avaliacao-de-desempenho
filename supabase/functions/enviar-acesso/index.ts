// DESATIVADA em 16/12/2026. O primeiro acesso agora é por código (função enviar-codigo).
// Fica publicada só para responder a versões antigas do site; não envia nada.
const cabecalhos = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve((req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cabecalhos })
  return new Response(
    JSON.stringify({ erro: 'O link de acesso foi substituído pelo código. Use "Primeiro acesso ou esqueci a senha" na tela de entrada.' }),
    { status: 410, headers: { ...cabecalhos, 'Content-Type': 'application/json' } },
  )
})
