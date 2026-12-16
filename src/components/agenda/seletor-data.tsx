'use client'

import { useRouter } from 'next/navigation'
import { useTransicao } from '@/components/agenda/transicao'

/**
 * Campo de data que navega ao mudar (mantendo os demais filtros da URL).
 * Dentro da agenda usa a transição dela (indicador de carregamento imediato).
 */
export function SeletorData({
  valor,
  base,
  extras,
  min,
  max,
  rotulo = 'Escolher data',
}: {
  valor: string
  base: string
  extras: Record<string, string>
  min?: string
  max?: string
  rotulo?: string
}) {
  const router = useRouter()
  const transicao = useTransicao()
  return (
    <input
      type="date"
      value={valor}
      min={min}
      max={max}
      aria-label={rotulo}
      title={rotulo}
      onChange={(e) => {
        const v = e.target.value
        if (!v || (min && v < min) || (max && v > max)) return
        const href = `${base}?${new URLSearchParams({ ...extras, data: v }).toString()}`
        if (transicao) transicao.navegar(href)
        else router.push(href)
      }}
      className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 [color-scheme:dark] outline-none focus:border-amber-500"
    />
  )
}
