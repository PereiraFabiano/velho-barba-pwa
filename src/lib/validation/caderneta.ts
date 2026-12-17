import { z } from 'zod'
import { dataISO, dinheiro, formaPagamento, id } from '@/lib/validation/comum'

const quantidade = z.number().int().min(1, 'Quantidade inválida.').max(99, 'Máximo de 99 por item.')

// --- Catálogo de produtos e bebidas ------------------------------------------------
export const produtoSchema = z.object({
  id: id.optional(),
  nome: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ' '))
    .pipe(z.string().min(2, 'Informe o nome do produto.').max(80, 'Nome muito longo (máx. 80).')),
  categoria: z.enum(['produto', 'bebida'], 'Escolha a categoria.'),
  preco: dinheiro,
})
export const alternarProdutoSchema = z.object({ id, ativo: z.boolean() })
export const idSchema = z.object({ id })

// --- Venda e caderneta -------------------------------------------------------------
/** `valor`: preço unitário digitado ("12,00"). */
const itensProduto = z
  .array(z.object({ product_id: id, quantidade, valor: dinheiro }))
  .min(1, 'Escolha ao menos um produto.')
  .max(50, 'Itens demais numa venda só.')

/** request_id: gerado pelo app a cada tentativa; reenviar o mesmo não duplica. */
export const venderProdutosSchema = z.object({
  itens: itensProduto,
  desconto: dinheiro,
  forma_pagamento: formaPagamento,
  client_id: id.nullable(),
  request_id: id,
})

export const lancarProdutosSchema = z.object({
  client_id: id,
  itens: itensProduto,
  appointment_id: id.nullable(),
  request_id: id,
})

export const lancarServicoSchema = z.object({
  client_id: id,
  service_id: id,
  valor: dinheiro,
  /** nulo = sem profissional (não conta em nenhuma cadeira) */
  barber_id: id.nullable(),
  request_id: id,
})

export const receberCadernetaSchema = z.object({
  client_id: id,
  valor: dinheiro,
  desconto: dinheiro,
  forma_pagamento: formaPagamento,
  data_pagamento: dataISO,
  request_id: id,
})

export type ProdutoInput = z.input<typeof produtoSchema>
export type VenderProdutosInput = z.input<typeof venderProdutosSchema>
export type LancarProdutosInput = z.input<typeof lancarProdutosSchema>
export type LancarServicoInput = z.input<typeof lancarServicoSchema>
export type ReceberCadernetaInput = z.input<typeof receberCadernetaSchema>
