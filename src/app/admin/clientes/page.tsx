import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { Suspense } from 'react'
import { ChevronRight, Search, UserPlus } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigir } from '@/lib/dados'
import { formatarTelefone } from '@/lib/format'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Carregando } from '@/components/ui/carregando'

export const metadata: Metadata = { title: 'Clientes' }

export default function ClientesPage(props: PageProps<'/admin/clientes'>) {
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
      <Suspense fallback={<Carregando />}>
        <Lista searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

/** Remove caracteres com significado no filtro do PostgREST. */
function termoSeguro(q: string) {
  return q.replace(/[,()%*\\:"']/g, ' ').trim().slice(0, 60)
}

async function Lista({ searchParams }: Pick<PageProps<'/admin/clientes'>, 'searchParams'>) {
  const { q: qBruto } = await searchParams
  const q = typeof qBruto === 'string' ? termoSeguro(qBruto) : ''
  const digitos = q.replace(/\D/g, '')

  const supabase = await createClient()
  let query = supabase
    .from('profiles')
    .select('id, nome_completo, telefone, auth_user_id, client_packages!client_packages_client_id_fkey(status)')
    .eq('role', 'client')
    .eq('ativo', true)
    .order('nome_completo')
    .limit(100)
  if (q) {
    query =
      digitos.length >= 3 && digitos.length === q.replace(/\s/g, '').length
        ? query.ilike('telefone', `%${digitos}%`)
        : query.ilike('nome_completo', `%${q}%`)
  }
  const clientes = exigir(await query, 'clientes')

  return (
    <div className="space-y-3">
      <Form action="/admin/clientes" className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-zinc-500" aria-hidden />
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Buscar por nome ou telefone"
          aria-label="Buscar cliente"
          className="block w-full rounded-xl border border-zinc-800 bg-zinc-900 py-3 pr-4 pl-11 text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30"
        />
      </Form>

      {!clientes.length ? (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          {q ? `Nenhum cliente encontrado para "${q}".` : 'Nenhum cliente cadastrado ainda.'}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {clientes.map((c) => {
            const ativos = c.client_packages.filter((p) => p.status === 'ativo').length
            return (
              <li key={c.id}>
                <Link
                  href={`/admin/clientes/${c.id}`}
                  className="flex items-center gap-3 px-4 py-3 transition hover:bg-zinc-900 active:bg-zinc-800"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{c.nome_completo}</p>
                    <p className="text-sm text-zinc-500">{formatarTelefone(c.telefone) || 'Sem telefone'}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {ativos > 0 ? (
                      <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-xs font-medium text-amber-400">
                        {ativos === 1 ? 'Pacote ativo' : `${ativos} pacotes`}
                      </span>
                    ) : (
                      <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-500">Sem pacote</span>
                    )}
                    {!c.auth_user_id && <span className="text-[11px] text-zinc-500">Sem app</span>}
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-zinc-600" aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
