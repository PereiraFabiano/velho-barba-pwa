'use client'

import { useRef, useState, useTransition } from 'react'
import { CalendarCheck, Loader2 } from 'lucide-react'
import { desbloquearDiaAction } from '@/lib/actions/agenda'
import { recarregarAtivas } from '@/lib/cache-consultas'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'

/**
 * Botão rápido do planner para abrir a agenda num dia bloqueado (feriado, folga).
 * Pede confirmação no próprio botão (2 toques) e trava contra toque duplo.
 */
export function DesbloquearDia({
  blockId,
  data,
  barberId = null,
  rotulo = 'Desbloquear dia',
  confirmacao,
  compacto = false,
}: {
  blockId: string
  data: string
  /** abre só a agenda deste barbeiro (num bloqueio da barbearia inteira) */
  barberId?: string | null
  rotulo?: string
  confirmacao: string
  compacto?: boolean
}) {
  const [pendente, startTransition] = useTransition()
  const [confirmando, setConfirmando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)
  const online = useOnline()

  function executar() {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    startTransition(async () => {
      try {
        const r = await desbloquearDiaAction({ id: blockId, data, barber_id: barberId })
        if (r.ok) await recarregarAtivas()
        else setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
        setConfirmando(false)
      }
    })
  }

  const base = compacto ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'

  return (
    <span className="inline-flex flex-col items-start gap-1">
      {confirmando ? (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {!compacto && <span className="text-xs text-zinc-300">{confirmacao}</span>}
          <button
            type="button"
            onClick={executar}
            disabled={pendente || !online}
            title={compacto ? confirmacao : undefined}
            className={`inline-flex items-center gap-1 rounded-lg bg-amber-500 font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60 ${base}`}
          >
            {pendente && <Loader2 className="size-3 animate-spin" aria-hidden />}
            Confirmar
          </button>
          <button
            type="button"
            onClick={() => setConfirmando(false)}
            disabled={pendente}
            className={`rounded-lg border border-zinc-700 text-zinc-300 transition hover:border-zinc-600 ${base}`}
          >
            Voltar
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => {
            setErro(null)
            setConfirmando(true)
          }}
          disabled={!online}
          className={`inline-flex items-center gap-1 rounded-lg border border-amber-500/50 font-medium text-amber-300 transition hover:bg-amber-500/10 disabled:opacity-60 ${base}`}
        >
          <CalendarCheck className="size-3.5" aria-hidden />
          {rotulo}
        </button>
      )}
      {erro && (
        <span role="alert" className="text-xs text-red-400">
          {erro}
        </span>
      )}
    </span>
  )
}
