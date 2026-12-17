'use client'

import { useState, useTransition } from 'react'
import { alternarModeloAction } from '@/lib/actions/pacotes'
import { recarregarAtivas } from '@/lib/cache-consultas'
import { useOnline } from '@/lib/conexao'

/** Switch ativo/inativo de um modelo de pacote. */
export function AlternarModelo({ id, ativo, nome }: { id: string; ativo: boolean; nome: string }) {
  const [pendente, startTransition] = useTransition()
  const [erro, setErro] = useState<string | null>(null)
  const online = useOnline()

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={ativo}
        aria-label={`${ativo ? 'Desativar' : 'Ativar'} ${nome}`}
        disabled={pendente || !online}
        onClick={() =>
          startTransition(async () => {
            setErro(null)
            try {
              const r = await alternarModeloAction({ id, ativo: !ativo })
              if (r.ok) await recarregarAtivas()
              else setErro(r.mensagem)
            } catch {
              setErro('Sem conexão.')
            }
          })
        }
        className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-60 ${
          ativo ? 'bg-amber-500' : 'bg-zinc-700'
        }`}
      >
        <span
          className={`absolute top-1 size-6 rounded-full bg-white shadow transition-all ${ativo ? 'left-7' : 'left-1'}`}
        />
      </button>
      {erro && <span className="text-xs text-red-400">{erro}</span>}
    </div>
  )
}
