import { Scissors } from 'lucide-react'

export function Logo({ compacto = false }: { compacto?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-10 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400">
        <Scissors className="size-5" aria-hidden />
      </span>
      {!compacto && (
        <span className="leading-tight">
          <span className="block font-semibold tracking-wide text-zinc-100">Velho Barba</span>
          <span className="block text-xs uppercase tracking-[0.2em] text-amber-400/80">Barbearia</span>
        </span>
      )}
    </div>
  )
}
