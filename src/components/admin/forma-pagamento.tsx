'use client'

import { BookOpen } from 'lucide-react'
import { FORMAS_PAGAMENTO } from '@/lib/format'
import type { FormaPagamento } from '@/types/database'

export type FormaOuCaderneta = FormaPagamento | 'caderneta'

export const FORMAS = Object.keys(FORMAS_PAGAMENTO) as FormaPagamento[]

/** Pix / Dinheiro / Crédito / Débito e, com `aoEscolherCaderneta`, "Lançar na caderneta (pagar depois)". */
export function EscolhaForma({
  valor,
  aoMudar,
  aoEscolherCaderneta,
}: {
  valor: FormaOuCaderneta | null
  aoMudar: (f: FormaPagamento) => void
  aoEscolherCaderneta?: () => void
}) {
  const classe = (ativo: boolean) =>
    `rounded-lg border px-3 py-2.5 text-sm transition active:scale-95 ${
      ativo
        ? 'border-amber-500 bg-amber-500/10 font-semibold text-amber-300'
        : 'border-zinc-800 bg-zinc-900 text-zinc-400'
    }`
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-zinc-300">Forma de pagamento</legend>
      <div role="radiogroup" className="grid grid-cols-2 gap-2">
        {FORMAS.map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={valor === f}
            onClick={() => aoMudar(f)}
            className={classe(valor === f)}
          >
            {FORMAS_PAGAMENTO[f]}
          </button>
        ))}
        {aoEscolherCaderneta && (
          <button
            type="button"
            role="radio"
            aria-checked={valor === 'caderneta'}
            onClick={aoEscolherCaderneta}
            className={`col-span-2 flex items-center justify-center gap-2 ${classe(valor === 'caderneta')}`}
          >
            <BookOpen className="size-4" aria-hidden />
            Lançar na caderneta (pagar depois)
          </button>
        )}
      </div>
    </fieldset>
  )
}
