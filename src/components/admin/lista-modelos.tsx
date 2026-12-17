'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { CalendarClock, Infinity as InfinityIcon, Pencil } from 'lucide-react'
import { useConsulta } from '@/lib/cache-consultas'
import { consultaModelos } from '@/lib/consultas-equipe'
import { formatarDias, formatarMoeda } from '@/lib/format'
import { Aviso } from '@/components/ui/form'
import { AlternarModelo } from '@/components/admin/alternar-modelo'
import { EsqueletoLista, FalhaConsulta } from '@/components/admin/estado-consulta'

export function ListaModelos() {
  const salvo = useSearchParams().get('salvo')
  const consulta = useConsulta(consultaModelos)
  const falha = consulta.erro && (
    <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />
  )
  if (!consulta.dados) return falha || <EsqueletoLista linhas={3} texto="Carregando pacotes" />
  const modelos = consulta.dados

  return (
    <div className="space-y-3">
      {salvo && <Aviso tipo="sucesso">{salvo === 'novo' ? 'Modelo criado.' : 'Modelo atualizado.'}</Aviso>}
      {falha}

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
