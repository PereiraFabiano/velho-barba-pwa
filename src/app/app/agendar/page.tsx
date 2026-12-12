import type { Metadata } from 'next'
import { CalendarClock } from 'lucide-react'
import { Voltar } from '@/components/ui/voltar'

export const metadata: Metadata = { title: 'Agendar horário' }

// Placeholder até a fase de agendamento online (ver PROGRESS.md).
export default function AgendarPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center">
        <CalendarClock className="mx-auto size-10 text-amber-400" aria-hidden />
        <h1 className="text-lg font-semibold">Agendamento online em breve</h1>
        <p className="text-sm text-zinc-400">
          Em breve você poderá escolher o barbeiro, o dia e o horário por aqui. Por enquanto, fale com a barbearia
          pelo WhatsApp para marcar seu horário.
        </p>
      </div>
    </div>
  )
}
