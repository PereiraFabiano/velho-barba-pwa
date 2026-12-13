// Regras de agenda compartilhadas entre telas e Server Actions.
// As regras que valem de verdade estão no banco (supabase/schema.sql, seção "Agenda"):
// estes valores só espelham aquelas para a interface.

import { dataSP, hojeSP, somarDias } from '@/lib/format'

/** Cliente cancela pelo app até X horas antes do horário. */
export const HORAS_MINIMAS_CANCELAMENTO = 2
/** Quantos dias à frente cliente e equipe podem agendar (o ano todo; o banco limita a 365). */
export const DIAS_VISIVEIS_AGENDA = 365
/** Dias mostrados por vez na escolha de data do assistente (uma consulta por janela). */
export const DIAS_POR_JANELA = 14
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
