import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { Plus, Scissors } from 'lucide-react'
import { VoltarEquipe } from '@/components/ui/voltar'
import { EsqueletoLista } from '@/components/admin/estado-consulta'
import { ListaModelos } from '@/components/admin/lista-modelos'

export const metadata: Metadata = { title: 'Modelos de pacote' }

// Casca estática (abre na hora pela barra inferior); a lista é buscada no navegador, com cache.
export default function PacotesPage() {
  return (
    <div className="space-y-5">
      <VoltarEquipe />
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Modelos de pacote</h1>
          <p className="text-sm text-zinc-500">Pacotes prontos para vender em 1 toque.</p>
        </div>
        <Link
          href="/admin/pacotes/novo"
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
        >
          <Plus className="size-4" aria-hidden />
          Novo
        </Link>
      </div>
      <Link
        href="/admin/servicos"
        className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-sm transition hover:border-zinc-700"
      >
        <Scissors className="size-4 text-amber-400" aria-hidden />
        <span className="flex-1">Serviços, preços avulsos e durações</span>
        <span className="text-amber-400">Abrir</span>
      </Link>
      <Suspense fallback={<EsqueletoLista linhas={3} />}>
        <ListaModelos />
      </Suspense>
    </div>
  )
}
