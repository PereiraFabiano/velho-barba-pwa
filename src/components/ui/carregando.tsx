import { Loader2 } from 'lucide-react'

export function Carregando({ texto = 'Carregando...' }: { texto?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-500">
      <Loader2 className="size-4 animate-spin text-amber-400" aria-hidden />
      {texto}
    </div>
  )
}
