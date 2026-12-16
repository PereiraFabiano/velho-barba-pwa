'use client'

import { useRef, useState, useTransition } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { removerServicoAction } from '@/lib/actions/servicos'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'

/**
 * Exclui o serviço se nunca foi usado; com histórico, a RPC só desativa (o histórico fica preservado).
 * O texto da confirmação já diz qual dos dois vai acontecer.
 */
export function RemoverServico({ id, nome, temHistorico }: { id: string; nome: string; temHistorico: boolean }) {
  const [confirmando, setConfirmando] = useState(false)
  const [pendente, startTransition] = useTransition()
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)
  const online = useOnline()

  function remover() {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    startTransition(async () => {
      try {
        const r = await removerServicoAction({ id })
        if (!r.ok) setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
      }
    })
  }

  if (!confirmando) {
    return (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 px-4 py-3 text-sm text-zinc-300 transition hover:border-red-500/50 hover:text-red-300"
      >
        <Trash2 className="size-4" aria-hidden />
        {temHistorico ? 'Desativar serviço' : 'Excluir serviço'}
      </button>
    )
  }

  return (
    <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/5 p-4">
      <p className="text-sm text-zinc-300">
        {temHistorico ? (
          <>
            <strong>{nome}</strong> já foi usado em pacotes ou agendamentos, então não pode ser apagado: ele será{' '}
            <strong>desativado</strong>. Some do agendamento e da montagem de pacotes, mas o histórico, os pacotes já
            vendidos e os relatórios continuam intactos. Dá para reativar depois.
          </>
        ) : (
          <>
            <strong>{nome}</strong> nunca foi usado: será <strong>excluído definitivamente</strong>.
          </>
        )}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={remover}
          disabled={pendente || !online}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2.5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60"
        >
          {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {temHistorico ? 'Desativar' : 'Excluir'}
        </button>
        <button
          type="button"
          onClick={() => setConfirmando(false)}
          disabled={pendente}
          className="flex-1 rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300"
        >
          Voltar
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
