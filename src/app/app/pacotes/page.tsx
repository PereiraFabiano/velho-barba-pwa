import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Package, Scissors } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { pacotesDoCliente, servicosAtivos, type PacoteCliente } from '@/lib/dados'
import { formatarMoeda } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { BarraCreditos, DataPagamento, Validade } from '@/components/ui/creditos'

export const metadata: Metadata = { title: 'Meus pacotes' }

export default function PacotesPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <Suspense fallback={<Carregando />}>
        <Pacotes />
      </Suspense>
    </div>
  )
}

async function Pacotes() {
  const profile = await exigirPerfil()
  const supabase = await createClient()
  // RLS garante que só os dados do próprio cliente voltam
  const pacotes = await pacotesDoCliente(supabase, profile.id)
  const ativos = pacotes.filter((p) => p.status === 'ativo')

  return (
    <section className="space-y-4">
      <h1 className="flex items-center gap-2 text-lg font-semibold">
        <Package className="size-5 text-amber-400" aria-hidden />
        {ativos.length > 1 ? 'Meus pacotes' : 'Meu pacote'}
      </h1>
      {ativos.length ? ativos.map((p) => <CardPacote key={p.id} pacote={p} />) : <SemPacote />}
    </section>
  )
}

function CardPacote({ pacote }: { pacote: PacoteCliente }) {
  return (
    <article className="space-y-5 rounded-2xl border border-amber-500/20 bg-gradient-to-b from-zinc-900 to-zinc-900/40 p-5">
      <header className="space-y-1.5">
        <h2 className="text-lg font-semibold">{pacote.nome}</h2>
        <DataPagamento data={pacote.data_pagamento} />
        <Validade vencimento={pacote.data_vencimento} />
      </header>
      <div className="space-y-5">
        {pacote.creditos.map((c) => (
          <BarraCreditos key={c.service_id} credito={c} />
        ))}
      </div>
    </article>
  )
}

async function SemPacote() {
  const supabase = await createClient()
  const servicos = await servicosAtivos(supabase)

  return (
    <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
      <p className="text-sm text-zinc-400">
        Você não tem pacote ativo no momento. Agende um serviço avulso ou peça um pacote ao seu barbeiro.
      </p>
      {servicos.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {servicos.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <Scissors className="size-4 shrink-0 text-amber-400" aria-hidden />
              <span className="flex-1">
                <span className="block font-medium">{s.nome}</span>
                <span className="block text-xs text-zinc-500">{s.duracao_minutos} min</span>
              </span>
              <span className="font-semibold text-zinc-200">{formatarMoeda(s.preco_avulso_centavos)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
