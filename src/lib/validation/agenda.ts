import { z } from 'zod'
import { dataISO, dinheiro, formaPagamento, id, json, opcional, simNao } from '@/lib/validation/comum'

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido.')

// --- Agendamento ---------------------------------------------------------------
export const agendarSchema = z.object({
  service_id: id,
  inicio: z.iso.datetime({ offset: true, error: 'Horário inválido.' }),
  /** vazio = sem preferência (o banco escolhe o barbeiro livre) */
  barber_id: opcional(id),
  modo: z.enum(['auto', 'pacote', 'avulso'], 'Escolha como será o pagamento.'),
  /** só a equipe envia (agendamento manual) */
  client_id: opcional(id),
  observacao: opcional(z.string().trim().max(300, 'Observação muito longa.')),
  /** só a equipe, avulso: valor combinado (vazio = preço de tabela) */
  valor: opcional(dinheiro),
})

export const agendamentoIdSchema = z.object({ id })

export const finalizarSchema = z.object({ id, status: z.enum(['concluido', 'nao_compareceu']) })

/** Conclusão de avulso: valor cobrado (desconto na hora) + forma de pagamento, ou 'caderneta' (pagar depois). */
export const concluirAvulsoSchema = z.object({
  id,
  valor: dinheiro,
  forma_pagamento: z.union([formaPagamento, z.literal('caderneta')], 'Escolha a forma de pagamento.'),
})

// --- Expediente ----------------------------------------------------------------
const diaExpediente = z
  .object({
    dia_semana: z.number().int().min(0).max(6),
    ativo: z.boolean(),
    abertura: hora,
    fechamento: hora,
    almoco: z.boolean(),
    almoco_inicio: hora,
    almoco_fim: hora,
  })
  .superRefine((d, ctx) => {
    if (!d.ativo) return
    if (d.fechamento <= d.abertura) {
      ctx.addIssue({ code: 'custom', message: 'O fechamento deve ser depois da abertura.' })
    }
    if (d.almoco && !(d.almoco_inicio >= d.abertura && d.almoco_fim > d.almoco_inicio && d.almoco_fim <= d.fechamento)) {
      ctx.addIssue({ code: 'custom', message: 'O almoço deve ficar dentro do expediente.' })
    }
  })

export type DiaExpediente = z.infer<typeof diaExpediente>

export const expedienteSchema = z.object({
  barber_id: id,
  dias: json(
    z
      .array(diaExpediente)
      .length(7)
      .refine((l) => new Set(l.map((d) => d.dia_semana)).size === 7, 'Dias repetidos.'),
  ),
})

// --- Folgas e bloqueios --------------------------------------------------------
export const bloqueioSchema = z
  .object({
    /** vazio = barbearia inteira (só admin) */
    barber_id: opcional(id),
    data_inicio: dataISO,
    data_fim: opcional(dataISO),
    dia_inteiro: simNao,
    hora_inicio: opcional(hora),
    hora_fim: opcional(hora),
    motivo: z.string().trim().min(2, 'Informe o motivo (ex.: Folga, Feriado).').max(120, 'Motivo muito longo.'),
  })
  .superRefine((d, ctx) => {
    if (d.dia_inteiro) {
      if (d.data_fim && d.data_fim < d.data_inicio) {
        ctx.addIssue({ code: 'custom', path: ['data_fim'], message: 'A data final deve ser igual ou depois da inicial.' })
      }
      return
    }
    if (!d.hora_inicio) ctx.addIssue({ code: 'custom', path: ['hora_inicio'], message: 'Informe o horário inicial.' })
    if (!d.hora_fim) ctx.addIssue({ code: 'custom', path: ['hora_fim'], message: 'Informe o horário final.' })
    if (d.hora_inicio && d.hora_fim && d.hora_fim <= d.hora_inicio) {
      ctx.addIssue({ code: 'custom', path: ['hora_fim'], message: 'O horário final deve ser depois do inicial.' })
    }
  })

/**
 * Bloqueio rápido pela grade da agenda: o dia inteiro (sem horas) ou um horário do dia.
 * barber_id nulo = barbearia inteira (só admin). Motivo opcional (a action põe um padrão).
 */
export const bloqueioRapidoSchema = z
  .object({
    barber_id: id.nullable(),
    data: dataISO,
    hora_inicio: hora.optional(),
    hora_fim: hora.optional(),
    motivo: z.string().trim().max(120, 'Motivo muito longo.').optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.hora_inicio !== !d.hora_fim) {
      ctx.addIssue({ code: 'custom', path: ['hora_fim'], message: 'Informe o início e o fim do horário.' })
    } else if (d.hora_inicio && d.hora_fim && d.hora_fim <= d.hora_inicio) {
      ctx.addIssue({ code: 'custom', path: ['hora_fim'], message: 'O horário final deve ser depois do inicial.' })
    }
  })

/** Liberar um bloqueio num dia (planner). barber_id = abrir só a agenda desse barbeiro. */
export const desbloquearDiaSchema = z.object({
  id,
  data: dataISO,
  barber_id: id.nullable().optional(),
})
