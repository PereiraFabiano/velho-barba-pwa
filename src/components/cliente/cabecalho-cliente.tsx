'use client'

import Link from 'next/link'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, LogOut, UserRound } from 'lucide-react'
import { Logo } from '@/components/ui/logo'
import { primeiroNome } from '@/lib/format'

/**
 * Cabeçalho da área do cliente. Sem botão "Sair" exposto (evita logout sem querer): o nome abre um menu
 * com "Meu cadastro" e "Sair da conta", e sair ainda pede confirmação.
 * Não há "Fechar": PWAs instalados (iOS/Android) não podem fechar a própria janela por JS.
 */
export function CabecalhoCliente({ nome }: { nome: string }) {
  const [aberto, setAberto] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  const idMenu = useId()

  // Fecha o menu ao tocar fora ou com Esc
  useEffect(() => {
    if (!aberto) return
    const fora = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setAberto(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false)
    document.addEventListener('pointerdown', fora)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', fora)
      document.removeEventListener('keydown', esc)
    }
  }, [aberto])

  // Página escondida pelo <Activity> do Next (cacheComponents): fecha o diálogo modal para não travar o app
  useLayoutEffect(() => {
    const d = dialogo.current
    return () => d?.close()
  }, [])

  function pedirSaida() {
    setAberto(false)
    dialogo.current?.showModal()
  }

  return (
    <header className="cabecalho-fixo z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-3">
        <Link href="/app" aria-label="Velho Barba — início" className="shrink-0 rounded-lg">
          <Logo compacto />
        </Link>

        <div ref={menuRef} className="relative min-w-0">
          <button
            type="button"
            onClick={() => setAberto((a) => !a)}
            aria-haspopup="menu"
            aria-expanded={aberto}
            aria-controls={idMenu}
            className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-left leading-tight transition hover:bg-zinc-900 active:bg-zinc-900"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">Olá, {primeiroNome(nome)}</span>
              <span className="block text-xs text-zinc-500">Área do cliente</span>
            </span>
            <ChevronDown
              className={`size-4 shrink-0 text-zinc-500 transition-transform ${aberto ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>

          {aberto && (
            <div
              id={idMenu}
              role="menu"
              className="absolute top-full left-0 mt-2 w-56 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 py-1 shadow-xl shadow-black/40"
            >
              <Link
                href="/app/cadastro"
                role="menuitem"
                onClick={() => setAberto(false)}
                className="flex items-center gap-3 px-4 py-3 text-sm text-zinc-200 transition hover:bg-zinc-800"
              >
                <UserRound className="size-4 text-amber-400" aria-hidden />
                Meu cadastro
              </Link>
              <div className="mx-3 border-t border-zinc-800" aria-hidden />
              <button
                type="button"
                role="menuitem"
                onClick={pedirSaida}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-sm text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
              >
                <LogOut className="size-4" aria-hidden />
                Sair da conta
              </button>
            </div>
          )}
        </div>
      </div>

      <dialog
        ref={dialogo}
        aria-labelledby={`${idMenu}-titulo`}
        // Tocar no fundo escuro também cancela
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto w-[calc(100%-2.5rem)] max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-0 text-zinc-100 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
      >
        <div className="space-y-5 p-5">
          <div className="space-y-2">
            <h2 id={`${idMenu}-titulo`} className="text-lg font-semibold">
              Sair da conta?
            </h2>
            <p className="text-sm text-zinc-400">
              Deseja efetuar o logout? Ao sair, você precisará digitar seu e-mail e senha novamente no próximo acesso.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => dialogo.current?.close()}
              className="w-full cursor-pointer rounded-xl bg-amber-500 px-4 py-3 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99]"
            >
              Cancelar
            </button>
            <form action="/auth/sair" method="post">
              <button
                type="submit"
                className="w-full cursor-pointer rounded-xl border border-zinc-700 px-4 py-3 text-sm font-medium text-zinc-300 transition hover:border-red-500/50 hover:text-red-300 active:scale-[0.99]"
              >
                Sim, sair da conta
              </button>
            </form>
          </div>
        </div>
      </dialog>
    </header>
  )
}
