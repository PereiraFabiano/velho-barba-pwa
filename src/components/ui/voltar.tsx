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
