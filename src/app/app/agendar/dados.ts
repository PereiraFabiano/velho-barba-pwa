import 'server-only'
import { cacheLife } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { carregarPerfil } from '@/lib/auth'
import { listarBarbeiros, pacotesDoCliente, proximosAgendamentos, servicosAtivos } from '@/lib/dados'
import { DIAS_VISIVEIS_AGENDA } from '@/lib/agenda'
import { pacotesAgendaveis } from '@/lib/creditos-agendamento'
import { hojeSP, somarDias } from '@/lib/format'

/**
 * Tudo que o assistente de agendamento do cliente precisa, numa ida só ao servidor.
 *
 * `'use cache: private'`: o resultado é só desta sessão (nunca vai para cache do servidor) e tem prazo,
 * o que permite ao `<Link prefetch>` do botão "Agendar horário" trazer a tela já com os dados — sem
 * cache, uma leitura de cookies/Supabase encerra o prefetch e a tela abriria no esqueleto.
 * `stale` ≥ 30 s é o mínimo para o prefetch por link; agendar/cancelar limpa o cache do roteador
 * (revalidatePath em lib/actions/agenda.ts) e a RPC agendar_horario revalida saldo e horário.
 *
 * Retorna null sem sessão ou sem perfil de cliente: a página delega o redirecionamento a requireRole.
 */
export async function dadosDoAgendamento() {
  'use cache: private'
  cacheLife({ stale: 60, revalidate: 300, expire: 300 })

  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const userId = claims?.claims?.sub
  if (!userId) return null
  const perfil = await carregarPerfil(supabase, userId)
  if (perfil.status !== 'ok' || perfil.profile.role !== 'client') return null

  const clienteId = perfil.profile.id
  const [servicos, pacotes, barbeiros, proximos] = await Promise.all([
    servicosAtivos(supabase),
    pacotesDoCliente(supabase, clienteId),
    listarBarbeiros(supabase),
    proximosAgendamentos(supabase, clienteId),
  ])
  const agora = Date.now()
  const hoje = hojeSP()
  return {
    hoje,
    ultimoDia: somarDias(hoje, DIAS_VISIVEIS_AGENDA),
    servicos,
    barbeiros,
    pacotes: pacotesAgendaveis(pacotes, hoje),
    futuros: proximos.filter((a) => new Date(a.data_hora_inicio).getTime() > agora).length,
  }
}
