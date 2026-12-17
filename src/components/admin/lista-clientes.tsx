'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Search } from 'lucide-react'
import { useConsulta } from '@/lib/cache-consultas'
import { consultaClientes, filtrarClientes } from '@/lib/consultas-equipe'
import { formatarTelefone } from '@/lib/format'
import { IndicadorLink } from '@/components/agenda/indicador-link'
import { EsqueletoLista, FalhaConsulta } from '@/components/admin/estado-consulta'

/** Linhas desenhadas de uma vez; a busca olha a lista inteira. */
export const MAX_VISIVEIS = 100

export function CampoBuscaCliente({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-zinc-500"
        aria-hidden
      />
      <input
        type="search"
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        maxLength={60}
        autoComplete="off"
        placeholder="Buscar por nome ou telefone"
        aria-label="Buscar cliente"
        className="block w-full rounded-xl border border-zinc-800 bg-zinc-900 py-3 pr-4 pl-11 text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30"
      />
    </div>
  )
}

export function RestoDaLista({ total }: { total: number }) {
  if (total <= MAX_VISIVEIS) return null
  return (
    <p className="text-center text-xs text-zinc-500">
      Mostrando {MAX_VISIVEIS} de {total}. Use a busca para encontrar os demais.
    </p>
  )
}

/** Lista de clientes com busca na memória: filtra a cada letra, sem ida ao servidor. */
export function ListaClientes() {
  const [q, setQ] = useState('')
  const consulta = useConsulta(consultaClientes)
  const clientes = filtrarClientes(consulta.dados ?? [], q)
  const falha = consulta.erro && (
    <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />
  )

  return (
    <div className="space-y-3">
      <CampoBuscaCliente valor={q} aoMudar={setQ} />
      {falha}

      {!consulta.dados ? (
        !falha && <EsqueletoLista texto="Carregando clientes" />
      ) : !clientes.length ? (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          {q ? `Nenhum cliente encontrado para "${q}".` : 'Nenhum cliente cadastrado ainda.'}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {clientes.slice(0, MAX_VISIVEIS).map((c) => {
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
                  <IndicadorLink />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <RestoDaLista total={clientes.length} />
    </div>
  )
}
