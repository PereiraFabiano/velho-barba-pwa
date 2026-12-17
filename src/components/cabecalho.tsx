import { LogOut } from 'lucide-react'
import { Logo } from '@/components/ui/logo'
import { primeiroNome } from '@/lib/format'

export function Cabecalho({ nome, subtitulo }: { nome: string; subtitulo: string }) {
  return (
    <header className="cabecalho-fixo z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3">
        <div className="flex items-center gap-3">
          <Logo compacto />
          <div className="leading-tight">
            <p className="font-medium">Olá, {primeiroNome(nome)}</p>
            <p className="text-xs text-zinc-500">{subtitulo}</p>
          </div>
        </div>
        <form action="/auth/sair" method="post">
          <button
            type="submit"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
          >
            <LogOut className="size-4" aria-hidden />
            Sair
          </button>
        </form>
      </div>
    </header>
  )
}
