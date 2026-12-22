import { z } from 'zod'
import { id } from '@/lib/validation/comum'

export const turnoSchema = z.enum(['amanha_manha', 'hoje_tarde'])

/** Token do link /confirmar/[token] (uuid gerado pelo banco). */
export const tokenConfirmacaoSchema = z.guid('Link inválido.')

export const respostaConfirmacaoSchema = z.object({
  token: tokenConfirmacaoSchema,
  acao: z.enum(['confirmar', 'cancelar']),
})

export const lembreteEnviadoSchema = z.object({ id })
