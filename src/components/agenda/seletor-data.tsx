'use client'

import { useRouter } from 'next/navigation'
import { useNavegacaoLocal } from '@/components/agenda/navegacao-local'

/**
 * Campo de data que navega ao mudar (mantendo os demais filtros da URL).
 * Na agenda e no financeiro troca o estado local, sem recarregar a tela.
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
  const navegar = useNavegacaoLocal()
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
        if (navegar) navegar(href)
        else router.push(href)
      }}
      className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 [color-scheme:dark] outline-none focus:border-amber-500 md:flex-none"
    />
  )
}
