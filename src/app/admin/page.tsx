import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { Beer, Scissors, Search, ShoppingBag, UserPlus } from 'lucide-react'
import { BotaoProdutos } from '@/components/admin/lancar-produtos'
import { EsqueletoPainel, Painel } from '@/components/admin/painel'

export const metadata: Metadata = { title: 'Painel' }

// Casca estática (abre na hora pela barra inferior); os números são buscados no navegador, com cache.
export default function AdminHome() {
  return (
    <div className="space-y-7">
      <h1 className="text-lg font-semibold">Painel</h1>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          href="/admin/clientes"
          className="flex items-center gap-3 rounded-2xl bg-amber-500 px-5 py-4 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99]"
        >
          <Search className="size-5" aria-hidden />
          Atender cliente
        </Link>
        <BotaoProdutos className="flex w-full items-center gap-3 rounded-2xl border border-amber-500/50 px-5 py-4 font-semibold text-amber-300 transition hover:bg-amber-500/10 active:scale-[0.99]">
          <Beer className="size-5" aria-hidden />
          Vender produto / bebida
        </BotaoProdutos>
        <Link
          href="/admin/clientes/novo"
          className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-5 py-4 font-semibold transition hover:border-zinc-700 active:scale-[0.99] sm:col-span-2"
        >
          <UserPlus className="size-5 text-amber-400" aria-hidden />
          Cadastrar cliente da caderneta
        </Link>
        <Link
          href="/admin/servicos"
          className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-5 py-4 font-semibold transition hover:border-zinc-700 active:scale-[0.99]"
        >
          <Scissors className="size-5 text-amber-400" aria-hidden />
          <span className="min-w-0 flex-1">
            Serviços e preços
            <span className="block text-xs font-normal text-zinc-500">Cadastrar, editar valor e duração, desativar</span>
          </span>
        </Link>
        <Link
          href="/admin/produtos"
          className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-5 py-4 font-semibold transition hover:border-zinc-700 active:scale-[0.99]"
        >
          <ShoppingBag className="size-5 text-amber-400" aria-hidden />
          <span className="min-w-0 flex-1">
            Produtos e bebidas
            <span className="block text-xs font-normal text-zinc-500">Cadastrar, editar valor, desativar</span>
          </span>
        </Link>
      </div>

      <Suspense fallback={<EsqueletoPainel />}>
        <Painel />
      </Suspense>
    </div>
  )
}
