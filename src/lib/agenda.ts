// Regras de agenda compartilhadas entre telas e Server Actions.
// As regras que valem de verdade estão no banco (supabase/schema.sql, seção "Agenda"):
// estes valores só espelham aquelas para a interface.

import { dataSP, hojeSP, somarDias } from '@/lib/format'

/** Cliente cancela pelo app até X horas antes do horário. */
export const HORAS_MINIMAS_CANCELAMENTO = 2
/** Quantos dias à frente cliente e equipe podem agendar (o ano todo; o banco limita a 365). */
export const DIAS_VISIVEIS_AGENDA = 365
/** Máximo de agendamentos futuros em aberto por cliente. */
export const MAX_AGENDAMENTOS_CLIENTE = 60

export const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] as const

export function podeClienteCancelar(inicioISO: string, agora: Date = new Date()) {
  return new Date(inicioISO).getTime() - agora.getTime() >= HORAS_MINIMAS_CANCELAMENTO * 3_600_000
}

/**
 * "AAAA-MM-DD" + "HH:mm" (horário de São Paulo) -> ISO com offset.
 * America/Sao_Paulo não tem horário de verão desde 2019: offset fixo -03:00.
 */
export function instanteSP(dataISO: string, hora = '00:00') {
  return `${dataISO}T${hora}:00-03:00`
}

/** Intervalo [início, fim) de um dia de calendário em São Paulo. */
export function intervaloDoDia(dataISO: string) {
  return { inicio: instanteSP(dataISO), fim: instanteSP(somarDias(dataISO, 1)) }
}

/** Data válida (AAAA-MM-DD) vinda da URL, ou hoje. */
export function dataDaUrl(valor: unknown, padrao: string = hojeSP()) {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return padrao
  const d = new Date(`${valor}T12:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== valor ? padrao : valor
}

/** Agendamento pode ser finalizado (concluído / falta) a partir do dia dele. */
export function podeFinalizar(inicioISO: string, hoje: string = hojeSP()) {
  return dataSP(inicioISO) <= hoje
}

/** Um horário livre e os barbeiros livres nele (agrupa as linhas de `horarios_disponiveis`). */
export type SlotLivre = { inicio: string; fim: string; barbeiros: string[] }

/** Agrupa as linhas de `horarios_disponiveis` por (dia, horário), em ordem de horário. */
export function agruparHorarios(linhas: { data: string; inicio: string; fim: string; barber_id: string }[]) {
  const porDia = new Map<string, Map<number, SlotLivre>>()
  for (const h of linhas) {
    const doDia = porDia.get(h.data) ?? new Map<number, SlotLivre>()
    const chave = new Date(h.inicio).getTime()
    const slot = doDia.get(chave) ?? { inicio: h.inicio, fim: h.fim, barbeiros: [] }
    slot.barbeiros.push(h.barber_id)
    doDia.set(chave, slot)
    porDia.set(h.data, doDia)
  }
  const resultado = new Map<string, SlotLivre[]>()
  for (const [dia, slots] of porDia) resultado.set(dia, [...slots.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s))
  return resultado
}
