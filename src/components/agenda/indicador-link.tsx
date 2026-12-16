'use client'

import { useLinkStatus } from 'next/link'
import { ChevronRight, Loader2 } from 'lucide-react'

/**
 * Seta no fim de um link de etapa que vira spinner assim que o toque é registrado
 * (enquanto o servidor monta a próxima etapa). Tamanho fixo: sem pulo de layout.
 */
export function IndicadorLink() {
  const { pending } = useLinkStatus()
  return pending ? (
    <Loader2 className="size-4 shrink-0 animate-spin text-amber-400" aria-label="Carregando" />
  ) : (
    <ChevronRight className="size-4 shrink-0 text-zinc-600" aria-hidden />
  )
}
