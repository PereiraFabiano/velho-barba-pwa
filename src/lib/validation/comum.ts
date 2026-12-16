import { z } from 'zod'
import { reaisParaCentavos } from '@/lib/format'

// Peças de validação reutilizadas pelos schemas de cada área.

/** Campo de formulário vazio ("") vira undefined antes de validar. */
export function opcional<T extends z.ZodType>(schema: T) {
  return z.preprocess((v) => (v === '' || v === null ? undefined : v), schema.optional())
}

/** Campo hidden com JSON (listas dinâmicas montadas no client). */
export function json<T extends z.ZodType>(schema: T) {
  return z
    .string()
    .transform((texto, ctx) => {
      try {
        return JSON.parse(texto) as unknown
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Dados inválidos.' })
        return z.NEVER
      }
    })
    .pipe(schema)
}

export const id = z.guid('Identificador inválido.')
export const dataISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
export const simNao = z.enum(['0', '1']).transform((v) => v === '1')

/** "70,00" | "R$ 1.500,50" -> centavos (inteiro, até R$ 100.000,00). */
export const dinheiro = z
  .string()
  .trim()
  .min(1, 'Informe o valor.')
  .transform((v, ctx) => {
    const centavos = reaisParaCentavos(v)
    if (centavos === null || centavos > 10_000_000) {
      ctx.addIssue({ code: 'custom', message: 'Valor inválido.' })
      return z.NEVER
    }
    return centavos
  })

export const formaPagamento = z.enum(
  ['pix', 'dinheiro', 'cartao_credito', 'cartao_debito'],
  'Escolha a forma de pagamento.',
)
