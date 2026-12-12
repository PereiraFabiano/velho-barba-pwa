import type { Metadata } from 'next'
import { CalendarDays, Package, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { FUSO_HORARIO } from '@/lib/format'

export const metadata: Metadata = { title: 'Painel' }

/** Início/fim do dia atual em São Paulo, em ISO (UTC). */
function intervaloDeHoje() {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_HORARIO }).format(new Date()) // AAAA-MM-DD
  // America/Sao_Paulo não tem horário de verão desde 2019: offset fixo -03:00
  return { inicio: `${hoje}T00:00:00-03:00`, fim: `${hoje}T23:59:59.999-03:00` }
}

export default async function AdminHome() {
  const supabase = await createClient()
  const { inicio, fim } = intervaloDeHoje()

  const [clientes, pacotes, agendaHoje] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'client').eq('ativo', true),
    supabase.from('client_packages').select('id', { count: 'exact', head: true }).eq('status', 'ativo'),
    supabase
      .from('appointments')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'agendado')
      .gte('data_hora_inicio', inicio)
      .lte('data_hora_inicio', fim),
  ])

  const cards = [
    { titulo: 'Agendados hoje', valor: agendaHoje.count ?? 0, Icone: CalendarDays },
    { titulo: 'Pacotes ativos', valor: pacotes.count ?? 0, Icone: Package },
    { titulo: 'Clientes', valor: clientes.count ?? 0, Icone: Users },
  ]

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">Painel</h1>
      <div className="grid grid-cols-3 gap-3">
        {cards.map(({ titulo, valor, Icone }) => (
          <div key={titulo} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <Icone className="size-5 text-amber-400" aria-hidden />
            <p className="mt-3 text-2xl font-semibold">{valor}</p>
            <p className="text-xs text-zinc-500">{titulo}</p>
          </div>
        ))}
      </div>
      <p className="rounded-2xl border border-dashed border-zinc-800 p-5 text-sm text-zinc-500">
        Agenda, venda de pacotes e migração das cadernetas chegam nas próximas fases.
      </p>
    </div>
  )
}
