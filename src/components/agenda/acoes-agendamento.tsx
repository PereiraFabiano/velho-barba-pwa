'use client'

import { useRef, useState, useTransition } from 'react'
import { CheckCircle2, Loader2, UserX, X } from 'lucide-react'
import { cancelarAgendamentoAction, finalizarAgendamentoAction } from '@/lib/actions/agenda'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'

type Acao = 'concluido' | 'nao_compareceu' | 'cancelado'

const CONFIRMACAO: Record<Exclude<Acao, 'concluido'>, string> = {
  nao_compareceu: 'Marcar falta? O crédito reservado volta para o cliente.',
  cancelado: 'Cancelar este agendamento? O horário fica livre e o crédito volta.',
}

/**
 * Ações rápidas da equipe no card da agenda.
 * Concluir: 1 toque (consome o crédito reservado; dá para estornar no perfil do cliente).
 * Falta/Cancelar: pedem confirmação. Trava síncrona contra toque duplo.
 */
export function AcoesAgendamento({ id, podeFinalizar }: { id: string; podeFinalizar: boolean }) {
  const [pendente, startTransition] = useTransition()
  const [emAndamento, setEmAndamento] = useState<Acao | null>(null)
  const [confirmando, setConfirmando] = useState<Exclude<Acao, 'concluido'> | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)
  const online = useOnline()

  function executar(acao: Acao) {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    setEmAndamento(acao)
    startTransition(async () => {
      try {
        const r =
          acao === 'cancelado'
            ? await cancelarAgendamentoAction({ id })
            : await finalizarAgendamentoAction({ id, status: acao })
        if (r.ok) navigator.vibrate?.(40)
        else setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
        setEmAndamento(null)
        setConfirmando(null)
      }
    })
  }

  if (confirmando) {
    return (
      <div className="space-y-2 rounded-xl border border-zinc-700 bg-zinc-950/60 p-3">
        <p className="text-sm text-zinc-300">{CONFIRMACAO[confirmando]}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => executar(confirmando)}
            disabled={pendente || !online}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2.5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60"
          >
            {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Confirmar
          </button>
          <button
            type="button"
            onClick={() => setConfirmando(null)}
            disabled={pendente}
            className="flex-1 rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition active:scale-95"
          >
            Voltar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {podeFinalizar && (
        <button
          type="button"
          onClick={() => executar('concluido')}
          disabled={pendente || !online}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60"
        >
          {emAndamento === 'concluido' ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 className="size-5" aria-hidden />
          )}
          {emAndamento === 'concluido' ? 'Concluindo...' : 'Concluir atendimento'}
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        {podeFinalizar ? (
          <button
            type="button"
            onClick={() => setConfirmando('nao_compareceu')}
            disabled={pendente}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-600 active:scale-95 disabled:opacity-60"
          >
            <UserX className="size-4" aria-hidden />
            Não compareceu
          </button>
        ) : (
          <p className="flex items-center justify-center rounded-xl border border-dashed border-zinc-800 px-2 text-center text-xs text-zinc-500">
            Concluir a partir do dia
          </p>
        )}
        <button
          type="button"
          onClick={() => setConfirmando('cancelado')}
          disabled={pendente}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-red-500/50 hover:text-red-300 active:scale-95 disabled:opacity-60"
        >
          <X className="size-4" aria-hidden />
          Cancelar
        </button>
      </div>
      {erro && (
        <p role="alert" className="text-sm text-red-400">
          {erro}
        </p>
      )}
    </div>
  )
}
