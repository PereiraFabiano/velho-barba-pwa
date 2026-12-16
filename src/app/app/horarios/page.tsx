import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CalendarClock } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { listarBarbeiros, proximosAgendamentos } from '@/lib/dados'
import { HORAS_MINIMAS_CANCELAMENTO, MAX_AGENDAMENTOS_CLIENTE, podeClienteCancelar } from '@/lib/agenda'
import { dataSP, formatarDataAmigavel, formatarHora } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { CancelarAgendamento } from '@/components/agenda/cancelar-agendamento'
import { BotaoAgendar } from '@/components/cliente/botao-agendar'

/** Próximos horários exibidos de cara; o resto fica recolhido (o cliente pode ter até 60). */
const VISIVEIS = 10

export const metadata: Metadata = { title: 'Agendamentos futuros' }

export default function HorariosPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <Suspense fallback={<Carregando />}>
        <Horarios />
      </Suspense>
    </div>
  )
}

async function Horarios() {
  const profile = await exigirPerfil()
  const supabase = await createClient()
  // RLS garante que só os dados do próprio cliente voltam
  const [proximos, barbeiros] = await Promise.all([
    proximosAgendamentos(supabase, profile.id),
    listarBarbeiros(supabase),
  ])
  const nomeBarbeiro = (id: string) => barbeiros.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro'

  const itemProximo = (a: (typeof proximos)[number]) => {
    const servico = a.services?.nome ?? 'Serviço'
    const quando = `${formatarDataAmigavel(dataSP(a.data_hora_inicio))} às ${formatarHora(a.data_hora_inicio)}`
    return (
      <li key={a.id} className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold first-letter:uppercase">{quando}</p>
            <p className="text-sm text-zinc-400">
              {servico} com {nomeBarbeiro(a.barber_id)}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
              a.tipo === 'pacote' ? 'bg-amber-400/10 text-amber-400' : 'bg-zinc-800 text-zinc-300'
            }`}
          >
            {a.tipo === 'pacote' ? 'Pacote' : 'Avulso'}
          </span>
        </div>
        {podeClienteCancelar(a.data_hora_inicio) ? (
          <CancelarAgendamento id={a.id} descricao={`${servico} de ${quando.toLowerCase()}`} />
        ) : (
          <p className="text-xs text-zinc-500">
            Faltam menos de {HORAS_MINIMAS_CANCELAMENTO} horas: para cancelar, fale com a barbearia.
          </p>
        )}
      </li>
    )
  }

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <CalendarClock className="size-5 text-amber-400" aria-hidden />
          Agendamentos futuros
          {proximos.length > 0 && (
            <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs font-medium text-zinc-300 tabular-nums">
              {proximos.length}
            </span>
          )}
        </h1>
        {proximos.length < MAX_AGENDAMENTOS_CLIENTE && <BotaoAgendar variante="discreto" />}
      </header>

      {proximos.length ? (
        <>
          <ul className="space-y-2">{proximos.slice(0, VISIVEIS).map(itemProximo)}</ul>
          {proximos.length > VISIVEIS && (
            <details className="group rounded-2xl border border-zinc-800 bg-zinc-900/40">
              <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-400">
                Ver todos os horários marcados ({proximos.length})
              </summary>
              <ul className="space-y-2 p-2">{proximos.slice(VISIVEIS).map(itemProximo)}</ul>
            </details>
          )}
        </>
      ) : (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-500">
          Nenhum horário marcado.
        </p>
      )}
    </section>
  )
}
