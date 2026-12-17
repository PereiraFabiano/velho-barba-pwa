import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { UserPlus } from 'lucide-react'
import { VoltarEquipe } from '@/components/ui/voltar'
import { EsqueletoLista } from '@/components/admin/estado-consulta'
import { ListaClientes } from '@/components/admin/lista-clientes'

export const metadata: Metadata = { title: 'Clientes' }

// Casca estática (abre na hora pela barra inferior); a lista é buscada no navegador, com cache.
export default function ClientesPage() {
  return (
    <div className="space-y-4">
      <VoltarEquipe />
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Clientes</h1>
        <Link
          href="/admin/clientes/novo"
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
        >
          <UserPlus className="size-4" aria-hidden />
          Novo cliente
        </Link>
      </div>
      <Suspense fallback={<EsqueletoLista />}>
        <ListaClientes />
      </Suspense>
    </div>
  )
}
