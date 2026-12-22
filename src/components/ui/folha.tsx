'use client'

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

/**
 * Painel modal: sobe do rodapé no celular e fica centralizado no notebook. Conteúdo rola; `rodape` fica fixo.
 * Renderize só enquanto estiver aberto. `travado` impede fechar durante uma gravação.
 *
 * Com `cacheComponents`, sair da rota não desmonta a página: o Next a esconde com `<Activity>` e mantém o DOM.
 * Um `<dialog>` aberto com `showModal()` continuaria na camada superior e deixaria o resto do app inerte
 * (nenhum clique funciona). Por isso o diálogo fecha na limpeza do efeito, que roda quando a página é escondida.
 */
export function Folha({
  titulo,
  subtitulo,
  aoFechar,
  travado = false,
  rodape,
  children,
}: {
  titulo: string
  subtitulo?: ReactNode
  aoFechar: () => void
  travado?: boolean
  rodape?: ReactNode
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()

  useLayoutEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      // O evento "close" chega depois; se o diálogo já reabriu (StrictMode remonta o efeito), ignora
      onClose={(e) => !e.currentTarget.open && aoFechar()}
      onCancel={(e) => travado && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && !travado && e.currentTarget.close()}
      className="mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-zinc-800 bg-zinc-950 p-0 text-left text-zinc-100 shadow-2xl backdrop:bg-black/70 open:flex sm:mb-auto sm:rounded-2xl"
    >
      <header className="flex items-start justify-between gap-3 border-b border-zinc-800 px-5 py-4">
        <div className="min-w-0">
          <h2 id={id} className="font-semibold">
            {titulo}
          </h2>
          {subtitulo && <p className="truncate text-sm text-zinc-400">{subtitulo}</p>}
        </div>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          disabled={travado}
          aria-label="Fechar"
          className="shrink-0 rounded-lg p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-40"
        >
          <X className="size-5" aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
      {rodape && (
        <footer className="space-y-3 border-t border-zinc-800 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {rodape}
        </footer>
      )}
    </dialog>
  )
}
