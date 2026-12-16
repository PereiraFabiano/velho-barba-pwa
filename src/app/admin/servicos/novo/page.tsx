import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireRole } from '@/lib/auth'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { ServicoForm } from '../servico-form'

export const metadata: Metadata = { title: 'Novo serviço' }

export default function NovoServicoPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/admin/servicos">Serviços</Voltar>
      <h1 className="text-lg font-semibold">Novo serviço</h1>
      <Suspense fallback={<Carregando />}>
        <Formulario />
      </Suspense>
    </div>
  )
}

async function Formulario() {
  await requireRole(['admin'])
  return <ServicoForm />
}
