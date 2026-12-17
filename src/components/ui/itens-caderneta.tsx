import type { ReactNode } from 'react'
import { Beer, Scissors, ShoppingBag } from 'lucide-react'
import { saldoDoItem, type ItemCaderneta } from '@/lib/caderneta'
import { formatarData, formatarMoeda } from '@/lib/format'

const TIPO = {
  servico: { rotulo: 'Serviço', Icone: Scissors },
  produto: { rotulo: 'Produto', Icone: ShoppingBag },
  bebida: { rotulo: 'Bebida', Icone: Beer },
} as const

/** Extrato dos itens em aberto da caderneta (ficha do cliente e área do cliente). */
export function ItensCaderneta({
  itens,
  acao,
}: {
  itens: ItemCaderneta[]
  acao?: (item: ItemCaderneta) => ReactNode
}) {
  return (
    <ul className="divide-y divide-zinc-800 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/40">
      {itens.map((item) => {
        const { rotulo, Icone } = TIPO[item.tipo]
        return (
          <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
            <Icone className="size-4 shrink-0 text-amber-400" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {item.quantidade > 1 && `${item.quantidade}x `}
                {item.descricao}
              </p>
              <p className="text-xs text-zinc-500">
                {formatarData(item.data_hora)} · {rotulo}
                {item.valor_abatido_centavos > 0 && ` · ${formatarMoeda(item.valor_abatido_centavos)} já pago`}
              </p>
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums">{formatarMoeda(saldoDoItem(item))}</span>
            {acao?.(item)}
          </li>
        )
      })}
    </ul>
  )
}
