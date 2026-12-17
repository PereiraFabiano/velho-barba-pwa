import type { Metadata } from 'next'
import { Suspense } from 'react'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Esqueleto } from '@/components/admin/estado-consulta'
import { Financeiro } from '@/components/admin/financeiro'

export const metadata: Metadata = { title: 'Financeiro' }

// Casca estática (abre na hora pela barra inferior); os números são buscados no navegador, com cache.
export default function FinanceiroPage() {
  return (
    <div className="space-y-5">
      <VoltarEquipe />
      <h1 className="text-lg font-semibold">Financeiro</h1>
      <Suspense fallback={<Esqueleto className="h-[60vh]" />}>
        <Financeiro />
      </Suspense>
    </div>
  )
}
