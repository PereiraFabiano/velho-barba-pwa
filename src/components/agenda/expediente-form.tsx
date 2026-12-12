'use client'

import { useActionState, useState } from 'react'
import { salvarExpedienteAction } from '@/lib/actions/agenda'
import { DIAS_SEMANA } from '@/lib/agenda'
import type { DiaExpediente } from '@/lib/validation/agenda'
import type { FormState } from '@/lib/validation/auth'
import { Aviso, BotaoEnviar } from '@/components/ui/form'

const classeHora =
  'w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm tabular-nums text-zinc-100 [color-scheme:dark] outline-none focus:border-amber-500 disabled:opacity-40'

/** Expediente semanal de um barbeiro: liga/desliga o dia, horários e almoço. */
export function ExpedienteForm({ barberId, nome, dias }: { barberId: string; nome: string; dias: DiaExpediente[] }) {
  const [estado, acao] = useActionState<FormState, FormData>(salvarExpedienteAction, {})
  const [valores, setValores] = useState(dias)

  const alterar = (dia: number, mudanca: Partial<DiaExpediente>) =>
    setValores((v) => v.map((d) => (d.dia_semana === dia ? { ...d, ...mudanca } : d)))

  // Segunda primeiro, domingo por último
  const ordem = [1, 2, 3, 4, 5, 6, 0]

  return (
    <form action={acao} className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
      <h3 className="font-semibold">{nome}</h3>
      <input type="hidden" name="barber_id" value={barberId} />
      <input type="hidden" name="dias" value={JSON.stringify(valores)} />

      <ul className="space-y-2">
        {ordem.map((n) => {
          const d = valores.find((x) => x.dia_semana === n)!
          return (
            <li key={n} className={`rounded-xl border px-3 py-2.5 ${d.ativo ? 'border-zinc-700' : 'border-zinc-800/60'}`}>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={d.ativo}
                    onChange={(e) => alterar(n, { ativo: e.target.checked })}
                    className="size-4 accent-amber-500"
                  />
                  {DIAS_SEMANA[n]}
                </label>
                {!d.ativo && <span className="text-xs text-zinc-500">Fechado</span>}
              </div>
              {d.ativo && (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-2 text-xs text-zinc-400">
                    <span>Das</span>
                    <input
                      type="time"
                      step={300}
                      value={d.abertura}
                      aria-label={`Abertura ${DIAS_SEMANA[n]}`}
                      onChange={(e) => alterar(n, { abertura: e.target.value })}
                      className={classeHora}
                    />
                    <span>às</span>
                    <input
                      type="time"
                      step={300}
                      value={d.fechamento}
                      aria-label={`Fechamento ${DIAS_SEMANA[n]}`}
                      onChange={(e) => alterar(n, { fechamento: e.target.value })}
                      className={classeHora}
                    />
                  </div>
                  <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-2 text-xs text-zinc-400">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={d.almoco}
                        onChange={(e) => alterar(n, { almoco: e.target.checked })}
                        className="accent-amber-500"
                      />
                      Almoço
                    </label>
                    <input
                      type="time"
                      step={300}
                      value={d.almoco_inicio}
                      disabled={!d.almoco}
                      aria-label={`Início do almoço ${DIAS_SEMANA[n]}`}
                      onChange={(e) => alterar(n, { almoco_inicio: e.target.value })}
                      className={classeHora}
                    />
                    <span>às</span>
                    <input
                      type="time"
                      step={300}
                      value={d.almoco_fim}
                      disabled={!d.almoco}
                      aria-label={`Fim do almoço ${DIAS_SEMANA[n]}`}
                      onChange={(e) => alterar(n, { almoco_fim: e.target.value })}
                      className={classeHora}
                    />
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {estado.mensagem && <Aviso tipo={estado.ok ? 'sucesso' : 'erro'}>{estado.mensagem}</Aviso>}
      <BotaoEnviar textoCarregando="Salvando...">Salvar expediente</BotaoEnviar>
    </form>
  )
}
