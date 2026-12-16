import type { Metadata } from 'next'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { modelosDePacote, servicosAtivos } from '@/lib/dados'
import { Carregando } from '@/components/ui/carregando'
import { VoltarEquipe } from '@/components/ui/voltar'
import { PreCadastroForm } from './pre-cadastro-form'

export const metadata: Metadata = { title: 'Novo cliente' }

export default function NovoClientePage() {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/clientes">Clientes</VoltarEquipe>
      <div>
        <h1 className="text-lg font-semibold">Novo cliente</h1>
        <p className="text-sm text-zinc-500">
          Para quem ainda não baixou o app. Depois é só mandar o convite pelo WhatsApp.
        </p>
      </div>
      <Suspense fallback={<Carregando />}>
        <Formulario />
      </Suspense>
    </div>
  )
}

async function Formulario() {
  const supabase = await createClient()
  const [servicos, modelos] = await Promise.all([
    servicosAtivos(supabase),
    modelosDePacote(supabase, { apenasAtivos: true }),
  ])
  return <PreCadastroForm servicos={servicos} modelos={modelos} />
}
