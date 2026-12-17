import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { Settings2 } from 'lucide-react'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Esqueleto } from '@/components/admin/estado-consulta'
import { AgendaEquipe } from '@/components/agenda/agenda-equipe'

export const metadata: Metadata = { title: 'Agenda' }

// Casca estática (abre na hora pela barra inferior); os dados são buscados no navegador, com cache.
export default function AgendaPage() {
  return (
    <div className="space-y-4">
      <VoltarEquipe />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Agenda</h1>
        <Link
          href="/admin/agenda/expediente"
          className="flex items-center gap-1.5 rounded-xl border border-zinc-800 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-700"
        >
          <Settings2 className="size-4" aria-hidden />
          Expediente e folgas
        </Link>
      </div>
      <Suspense fallback={<Esqueleto className="h-[70vh]" />}>
        <AgendaEquipe />
      </Suspense>
    </div>
  )
}
