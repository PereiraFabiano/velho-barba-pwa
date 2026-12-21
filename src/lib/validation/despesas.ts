import { z } from 'zod'
import { dataISO, dinheiro, id } from '@/lib/validation/comum'
import { hojeSP } from '@/lib/format'

/** Códigos gravados em expenses.category (CHECK no banco), na ordem dos botões. */
export const CATEGORIAS_DESPESA = {
  aluguel: 'Aluguel',
  insumos: 'Insumos',
  pagamento_barbeiros: 'Pagamento Barbeiros',
  contas_fixas: 'Contas Fixas',
  outros: 'Outros',
} as const

/** Códigos gravados em expenses.payment_method (CHECK no banco). */
export const FORMAS_DESPESA = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' } as const

export const despesaSchema = z
  .object({
    id: id.optional(),
    valor: dinheiro,
    categoria: z.enum(
      Object.keys(CATEGORIAS_DESPESA) as [keyof typeof CATEGORIAS_DESPESA, ...(keyof typeof CATEGORIAS_DESPESA)[]],
      'Escolha a categoria.',
    ),
    /** vazio = nome da categoria */
    descricao: z.string().trim().max(120, 'Descrição muito longa.'),
    data: dataISO.refine((d) => d <= hojeSP(), 'A data não pode ser no futuro.'),
    forma_pagamento: z.enum(['pix', 'dinheiro', 'cartao'], 'Escolha a forma de pagamento.'),
    /** só em "Pagamento Barbeiros" (opcional) */
    barber_id: id.nullable(),
  })
  .transform((d) => ({
    ...d,
    descricao: d.descricao.length >= 2 ? d.descricao : CATEGORIAS_DESPESA[d.categoria],
    barber_id: d.categoria === 'pagamento_barbeiros' ? d.barber_id : null,
  }))
  .refine((d) => d.valor > 0, { path: ['valor'], message: 'Informe um valor maior que zero.' })

export type DespesaInput = z.input<typeof despesaSchema>

export const despesaIdSchema = z.object({ id })
