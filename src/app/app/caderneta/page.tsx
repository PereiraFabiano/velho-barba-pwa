import type { Metadata } from 'next'
import { Suspense } from 'react'
import { BookOpen } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { totalDaCaderneta } from '@/lib/caderneta'
import { cadernetaEmAberto } from '@/lib/dados'
import { formatarMoeda } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { ItensCaderneta } from '@/components/ui/itens-caderneta'
import { Voltar } from '@/components/ui/voltar'

export const metadata: Metadata = { title: 'Minha caderneta' }

export default function CadernetaPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <section className="space-y-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <BookOpen className="size-5 text-amber-400" aria-hidden />
            Minha caderneta
          </h1>
          <p className="text-sm text-zinc-500">O que você consumiu na barbearia para pagar depois.</p>
        </div>
        <Suspense fallback={<Carregando />}>
          <Caderneta />
        </Suspense>
      </section>
    </div>
  )
}

async function Caderneta() {
  const profile = await exigirPerfil()
  const supabase = await createClient()
  // RLS garante que só os dados do próprio cliente voltam
  const itens = await cadernetaEmAberto(supabase, profile.id)

  if (!itens.length) {
    return (
      <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-500">
        Nada em aberto na sua caderneta.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-5">
        <p className="text-sm text-zinc-400">Valor em aberto</p>
        <p className="mt-1 text-3xl font-semibold text-amber-300 tabular-nums">{formatarMoeda(totalDaCaderneta(itens))}</p>
        <p className="mt-1 text-xs text-zinc-500">O pagamento é feito direto com a barbearia.</p>
      </div>
      <ItensCaderneta itens={itens} />
    </div>
  )
}
