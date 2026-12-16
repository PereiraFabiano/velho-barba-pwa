import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'

export function Voltar({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="-ml-1 inline-flex items-center gap-1 py-1 text-sm text-zinc-400 hover:text-zinc-200">
      <ChevronLeft className="size-4" aria-hidden />
      {children}
    </Link>
  )
}

/**
 * Topo das telas internas da equipe: sempre `< Início` (painel /admin) e, quando houver,
 * o voltar contextual ao lado (ex.: `< Início · < Clientes`).
 */
export function VoltarEquipe({ href, children }: { href?: string; children?: ReactNode }) {
  return (
    <nav aria-label="Voltar" className="flex flex-wrap items-center gap-x-2">
      <Voltar href="/admin">Início</Voltar>
      {href && (
        <>
          <span className="text-zinc-700" aria-hidden>
            ·
          </span>
          <Voltar href={href}>{children}</Voltar>
        </>
      )}
    </nav>
  )
}
