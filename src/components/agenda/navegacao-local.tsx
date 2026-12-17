'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'

/**
 * Filtros da tela guardados na URL, mas aplicados na hora: `navegar(href)` muda o estado local imediatamente e
 * registra a URL com `pushState` (sem ida ao servidor). Voltar, recarregar e links de fora continuam funcionando.
 * Precisa estar dentro de <Suspense> (useSearchParams).
 */
export function useFiltrosUrl() {
  const url = useSearchParams().toString()
  const [busca, setBusca] = useState(url)

  // `url` chega numa transição, depois do toque: em toques rápidos pode ser a de um toque anterior.
  // A barra de endereços (síncrona) é a verdade.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza com o histórico do navegador (Voltar, links de fora)
    setBusca(window.location.search.slice(1))
  }, [url])

  const navegar = useCallback((href: string) => {
    const alvo = new URL(href, window.location.href)
    setBusca(alvo.search.slice(1))
    if (alvo.search !== window.location.search) window.history.pushState(null, '', alvo.pathname + alvo.search)
  }, [])

  const filtros = useMemo(() => new URLSearchParams(busca), [busca])
  return { filtros, busca, navegar }
}

const ContextoNavegacao = createContext<((href: string) => void) | null>(null)

/** Os `LinkLocal` (e o seletor de data) aqui dentro trocam os filtros sem recarregar a tela. */
export function ProvedorNavegacaoLocal({ navegar, children }: { navegar: (href: string) => void; children: ReactNode }) {
  return <ContextoNavegacao.Provider value={navegar}>{children}</ContextoNavegacao.Provider>
}

export function useNavegacaoLocal() {
  return useContext(ContextoNavegacao)
}

/**
 * Link de filtro/data/visão. É um link de verdade (abre em nova aba, funciona com teclado), mas o toque normal
 * só troca o estado local. Com `ativo`, alterna as classes de destaque.
 */
export function LinkLocal({
  href,
  className = '',
  classeAtivo = '',
  classeInativo = '',
  ativo,
  children,
  'aria-current': atual = 'page',
  ...resto
}: {
  href: string
  className?: string
  classeAtivo?: string
  classeInativo?: string
  /** Item selecionado (dia, visão, filtro). Omitido = link sem estado de seleção. */
  ativo?: boolean
  children: ReactNode
  title?: string
  style?: CSSProperties
  role?: 'tab'
  'aria-label'?: string
  'aria-selected'?: boolean
  'aria-current'?: 'page' | 'date'
}) {
  const navegar = useNavegacaoLocal()

  function aoClicar(e: MouseEvent<HTMLAnchorElement>) {
    if (!navegar || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navegar(href)
  }

  return (
    <Link
      href={href}
      prefetch={false}
      onClick={aoClicar}
      aria-current={ativo ? atual : undefined}
      className={`${className} ${ativo === undefined ? '' : ativo ? classeAtivo : classeInativo}`}
      {...resto}
    >
      {children}
    </Link>
  )
}
