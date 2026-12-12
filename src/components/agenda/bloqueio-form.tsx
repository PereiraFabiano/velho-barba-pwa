'use client'

import { useActionState, useRef, useState, useTransition } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { criarBloqueioAction, removerBloqueioAction } from '@/lib/actions/agenda'
import type { FormState } from '@/lib/validation/auth'
import { Aviso } from '@/components/ui/form'
import { BotaoPrincipal, classeInput, enviarSemReset, ErroCampo, Rotulo } from '@/components/admin/controles'

/** Nova folga/feriado (dia inteiro, vários dias) ou bloqueio de horas num dia. */
export function BloqueioForm({
  barbeiros,
  permiteGeral,
  padrao,
  hoje,
}: {
  barbeiros: { id: string; nome: string }[]
  permiteGeral: boolean
  /** barber_id pré-selecionado ('' = barbearia inteira) */
  padrao: string
  hoje: string
}) {
  const [estado, acao, pendente] = useActionState<FormState, FormData>(criarBloqueioAction, {})
  const [, startTransition] = useTransition()
  const [diaInteiro, setDiaInteiro] = useState(true)
  const erros = estado.erros ?? {}

  return (
    <form
      onSubmit={enviarSemReset(acao, startTransition)}
      className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4"
    >
      <h3 className="font-semibold">Nova folga ou bloqueio</h3>
      <input type="hidden" name="dia_inteiro" value={diaInteiro ? '1' : '0'} />

      <div className="space-y-1.5">
        <Rotulo htmlFor="barber_id">Agenda</Rotulo>
        <select id="barber_id" name="barber_id" defaultValue={padrao} className={classeInput}>
          {permiteGeral && <option value="">Barbearia inteira (feriado)</option>}
          {barbeiros.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nome}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Rotulo htmlFor="motivo">Motivo</Rotulo>
        <input id="motivo" name="motivo" required maxLength={120} placeholder="Folga, Feriado, Médico..." className={classeInput} />
        <ErroCampo erro={erros.motivo} />
      </div>

      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Duração">
        {[
          { v: true, t: 'Dia(s) inteiro(s)' },
          { v: false, t: 'Algumas horas' },
        ].map((o) => (
          <button
            key={o.t}
            type="button"
            role="radio"
            aria-checked={diaInteiro === o.v}
            onClick={() => setDiaInteiro(o.v)}
            className={`rounded-xl border px-3 py-2.5 text-sm transition ${
              diaInteiro === o.v ? 'border-amber-500 bg-amber-500/10 text-zinc-100' : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            }`}
          >
            {o.t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Rotulo htmlFor="data_inicio">{diaInteiro ? 'De' : 'Dia'}</Rotulo>
          <input id="data_inicio" name="data_inicio" type="date" required min={hoje} defaultValue={hoje} className={`${classeInput} [color-scheme:dark]`} />
          <ErroCampo erro={erros.data_inicio} />
        </div>
        {diaInteiro ? (
          <div className="space-y-1.5">
            <Rotulo htmlFor="data_fim">Até (opcional)</Rotulo>
            <input id="data_fim" name="data_fim" type="date" min={hoje} className={`${classeInput} [color-scheme:dark]`} />
            <ErroCampo erro={erros.data_fim} />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Rotulo htmlFor="hora_inicio">Das</Rotulo>
              <input id="hora_inicio" name="hora_inicio" type="time" step={300} className={`${classeInput} px-2 [color-scheme:dark]`} />
            </div>
            <div className="space-y-1.5">
              <Rotulo htmlFor="hora_fim">Às</Rotulo>
              <input id="hora_fim" name="hora_fim" type="time" step={300} className={`${classeInput} px-2 [color-scheme:dark]`} />
            </div>
            <div className="col-span-2">
              <ErroCampo erro={erros.hora_inicio ?? erros.hora_fim} />
            </div>
          </div>
        )}
      </div>

      {estado.mensagem && <Aviso tipo={estado.ok ? 'sucesso' : 'erro'}>{estado.mensagem}</Aviso>}
      <BotaoPrincipal pendente={pendente} textoCarregando="Salvando...">
        Bloquear agenda
      </BotaoPrincipal>
    </form>
  )
}

export function RemoverBloqueio({ id }: { id: string }) {
  const [pendente, startTransition] = useTransition()
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        aria-label="Remover bloqueio"
        disabled={pendente}
        onClick={() => {
          if (travado.current) return
          travado.current = true
          setErro(null)
          startTransition(async () => {
            try {
              const r = await removerBloqueioAction({ id })
              if (!r.ok) setErro(r.mensagem)
            } catch {
              setErro('Sem conexão.')
            } finally {
              travado.current = false
            }
          })
        }}
        className="flex size-9 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 transition hover:border-red-500/50 hover:text-red-300 disabled:opacity-50"
      >
        {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
      </button>
      {erro && <p className="text-xs text-red-400">{erro}</p>}
    </div>
  )
}
