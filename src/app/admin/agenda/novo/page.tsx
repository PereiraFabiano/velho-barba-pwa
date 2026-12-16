import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'
import { ChevronRight, Search, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigir } from '@/lib/dados'
import { formatarTelefone } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { VoltarEquipe } from '@/components/ui/voltar'
import { AssistenteAgendamento, lerParamsAssistente, type ParamsAssistente } from '@/components/agenda/assistente'

export const metadata: Metadata = { title: 'Agendar cliente' }

/** Pré-seleção vinda da agenda (clique num horário livre) sobrevive à escolha do cliente. */
const MANTER_NA_BUSCA = ['data', 'barbeiro', 'hora']

export default function NovoAgendamentoPage({ searchParams }: PageProps<'/admin/agenda/novo'>) {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/agenda">Agenda</VoltarEquipe>
      <h1 className="text-lg font-semibold">Agendar cliente</h1>
      <Suspense fallback={<Carregando />}>
        <Novo searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

/** Remove caracteres com significado no filtro do PostgREST. */
function termoSeguro(q: string) {
  return q.replace(/[,()%*\\:"']/g, ' ').trim().slice(0, 60)
}

async function Novo({ searchParams }: Pick<PageProps<'/admin/agenda/novo'>, 'searchParams'>) {
  const sp = await searchParams
  const params = lerParamsAssistente(sp)
  const clienteId = typeof sp.cliente === 'string' && z.guid().safeParse(sp.cliente).success ? sp.cliente : null
  const supabase = await createClient()

  const cliente = clienteId
    ? await supabase
        .from('profiles')
        .select('id, nome_completo, telefone')
        .eq('id', clienteId)
        .eq('role', 'client')
        .eq('ativo', true)
        .maybeSingle()
        .then((r) => exigir(r, 'cliente_agendamento'))
    : null

  if (!cliente) {
    return <EscolherCliente params={params} q={typeof sp.q === 'string' ? termoSeguro(sp.q) : ''} />
  }

  const trocar = new URLSearchParams(
    Object.entries(params).filter(([k]) => MANTER_NA_BUSCA.includes(k)) as [string, string][],
  )

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-3">
        <UserRound className="size-4 text-amber-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-zinc-500">Cliente</p>
          <p className="truncate font-medium">{cliente.nome_completo}</p>
          {cliente.telefone && <p className="text-xs text-zinc-500">{formatarTelefone(cliente.telefone)}</p>}
        </div>
        <Link href={`/admin/agenda/novo?${trocar}`} className="rounded-lg px-2 py-1 text-sm text-amber-400 hover:bg-zinc-800">
          Trocar
        </Link>
      </div>
      <AssistenteAgendamento
        base="/admin/agenda/novo"
        fixos={{ cliente: cliente.id }}
        clienteId={cliente.id}
        equipe
        params={params}
      />
    </div>
  )
}

async function EscolherCliente({ params, q }: { params: ParamsAssistente; q: string }) {
  const supabase = await createClient()
  const digitos = q.replace(/\D/g, '')
  let consulta = supabase
    .from('profiles')
    .select('id, nome_completo, telefone')
    .eq('role', 'client')
    .eq('ativo', true)
    .order('nome_completo')
    .limit(30)
  if (q) {
    consulta =
      digitos.length >= 3 && digitos.length === q.replace(/\s/g, '').length
        ? consulta.ilike('telefone', `%${digitos}%`)
        : consulta.ilike('nome_completo', `%${q}%`)
  }
  const clientes = exigir(await consulta, 'clientes_agendamento')
  const manter = Object.entries(params).filter(([k]) => MANTER_NA_BUSCA.includes(k)) as [string, string][]

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Para qual cliente?</h2>
      <Form action="/admin/agenda/novo" className="relative">
        {manter.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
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
      {clientes.length ? (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {clientes.map((c) => (
            <li key={c.id}>
              <Link
                href={`/admin/agenda/novo?${new URLSearchParams([...manter, ['cliente', c.id]])}`}
                className="flex items-center gap-3 px-4 py-3 transition hover:bg-zinc-800/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.nome_completo}</span>
                  <span className="block text-xs text-zinc-500">{formatarTelefone(c.telefone) || 'Sem telefone'}</span>
                </span>
                <ChevronRight className="size-4 text-zinc-600" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          {q ? `Nenhum cliente encontrado para "${q}".` : 'Nenhum cliente cadastrado.'}{' '}
          <Link href="/admin/clientes/novo" className="text-amber-400 underline">
            Cadastrar cliente
          </Link>
        </p>
      )}
    </section>
  )
}
