'use server'

import { refresh } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { mensagemRpc } from '@/lib/erros'
import {
  idSchema,
  lancarProdutosSchema,
  lancarServicoSchema,
  receberCadernetaSchema,
  type LancarProdutosInput,
  type LancarServicoInput,
  type ReceberCadernetaInput,
} from '@/lib/validation/caderneta'

// Caderneta (conta mensal). Autorização, saldo e idempotência (request_id) ficam nas RPCs.
// Consumo lançado aqui nunca é entrada de caixa; só o recebimento é.

export type ResultadoCaderneta = { ok: true } | { ok: false; mensagem: string }

const invalido = (erro: { issues: { message: string }[] }): ResultadoCaderneta => ({
  ok: false,
  mensagem: erro.issues[0]?.message ?? 'Dados inválidos.',
})

export async function lancarProdutosAction(input: LancarProdutosInput): Promise<ResultadoCaderneta> {
  const parsed = lancarProdutosSchema.safeParse(input)
  if (!parsed.success) return invalido(parsed.error)

  const d = parsed.data
  const supabase = await createClient()
  const { error } = await supabase.rpc('lancar_caderneta', {
    p_client_id: d.client_id,
    p_itens: d.itens.map((i) => ({
      product_id: i.product_id,
      quantidade: i.quantidade,
      valor_unitario_centavos: i.valor,
    })),
    p_request_id: d.request_id,
    p_appointment_id: d.appointment_id,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'lancar_produtos') }
  return { ok: true }
}

export async function lancarServicoAction(input: LancarServicoInput): Promise<ResultadoCaderneta> {
  const parsed = lancarServicoSchema.safeParse(input)
  if (!parsed.success) return invalido(parsed.error)

  const d = parsed.data
  const supabase = await createClient()
  const { error } = await supabase.rpc('lancar_caderneta', {
    p_client_id: d.client_id,
    p_itens: [{ service_id: d.service_id, quantidade: 1, valor_unitario_centavos: d.valor }],
    p_request_id: d.request_id,
    p_barber_id: d.barber_id,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'lancar_servico') }
  refresh() // o histórico de serviços da ficha vem do servidor
  return { ok: true }
}

export async function receberCadernetaAction(input: ReceberCadernetaInput): Promise<ResultadoCaderneta> {
  const parsed = receberCadernetaSchema.safeParse(input)
  if (!parsed.success) return invalido(parsed.error)

  const d = parsed.data
  const supabase = await createClient()
  const { error } = await supabase.rpc('receber_caderneta', {
    p_client_id: d.client_id,
    p_valor_centavos: d.valor,
    p_desconto_centavos: d.desconto,
    p_forma_pagamento: d.forma_pagamento,
    p_data_pagamento: d.data_pagamento,
    p_request_id: d.request_id,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'receber_caderneta') }
  return { ok: true }
}

/** Lançamento feito por engano (só admin, e só se nada dele foi pago). */
export async function excluirLancamentoAction(input: { id: string }): Promise<ResultadoCaderneta> {
  const parsed = idSchema.safeParse(input)
  if (!parsed.success) return invalido(parsed.error)

  const supabase = await createClient()
  const { error } = await supabase.rpc('excluir_lancamento_caderneta', { p_entry_id: parsed.data.id })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'excluir_lancamento') }
  refresh()
  return { ok: true }
}
