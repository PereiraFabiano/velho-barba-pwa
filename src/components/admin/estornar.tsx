'use client'

import { useRef, useState, useTransition } from 'react'
import { Loader2, RotateCcw, X } from 'lucide-react'
import { estornarAction } from '@/lib/actions/pacotes'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'
import { classeInput } from './controles'

const MOTIVOS = ['Registrado por engano', 'Serviço não realizado', 'Cliente errado', 'Lançado em dobro']

/** Botão "Estornar" de um lançamento do histórico, com motivo obrigatório. */
export function Estornar({ logId, descricao }: { logId: string; descricao: string }) {
  const [aberto, setAberto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, startTransition] = useTransition()
  const travado = useRef(false)
  const online = useOnline()

  function confirmar() {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    if (motivo.trim().length < 3) {
      setErro('Informe o motivo do estorno.')
      return
    }
    travado.current = true
    setErro(null)
    startTransition(async () => {
      try {
        const r = await estornarAction({ log_id: logId, motivo })
        if (r.ok) setAberto(false)
        else setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente novamente.')
      } finally {
        travado.current = false
      }
    })
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="flex h-9 shrink-0 items-center gap-1 self-center rounded-lg border border-zinc-800 px-2.5 text-xs text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
      >
        <RotateCcw className="size-3.5" aria-hidden />
        Estornar
      </button>
    )
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Estornar ${descricao}`}
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 p-3 sm:items-center"
      onClick={(e) => e.target === e.currentTarget && !pendente && setAberto(false)}
    >
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">Estornar atendimento</h3>
            <p className="text-sm text-zinc-400">{descricao} — o crédito volta para o pacote.</p>
          </div>
          <button
            type="button"
            onClick={() => setAberto(false)}
            disabled={pendente}
            aria-label="Fechar"
            className="rounded-lg p-1 text-zinc-500 hover:text-zinc-200"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {MOTIVOS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMotivo(m)}
              className={`rounded-full border px-3 py-1.5 text-sm transition ${
                motivo === m ? 'border-amber-500 text-amber-300' : 'border-zinc-800 text-zinc-400'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`motivo-${logId}`} className="block text-sm font-medium text-zinc-300">
            Motivo
          </label>
          <input
            id={`motivo-${logId}`}
            className={classeInput}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={300}
            placeholder="Por que está estornando?"
          />
          {erro && <p className="text-sm text-red-400">{erro}</p>}
        </div>

        <button
          type="button"
          onClick={confirmar}
          disabled={pendente || !online}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-3 font-semibold text-white transition hover:bg-red-400 active:scale-[0.99] disabled:opacity-60"
        >
          {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {pendente ? 'Estornando...' : 'Confirmar estorno'}
        </button>
      </div>
    </div>
  )
}
