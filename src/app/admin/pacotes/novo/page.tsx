import type { Metadata } from 'next'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { servicosAtivos } from '@/lib/dados'
import { Carregando } from '@/components/ui/carregando'
import { VoltarEquipe } from '@/components/ui/voltar'
import { ModeloForm } from '../modelo-form'

export const metadata: Metadata = { title: 'Novo modelo de pacote' }

export default function NovoModeloPage() {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/pacotes">Modelos</VoltarEquipe>
      <h1 className="text-lg font-semibold">Novo modelo de pacote</h1>
      <Suspense fallback={<Carregando />}>
        <Formulario />
      </Suspense>
    </div>
  )
}

async function Formulario() {
  const supabase = await createClient()
  const servicos = await servicosAtivos(supabase)
  return <ModeloForm servicos={servicos} />
}
