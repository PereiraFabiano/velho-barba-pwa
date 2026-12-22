'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { CheckCircle2, Loader2, X } from 'lucide-react'
import { responderConfirmacaoAction } from '@/lib/actions/lembretes'
import { MENSAGEM_OFFLINE } from '@/lib/conexao'

/** Botões grandes: confirmar em 1 toque; cancelar pede confirmação. O banco revalida token, status e prazo. */
export function RespostaConfirmacao({
  token,
  confirmado,
  podeCancelar,
}: {
  token: string
  confirmado: boolean
  podeCancelar: boolean
}) {
  const router = useRouter()
  const [cancelando, setCancelando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, startTransition] = useTransition()
  const [acaoEmCurso, setAcaoEmCurso] = useState<'confirmar' | 'cancelar' | null>(null)
  const travado = useRef(false)

  function responder(acao: 'confirmar' | 'cancelar') {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    setAcaoEmCurso(acao)
    startTransition(async () => {
      try {
        const r = await responderConfirmacaoAction({ token, acao })
        if (!r.ok) setErro(r.mensagem)
        else navigator.vibrate?.(40)
        setCancelando(false)
        router.refresh()
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
      }
    })
  }

  const aviso = erro && (
    <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
      {erro}
    </p>
  )

  if (cancelando) {
    return (
      <div className="space-y-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-5">
        <p className="text-center font-medium">Tem certeza que quer cancelar este horário?</p>
        <button
          type="button"
          onClick={() => responder('cancelar')}
          disabled={pendente}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-red-500 px-4 py-4 text-lg font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
        >
          {pendente && acaoEmCurso === 'cancelar' && <Loader2 className="size-5 animate-spin" aria-hidden />}
          Sim, cancelar
        </button>
        <button
          type="button"
          onClick={() => setCancelando(false)}
          disabled={pendente}
          className="w-full rounded-2xl border border-zinc-700 px-4 py-3 font-medium text-zinc-200 transition active:scale-[0.98]"
        >
          Não, manter meu horário
        </button>
        {aviso}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {confirmado ? (
        <div role="status" className="flex items-center justify-center gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-4">
          <CheckCircle2 className="size-7 text-emerald-400" aria-hidden />
          <span className="text-lg font-semibold text-emerald-300">Horário confirmado!</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => responder('confirmar')}
          disabled={pendente}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-5 text-lg font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-60"
        >
          {pendente && acaoEmCurso === 'confirmar' ? (
            <Loader2 className="size-6 animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 className="size-6" aria-hidden />
          )}
          Confirmar horário
        </button>
      )}

      {podeCancelar ? (
        <button
          type="button"
          onClick={() => setCancelando(true)}
          disabled={pendente}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-700 px-4 py-4 font-medium text-zinc-300 transition hover:border-red-500/50 hover:text-red-300 active:scale-[0.98]"
        >
          <X className="size-5" aria-hidden />
          Cancelar agendamento
        </button>
      ) : (
        <p className="text-center text-sm text-zinc-500">
          Faltam menos de 2 horas: para cancelar, fale com a barbearia pelo WhatsApp.
        </p>
      )}
      {aviso}
    </div>
  )
}
