'use client'

import { WifiOff } from 'lucide-react'
import { useOnline } from '@/lib/conexao'

/** Faixa fixa no topo quando o aparelho fica offline. */
export function AvisoConexao() {
  const online = useOnline()
  if (online) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-red-600 px-4 py-2 text-center text-xs font-medium text-white"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
    >
      <WifiOff className="size-4 shrink-0" aria-hidden />
      Sem conexão — agendar, pagar e dar baixa ficam bloqueados até a internet voltar.
    </div>
  )
}
