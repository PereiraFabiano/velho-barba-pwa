'use client'

import { useRouter } from 'next/navigation'

/** Campo de data que navega ao mudar (mantendo os demais filtros da URL). */
export function SeletorData({ valor, base, extras }: { valor: string; base: string; extras: Record<string, string> }) {
  const router = useRouter()
  return (
    <input
      type="date"
      value={valor}
      aria-label="Escolher data"
      onChange={(e) => {
        if (!e.target.value) return
        const q = new URLSearchParams({ ...extras, data: e.target.value })
        router.push(`${base}?${q.toString()}`)
      }}
      className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 [color-scheme:dark] outline-none focus:border-amber-500"
    />
  )
}
