'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CalendarDays, LayoutDashboard, Package, Users, Wallet } from 'lucide-react'

const ITENS = [
  { href: '/admin', rotulo: 'Painel', Icone: LayoutDashboard, exato: true },
  { href: '/admin/agenda', rotulo: 'Agenda', Icone: CalendarDays, exato: false },
  { href: '/admin/clientes', rotulo: 'Clientes', Icone: Users, exato: false },
  { href: '/admin/pacotes', rotulo: 'Pacotes', Icone: Package, exato: false },
] as const

/** Só para o admin (a página e o banco também barram o barbeiro). */
const FINANCEIRO = { href: '/admin/financeiro', rotulo: 'Financeiro', Icone: Wallet, exato: false } as const

/** Barra de navegação inferior da equipe (alcance do polegar no celular). */
export function NavEquipe({ admin }: { admin: boolean }) {
  const pathname = usePathname()
  const itens = admin ? [...ITENS, FINANCEIRO] : ITENS
  return (
    <nav
      aria-label="Navegação da equipe"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className={`mx-auto grid max-w-3xl ${admin ? 'grid-cols-5' : 'grid-cols-4'}`}>
        {itens.map(({ href, rotulo, Icone, exato }) => {
          const ativo = exato ? pathname === href : pathname.startsWith(href)
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={ativo ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 py-2.5 text-xs transition ${
                  ativo ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icone className="size-5" aria-hidden />
                {rotulo}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
