import type { Metadata } from 'next'
import { Suspense } from 'react'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Esqueleto } from '@/components/admin/estado-consulta'
import { Lembretes } from '@/components/admin/lembretes'

export const metadata: Metadata = { title: 'Lembretes' }

// Casca estática; a lista do turno é buscada no navegador, com cache (só admin — o banco recusa os demais).
export default function LembretesPage() {
  return (
    <div className="space-y-4">
      <VoltarEquipe />
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">Lembretes</h1>
        <p className="text-sm text-zinc-400">
          Envie pelo WhatsApp o lembrete com o link para o cliente confirmar ou cancelar.
        </p>
      </div>
      <Suspense fallback={<Esqueleto className="h-[50vh]" />}>
        <Lembretes />
      </Suspense>
    </div>
  )
}
