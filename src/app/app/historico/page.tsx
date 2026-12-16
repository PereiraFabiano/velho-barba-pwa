import type { Metadata } from 'next'
import { Suspense } from 'react'
import { History } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { historicoDoCliente } from '@/lib/dados'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { ListaHistorico } from '@/components/ui/historico'

export const metadata: Metadata = { title: 'Histórico' }

export default function HistoricoPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <section className="space-y-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <History className="size-5 text-amber-400" aria-hidden />
            Histórico
          </h1>
          <p className="text-sm text-zinc-500">Atendimentos e movimentações dos seus pacotes.</p>
        </div>
        <Suspense fallback={<Carregando />}>
          <Historico />
        </Suspense>
      </section>
    </div>
  )
}

async function Historico() {
  const profile = await exigirPerfil()
  const supabase = await createClient()
  // RLS garante que só os dados do próprio cliente voltam
  const historico = await historicoDoCliente(supabase, profile.id, 50)
  return <ListaHistorico itens={historico} vazio="Seus atendimentos aparecerão aqui." />
}
