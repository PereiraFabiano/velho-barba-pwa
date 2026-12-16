'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useTransition,
  type MouseEvent,
  type ReactNode,
} from 'react'

type Transicao = {
  /** Há uma navegação em andamento (o servidor ainda está montando a próxima tela). */
  pendente: boolean
  /** href da navegação em andamento (para o destaque otimista do item tocado). */
  alvo: string | null
  navegar: (href: string, opcoes?: { scroll?: boolean }) => void
}

const ContextoTransicao = createContext<Transicao | null>(null)

/**
 * Navegações da agenda dentro de `useTransition`: a tela atual continua visível e interativa,
 * o item tocado é destacado na hora e a área do planner mostra "Carregando..." até o servidor responder.
 */
export function ProvedorTransicao({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [pendente, iniciar] = useTransition()
  const [alvo, setAlvo] = useState<string | null>(null)

  const navegar = useCallback(
    (href: string, opcoes?: { scroll?: boolean }) => {
      setAlvo(href)
      iniciar(() => router.push(href, { scroll: opcoes?.scroll ?? true }))
    },
    [router],
  )

  const valor = useMemo(() => ({ pendente, alvo: pendente ? alvo : null, navegar }), [pendente, alvo, navegar])
  return <ContextoTransicao.Provider value={valor}>{children}</ContextoTransicao.Provider>
}

export function useTransicao() {
  return useContext(ContextoTransicao)
}

/**
 * Link que navega pela transição da agenda. Com `ativo`, troca o destaque na hora do toque
 * (o item tocado acende e o anterior apaga) sem esperar o servidor.
 */
export function LinkTransicao({
  href,
  className = '',
  classeAtivo = '',
  classeInativo = '',
  ativo,
  scroll = true,
  children,
  ...aria
}: {
  href: string
  className?: string
  classeAtivo?: string
  classeInativo?: string
  /** Item selecionado na tela atual (dia, visão, filtro). Omitido = link sem estado de seleção. */
  ativo?: boolean
  scroll?: boolean
  children: ReactNode
  title?: string
  'aria-label'?: string
  'aria-current'?: 'page' | 'date'
}) {
  const t = useTransicao()
  const tocado = Boolean(t?.alvo && t.alvo === href)
  const marcado = ativo === undefined ? undefined : t?.alvo ? tocado : ativo
  const { 'aria-current': atual, ...resto } = aria

  function aoClicar(e: MouseEvent<HTMLAnchorElement>) {
    if (!t || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    if (t.alvo === href) return // toque duplo no mesmo item: ignora
    t.navegar(href, { scroll })
  }

  return (
    <Link
      href={href}
      scroll={scroll}
      onClick={aoClicar}
      aria-current={marcado ? (atual ?? 'page') : undefined}
      aria-busy={tocado || undefined}
      className={`${className} ${marcado === undefined ? '' : marcado ? classeAtivo : classeInativo} ${tocado ? 'animate-pulse' : ''}`}
      {...resto}
    >
      {children}
    </Link>
  )
}

/** Área que esmaece e mostra "Carregando..." enquanto a próxima tela da agenda é montada. */
export function AreaTransicao({ children, className = '' }: { children: ReactNode; className?: string }) {
  const t = useTransicao()
  const pendente = Boolean(t?.pendente)
  return (
    <div className={`relative ${className}`} aria-busy={pendente || undefined}>
      <div className={`transition-opacity duration-150 ${pendente ? 'pointer-events-none opacity-50' : ''}`}>{children}</div>
      {pendente && (
        <span
          role="status"
          className="pointer-events-none fixed top-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1.5 text-xs text-zinc-300 shadow-lg"
        >
          <Loader2 className="size-3.5 animate-spin text-amber-400" aria-hidden />
          Carregando...
        </span>
      )}
    </div>
  )
}
