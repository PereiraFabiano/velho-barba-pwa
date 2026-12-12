'use client'

import { useActionState, useState } from 'react'
import { agendarAction } from '@/lib/actions/agenda'
import type { FormState } from '@/lib/validation/auth'
import { Aviso, BotaoEnviar } from '@/components/ui/form'
import { classeInput } from '@/components/admin/controles'

export type OpcaoPagamento = { modo: 'pacote' | 'avulso'; titulo: string; descricao: string }

/** Envio final do agendamento (cliente ou equipe). Toda regra é revalidada no banco. */
export function ConfirmarAgendamento({
  serviceId,
  inicio,
  barberId,
  clientId,
  opcoes,
  equipe,
}: {
  serviceId: string
  inicio: string
  /** null = sem preferência: o banco escolhe o barbeiro livre */
  barberId: string | null
  clientId?: string
  opcoes: OpcaoPagamento[]
  equipe: boolean
}) {
  const [estado, acao] = useActionState<FormState, FormData>(agendarAction, {})
  const [modo, setModo] = useState(opcoes[0]?.modo ?? 'avulso')

  return (
    <form action={acao} className="space-y-4">
      <input type="hidden" name="service_id" value={serviceId} />
      <input type="hidden" name="inicio" value={inicio} />
      <input type="hidden" name="barber_id" value={barberId ?? ''} />
      <input type="hidden" name="modo" value={modo} />
      {clientId && <input type="hidden" name="client_id" value={clientId} />}

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-zinc-300">Pagamento</legend>
        {opcoes.map((o) => {
          const ativo = o.modo === modo
          const unica = opcoes.length === 1
          return (
            <label
              key={o.modo}
              className={`flex items-start gap-3 rounded-xl border px-4 py-3 transition ${
                ativo ? 'border-amber-500/70 bg-amber-500/10' : 'border-zinc-800 bg-zinc-900'
              } ${unica ? '' : 'cursor-pointer'}`}
            >
              {!unica && (
                <input
                  type="radio"
                  name="_modo"
                  checked={ativo}
                  onChange={() => setModo(o.modo)}
                  className="mt-1 accent-amber-500"
                />
              )}
              <span>
                <span className="block font-medium text-zinc-100">{o.titulo}</span>
                <span className="block text-sm text-zinc-400">{o.descricao}</span>
              </span>
            </label>
          )
        })}
      </fieldset>

      {equipe && (
        <div className="space-y-1.5">
          <label htmlFor="observacao" className="block text-sm font-medium text-zinc-300">
            Observação interna <span className="text-zinc-500">(opcional)</span>
          </label>
          <textarea id="observacao" name="observacao" rows={2} maxLength={300} className={classeInput} />
        </div>
      )}

      {estado.mensagem && <Aviso>{estado.mensagem}</Aviso>}
      <BotaoEnviar textoCarregando="Agendando...">Confirmar agendamento</BotaoEnviar>
    </form>
  )
}
