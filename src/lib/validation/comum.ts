import { z } from 'zod'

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
