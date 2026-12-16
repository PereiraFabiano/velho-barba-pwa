'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'

/** Área de conteúdo da equipe: a agenda (planner) usa a largura do notebook; o resto, coluna estreita. */
export function ConteudoEquipe({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const largura = pathname === '/admin/agenda' ? 'max-w-7xl' : pathname === '/admin/financeiro' ? 'max-w-5xl' : 'max-w-3xl'
  return <main className={`mx-auto px-4 pt-5 pb-28 sm:px-5 ${largura}`}>{children}</main>
}
