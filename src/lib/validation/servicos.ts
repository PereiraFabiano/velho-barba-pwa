import { z } from 'zod'
import { dinheiro, id, opcional, simNao } from '@/lib/validation/comum'

export const servicoSchema = z.object({
  id: opcional(id),
  nome: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ' '))
    .pipe(z.string().min(2, 'Informe o nome do serviço.').max(80, 'Nome muito longo (máx. 80).')),
  preco: dinheiro,
  duracao_minutos: z.coerce
    .number('Informe a duração.')
    .int('Use minutos inteiros.')
    .min(5, 'Mínimo de 5 minutos.')
    .max(480, 'Máximo de 8 horas (480 min).'),
  ativo: simNao,
})

export const alternarServicoSchema = z.object({ id, ativo: z.boolean() })
export const removerServicoSchema = z.object({ id })
