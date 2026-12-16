import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { CalendarClock, Infinity as InfinityIcon, Pencil, Plus, Scissors } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { modelosDePacote } from '@/lib/dados'
import { formatarDias, formatarMoeda } from '@/lib/format'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { AlternarModelo } from '@/components/admin/alternar-modelo'

export const metadata: Metadata = { title: 'Modelos de pacote' }

export default function PacotesPage(props: PageProps<'/admin/pacotes'>) {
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
      <Suspense fallback={<Carregando />}>
        <ListaModelos searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

async function ListaModelos({ searchParams }: Pick<PageProps<'/admin/pacotes'>, 'searchParams'>) {
  const { salvo } = await searchParams
  const supabase = await createClient()
  const modelos = await modelosDePacote(supabase, { apenasAtivos: false })

  return (
    <div className="space-y-3">
      {salvo && <Aviso tipo="sucesso">{salvo === 'novo' ? 'Modelo criado.' : 'Modelo atualizado.'}</Aviso>}

      {!modelos.length ? (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhum modelo ainda. Crie o primeiro — ex.: &quot;3 Barbas + 1 Cabelo e Barba&quot;.
        </p>
      ) : (
        <ul className="space-y-3">
          {modelos.map((m) => (
            <li
              key={m.id}
              className={`rounded-2xl border p-4 transition ${
                m.ativo ? 'border-zinc-800 bg-zinc-900/60' : 'border-zinc-900 bg-zinc-950 opacity-60'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="font-medium">{m.nome}</h2>
                  <p className="text-xl font-semibold text-amber-400">{formatarMoeda(m.preco_centavos)}</p>
                </div>
                <AlternarModelo id={m.id} ativo={m.ativo} nome={m.nome} />
              </div>

              <ul className="mt-3 flex flex-wrap gap-1.5">
                {m.itens.map((i) => (
                  <li key={i.service_id} className="rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300">
                    {i.quantidade}x {i.nome}
                  </li>
                ))}
              </ul>

              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="flex items-center gap-1.5 text-xs text-zinc-500">
                  {m.tem_validade && m.validade_dias ? (
                    <>
                      <CalendarClock className="size-3.5" aria-hidden />
                      Validade de {formatarDias(m.validade_dias)}
                    </>
                  ) : (
                    <>
                      <InfinityIcon className="size-3.5" aria-hidden />
                      Sem prazo
                    </>
                  )}
                  {!m.ativo && <span className="ml-1 text-zinc-400">· inativo</span>}
                </p>
                <Link
                  href={`/admin/pacotes/${m.id}`}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-700"
                >
                  <Pencil className="size-3.5" aria-hidden />
                  Editar
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
