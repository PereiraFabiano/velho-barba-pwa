// Créditos de pacote no agendamento (código puro: usado no servidor e no navegador).
// A regra que vale de verdade está no banco (agendar_horario): isto só orienta a interface.

import { disponivel, type Credito } from '@/components/ui/creditos'
import type { StatusPacote } from '@/types/database'

/** Pacote ativo e no prazo, com os créditos livres por serviço. Serializável (vai para o navegador). */
export type PacoteAgendavel = {
  id: string
  nome: string
  data_vencimento: string | null
  creditos: { service_id: string; livres: number }[]
}

export type CreditoServico = { pacote: PacoteAgendavel; livres: number }

/** Pacotes que podem reservar crédito hoje (ativos e ainda no prazo). */
export function pacotesAgendaveis(
  pacotes: { id: string; nome: string; status: StatusPacote; data_vencimento: string | null; creditos: Credito[] }[],
  hoje: string,
): PacoteAgendavel[] {
  return pacotes
    .filter((p) => p.status === 'ativo' && (!p.data_vencimento || p.data_vencimento >= hoje))
    .map((p) => ({
      id: p.id,
      nome: p.nome,
      data_vencimento: p.data_vencimento,
      creditos: p.creditos.map((c) => ({ service_id: c.service_id, livres: disponivel(c) })),
    }))
}

/** Créditos livres para um serviço, do pacote que vence primeiro para o último. */
export function creditosDoServico(pacotes: PacoteAgendavel[], serviceId: string): CreditoServico[] {
  return pacotes
    .map((p) => ({ pacote: p, livres: p.creditos.find((c) => c.service_id === serviceId)?.livres ?? 0 }))
    .filter((c) => c.livres > 0)
    .sort((a, b) => (a.pacote.data_vencimento ?? '9999').localeCompare(b.pacote.data_vencimento ?? '9999'))
}

export const totalLivres = (creditos: CreditoServico[]) => creditos.reduce((n, c) => n + c.livres, 0)

/** Última data em que algum crédito ainda vale (null = algum pacote sem prazo). */
export function limiteDosCreditos(creditos: CreditoServico[]): string | null {
  if (creditos.some((c) => !c.pacote.data_vencimento)) return null
  return creditos.reduce<string | null>((max, c) => {
    const v = c.pacote.data_vencimento!
    return !max || v > max ? v : max
  }, null)
}

/** Créditos que ainda valem na data do atendimento (pacote com vencimento depois dela). */
export function creditosNaData(creditos: CreditoServico[], data: string) {
  return creditos.filter((c) => !c.pacote.data_vencimento || c.pacote.data_vencimento >= data)
}

export const textoRestam = (n: number) => (n === 1 ? 'resta 1' : `restam ${n}`)
