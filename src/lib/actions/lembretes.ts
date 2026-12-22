'use server'

import { createClient } from '@/lib/supabase/server'
import { mensagemRpc } from '@/lib/erros'
import { lembreteEnviadoSchema, respostaConfirmacaoSchema } from '@/lib/validation/lembretes'

export type ResultadoLembrete = { ok: true } | { ok: false; mensagem: string }

const PATCH_PENDENTE = 'A confirmação pelo WhatsApp ainda não foi ativada no banco. Avise o responsável pelo sistema.'

function falha(error: { code?: string; message: string }, contexto: string): ResultadoLembrete {
  // Função ainda não criada (patch de 22/12 não aplicado)
  if (error.code === 'PGRST202' || error.code === '42883') return { ok: false, mensagem: PATCH_PENDENTE }
  return { ok: false, mensagem: mensagemRpc(error, contexto) }
}

/** Painel do admin: "Enviar WhatsApp" registra o envio (o WhatsApp abre no mesmo toque, pelo link). */
export async function marcarLembreteEnviadoAction(input: { id: string }): Promise<ResultadoLembrete> {
  const parsed = lembreteEnviadoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('marcar_lembrete_enviado', { p_appointment_id: parsed.data.id })
  if (error) return falha(error, 'marcar_lembrete_enviado')
  return { ok: true }
}

/** Página pública /confirmar/[token]: confirma ou cancela sem login (o banco valida token, status e prazo). */
export async function responderConfirmacaoAction(input: {
  token: string
  acao: 'confirmar' | 'cancelar'
}): Promise<ResultadoLembrete> {
  const parsed = respostaConfirmacaoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Link inválido.' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('responder_confirmacao', { p_token: parsed.data.token, p_acao: parsed.data.acao })
  if (error) return falha(error, 'responder_confirmacao')
  return { ok: true }
}
