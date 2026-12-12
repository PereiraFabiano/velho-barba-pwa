import 'server-only'

type ErroBanco = { code?: string; message: string }

/**
 * Mensagens levantadas pelas nossas funções SQL (raise exception com errcode
 * P0001/P0002/42501/22023) são escritas para o usuário e seguras para exibir.
 * Qualquer outro erro é técnico: registra no log e mostra uma mensagem genérica.
 */
export function mensagemRpc(error: ErroBanco, contexto: string) {
  if (['P0001', 'P0002', '42501', '22023'].includes(error.code ?? '')) return error.message
  console.error(`[${contexto}]`, { code: error.code, message: error.message })
  return 'Não foi possível concluir. Tente novamente.'
}
