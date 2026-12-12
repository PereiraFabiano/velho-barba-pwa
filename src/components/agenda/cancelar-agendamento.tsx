'use client'

import { useRef, useState, useTransition } from 'react'
import { Loader2, X } from 'lucide-react'
import { cancelarAgendamentoAction } from '@/lib/actions/agenda'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'

/** Cancelamento pelo cliente, com confirmação em 2 toques. O prazo é revalidado no banco. */
export function CancelarAgendamento({ id, descricao }: { id: string; descricao: string }) {
  const [confirmando, setConfirmando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, startTransition] = useTransition()
  const travado = useRef(false)
  const online = useOnline()

  function cancelar() {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    startTransition(async () => {
      try {
        const r = await cancelarAgendamentoAction({ id })
        if (!r.ok) setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
        setConfirmando(false)
      }
    })
  }

  if (!confirmando) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setConfirmando(true)}
          className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-red-500/50 hover:text-red-300 active:scale-95"
        >
          <X className="size-4" aria-hidden />
          Cancelar horário
        </button>
        {erro && (
          <p role="alert" className="text-sm text-red-400">
            {erro}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2 rounded-xl border border-red-500/30 bg-red-500/5 p-3">
      <p className="text-sm text-zinc-300">Cancelar {descricao}?</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={cancelar}
          disabled={pendente || !online}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60"
        >
          {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Sim, cancelar
        </button>
        <button
          type="button"
          onClick={() => setConfirmando(false)}
          disabled={pendente}
          className="flex-1 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition active:scale-95"
        >
          Manter
        </button>
      </div>
    </div>
  )
}
