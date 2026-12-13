'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'

/** Área de conteúdo da equipe: a agenda (planner) usa a largura do notebook; o resto, coluna estreita. */
export function ConteudoEquipe({ children }: { children: ReactNode }) {
  const larga = usePathname() === '/admin/agenda'
  return (
    <main className={`mx-auto px-4 pt-5 pb-28 sm:px-5 ${larga ? 'max-w-7xl' : 'max-w-3xl'}`}>{children}</main>
  )
}
