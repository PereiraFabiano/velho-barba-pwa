import { dataSP, formatarDiaMes, formatarDiaSemana, formatarHora, FUSO_HORARIO, primeiroNome } from '@/lib/format'
import { getSiteUrl } from '@/lib/supabase/env'
import type { TurnoLembrete } from '@/types/database'

// Lembretes de confirmação (semi-automático pelo painel e automático pelo cron).
// A janela de cada turno é calculada no banco (lembretes_janela); aqui ficam só os rótulos e a escolha do turno.

export type { TurnoLembrete }

/** Ordem das abas: o turno "da vez" de manhã é a tarde de hoje; à tarde, a manhã seguinte. */
export const TURNOS: Record<TurnoLembrete, { rotulo: string; detalhe: string }> = {
  hoje_tarde: { rotulo: 'Hoje à tarde', detalhe: 'Horários de hoje a partir das 13:00 (enviar de manhã).' },
  amanha_manha: { rotulo: 'Manhã seguinte', detalhe: 'Horários de amanhã até 12:59 (enviar à tarde).' },
}

/** Hora cheia (0–23) no fuso da barbearia. */
function horaSP(agora: Date) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: FUSO_HORARIO, hour: '2-digit', hourCycle: 'h23' }).format(agora))
}

/** Antes das 13:00 → avisar a tarde de hoje; a partir das 13:00 → avisar a manhã de amanhã. */
export function turnoAtual(agora: Date = new Date()): TurnoLembrete {
  return horaSP(agora) < 13 ? 'hoje_tarde' : 'amanha_manha'
}

export function linkConfirmacao(token: string) {
  return `${getSiteUrl()}/confirmar/${token}`
}

export type StatusLembrete = 'pendente' | 'enviado' | 'confirmado'

export function statusLembrete(a: { confirmed_at: string | null; reminder_sent_at: string | null }): StatusLembrete {
  if (a.confirmed_at) return 'confirmado'
  return a.reminder_sent_at ? 'enviado' : 'pendente'
}

/** Parâmetros do template da Meta: {{1}} nome, {{2}} dia, {{3}} hora, {{4}} barbeiro. */
export function parametrosTemplate(a: { cliente_nome: string; data_hora_inicio: string; barbeiro_nome: string }) {
  const dia = dataSP(a.data_hora_inicio)
  return {
    nome: primeiroNome(a.cliente_nome),
    dia: `${formatarDiaSemana(dia, 'longo')}, ${formatarDiaMes(dia)}`,
    hora: formatarHora(a.data_hora_inicio),
    barbeiro: primeiroNome(a.barbeiro_nome),
  }
}
