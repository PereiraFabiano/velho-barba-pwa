'use client'

import { AlertTriangle } from 'lucide-react'

export default function Erro({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-zinc-900 text-amber-400">
        <AlertTriangle className="size-7" aria-hidden />
      </span>
      <h1 className="text-xl font-semibold">Algo deu errado</h1>
      <p className="max-w-xs text-sm text-zinc-400">
        Não conseguimos carregar suas informações agora. Tente novamente em instantes.
      </p>
      <div className="flex w-full max-w-xs flex-col gap-2">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-amber-500 px-5 py-3 font-semibold text-zinc-950 hover:bg-amber-400"
        >
          Tentar novamente
        </button>
        <form action="/auth/sair" method="post">
          <button type="submit" className="w-full rounded-xl px-5 py-3 text-sm text-zinc-400 hover:bg-zinc-900">
            Sair
          </button>
        </form>
      </div>
    </main>
  )
}
