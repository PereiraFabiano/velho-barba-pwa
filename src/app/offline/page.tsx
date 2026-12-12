import type { Metadata } from 'next'
import { WifiOff } from 'lucide-react'

export const metadata: Metadata = { title: 'Sem conexão' }

export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-zinc-900 text-amber-400">
        <WifiOff className="size-7" aria-hidden />
      </span>
      <h1 className="text-xl font-semibold">Você está sem internet</h1>
      <p className="max-w-xs text-sm text-zinc-400">
        Verifique sua conexão e tente novamente. Seus agendamentos e pacotes continuam salvos.
      </p>
      {/* <a> de propósito: recarga completa da página para testar a conexão */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="rounded-xl bg-amber-500 px-5 py-3 font-semibold text-zinc-950 hover:bg-amber-400">
        Tentar novamente
      </a>
    </main>
  )
}
