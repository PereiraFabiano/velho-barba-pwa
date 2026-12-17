'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, useTransition, type MouseEvent } from 'react'
import { CalendarDays, LayoutDashboard, Package, Users, Wallet } from 'lucide-react'
import { precarregar } from '@/lib/cache-consultas'
import {
  consultaAgenda,
  consultaBarbeiros,
  consultaCaixa,
  consultaClientes,
  consultaModelos,
  consultaPainelDia,
  consultaPainelPacotes,
  consultaProdutos,
  consultaServicos,
} from '@/lib/consultas-equipe'
import { hojeSP } from '@/lib/format'

const ITENS = [
  { href: '/admin', rotulo: 'Painel', Icone: LayoutDashboard, exato: true },
  { href: '/admin/agenda', rotulo: 'Agenda', Icone: CalendarDays, exato: false },
  { href: '/admin/clientes', rotulo: 'Clientes', Icone: Users, exato: false },
  { href: '/admin/pacotes', rotulo: 'Pacotes', Icone: Package, exato: false },
] as const

/** Só para o admin (a página e o banco também barram o barbeiro). */
const FINANCEIRO = { href: '/admin/financeiro', rotulo: 'Financeiro', Icone: Wallet, exato: false } as const

/** Depois que a primeira tela carregou: traz os dados das outras abas, para abrirem já preenchidas. */
const ESPERA_PRECARGA_MS = 1_500

/** Barra de navegação inferior da equipe (alcance do polegar no celular). */
export function NavEquipe({ admin }: { admin: boolean }) {
  const pathname = usePathname()
  const router = useRouter()
  const [pendente, iniciar] = useTransition()
  const [alvo, setAlvo] = useState<string | null>(null)
  const itens = admin ? [...ITENS, FINANCEIRO] : ITENS

  useEffect(() => {
    const espera = window.setTimeout(() => {
      const hoje = hojeSP()
      precarregar(consultaBarbeiros)
      precarregar(consultaServicos)
      precarregar(consultaPainelDia(hoje))
      precarregar(consultaPainelPacotes)
      precarregar(consultaAgenda('semana', hoje))
      precarregar(consultaClientes)
      precarregar(consultaModelos)
      precarregar(consultaProdutos)
      if (admin) precarregar(consultaCaixa(hoje, hoje))
    }, ESPERA_PRECARGA_MS)
    return () => window.clearTimeout(espera)
  }, [admin])

  function aoTocar(e: MouseEvent<HTMLAnchorElement>, href: string) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    if (pendente && alvo === href) return // toque duplo
    setAlvo(href)
    iniciar(() => router.push(href))
  }

  return (
    <>
      {/* Indicador discreto no topo enquanto a próxima tela não chega (a atual continua visível) */}
      {pendente && (
        <div
          role="status"
          aria-label="Carregando"
          className="fixed inset-x-0 top-[env(safe-area-inset-top)] z-40 h-0.5 animate-pulse bg-amber-400"
        />
      )}
      <nav
        aria-label="Navegação da equipe"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <ul className={`mx-auto grid max-w-3xl ${admin ? 'grid-cols-5' : 'grid-cols-4'}`}>
          {itens.map(({ href, rotulo, Icone, exato }) => {
            // A aba tocada acende na hora, sem esperar a tela
            const ativo = pendente && alvo ? alvo === href : exato ? pathname === href : pathname.startsWith(href)
            return (
              <li key={href}>
                <Link
                  href={href}
                  prefetch={true}
                  onClick={(e) => aoTocar(e, href)}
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
    </>
  )
}
