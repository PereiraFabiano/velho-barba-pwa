import type { ReactNode } from 'react'
import { BookOpen, Check, RotateCcw, Scissors } from 'lucide-react'
import { formatarData, formatarHora } from '@/lib/format'
import type { ItemHistorico } from '@/types/database'

const ROTULOS: Record<ItemHistorico['tipo'], string> = {
  consumo: 'Pacote',
  migracao_inicial: 'Caderneta',
  estorno: 'Estorno',
  avulso: 'Avulso',
}

/** Lista cronológica (mais recente primeiro) de serviços realizados e estornos. */
export function ListaHistorico({
  itens,
  vazio = 'Nenhum serviço registrado ainda.',
  acao,
}: {
  itens: ItemHistorico[]
  vazio?: string
  /** Slot para ações por item (ex.: botão Estornar na área da equipe). */
  acao?: (item: ItemHistorico) => ReactNode
}) {
  if (!itens.length) {
    return <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-500">{vazio}</p>
  }

  return (
    <ol className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
      {itens.map((item) => {
        const estorno = item.tipo === 'estorno'
        const caderneta = item.tipo === 'migracao_inicial'
        const Icone = estorno ? RotateCcw : caderneta ? BookOpen : item.tipo === 'avulso' ? Scissors : Check
        return (
          <li key={`${item.tipo}-${item.id}`} className="flex gap-3 px-4 py-3">
            <span
              className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${
                estorno ? 'bg-red-500/10 text-red-400' : 'bg-amber-400/10 text-amber-400'
              }`}
            >
              <Icone className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className={`font-medium ${item.estornado ? 'text-zinc-500 line-through' : ''}`}>
                  {estorno ? `Estorno · ${item.servico}` : item.servico}
                  {item.quantidade > 1 && <span className="text-zinc-400"> ×{item.quantidade}</span>}
                </p>
                <time dateTime={item.data_hora} className="shrink-0 text-xs text-zinc-500">
                  {formatarData(item.data_hora)}
                  {!caderneta && ` ${formatarHora(item.data_hora)}`}
                </time>
              </div>
              <p className="text-sm text-zinc-500">
                {caderneta ? 'Já utilizado na caderneta' : (item.barbeiro ?? 'Barbeiro não informado')}
                {' · '}
                {ROTULOS[item.tipo]}
                {item.pacote && !caderneta && <span className="text-zinc-600"> · {item.pacote}</span>}
              </p>
              {item.estornado && <p className="text-xs text-red-400/80">Estornado — crédito devolvido</p>}
              {item.observacao && <p className="mt-1 text-xs text-zinc-400">“{item.observacao}”</p>}
            </div>
            {acao?.(item)}
          </li>
        )
      })}
    </ol>
  )
}
