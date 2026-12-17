import Link from 'next/link'
import { CalendarPlus } from 'lucide-react'

/** Botão de agendamento da área do cliente: `destaque` (CTA principal da home) ou `discreto` (atalho nas telas internas). */
export function BotaoAgendar({ variante = 'destaque' }: { variante?: 'destaque' | 'discreto' }) {
  if (variante === 'discreto') {
    return (
      <Link
        href="/app/agendar"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 px-3 py-2 text-sm font-medium text-amber-400 transition hover:bg-amber-500/10 active:scale-95"
      >
        <CalendarPlus className="size-4" aria-hidden />
        Agendar
      </Link>
    )
  }
  return (
    <Link
      href="/app/agendar"
      // Traz a tela de agendamento (com serviços, barbeiros e créditos) antes do toque: abre na hora
      prefetch={true}
      className="flex items-center justify-center gap-2 rounded-2xl bg-amber-500 px-4 py-4 text-lg font-semibold text-zinc-950 shadow-lg shadow-amber-500/10 transition hover:bg-amber-400 active:scale-[0.99]"
    >
      <CalendarPlus className="size-6" aria-hidden />
      Agendar horário
    </Link>
  )
}
