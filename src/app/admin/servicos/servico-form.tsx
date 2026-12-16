'use client'

import { useActionState, useState, useTransition } from 'react'
import { Clock } from 'lucide-react'
import { salvarServicoAction } from '@/lib/actions/servicos'
import type { FormState } from '@/lib/validation/auth'
import { Aviso } from '@/components/ui/form'
import { BotaoPrincipal, ErroCampo, Rotulo, Segmentado, classeInput, enviarSemReset } from '@/components/admin/controles'
import { centavosParaReais } from '@/lib/format'

export type ServicoInicial = {
  id: string
  nome: string
  preco_avulso_centavos: number
  duracao_minutos: number
  ativo: boolean
}

const DURACOES = [30, 45, 60, 90]

export function ServicoForm({ inicial }: { inicial?: ServicoInicial }) {
  const [state, action, pendente] = useActionState<FormState, FormData>(salvarServicoAction, {})
  const [, startTransition] = useTransition()
  const [duracao, setDuracao] = useState(String(inicial?.duracao_minutos ?? 60))
  const [ativo, setAtivo] = useState<'1' | '0'>(inicial?.ativo === false ? '0' : '1')
  const e = state.erros

  return (
    <form onSubmit={enviarSemReset(action, startTransition)} className="space-y-6" noValidate>
      {inicial && <input type="hidden" name="id" value={inicial.id} />}
      <input type="hidden" name="ativo" value={ativo} />
      {state.mensagem && <Aviso>{state.mensagem}</Aviso>}

      <div className="space-y-1.5">
        <Rotulo htmlFor="nome">Nome do serviço</Rotulo>
        <input
          id="nome"
          name="nome"
          defaultValue={inicial?.nome}
          placeholder="Ex.: Pigmentação de barba"
          maxLength={80}
          className={classeInput}
        />
        <ErroCampo erro={e?.nome} />
      </div>

      <div className="space-y-1.5">
        <Rotulo htmlFor="preco">Preço avulso (R$)</Rotulo>
        <input
          id="preco"
          name="preco"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={inicial ? centavosParaReais(inicial.preco_avulso_centavos) : ''}
          placeholder="0,00"
          className={classeInput}
        />
        <ErroCampo erro={e?.preco} />
        <p className="text-xs text-zinc-500">
          Vale para os próximos agendamentos. Horários já marcados mantêm o preço do dia em que foram agendados.
        </p>
      </div>

      <div className="space-y-2">
        <Rotulo htmlFor="duracao_minutos">Duração (minutos)</Rotulo>
        <div className="flex flex-wrap gap-2">
          {DURACOES.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDuracao(String(d))}
              aria-pressed={duracao === String(d)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm transition active:scale-95 ${
                duracao === String(d)
                  ? 'border-amber-500 bg-amber-500/10 text-amber-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
              }`}
            >
              <Clock className="size-3.5" aria-hidden />
              {d} min
            </button>
          ))}
        </div>
        <input
          id="duracao_minutos"
          name="duracao_minutos"
          type="number"
          inputMode="numeric"
          min={5}
          max={480}
          step={5}
          value={duracao}
          onChange={(ev) => setDuracao(ev.target.value)}
          className={`${classeInput} max-w-40`}
        />
        <ErroCampo erro={e?.duracao_minutos} />
        <p className="text-xs text-zinc-500">
          Define a grade de horários livres deste serviço. Agendamentos já marcados mantêm a duração original.
        </p>
      </div>

      <div className="space-y-2">
        <Rotulo>Situação</Rotulo>
        <Segmentado
          rotulo="Situação do serviço"
          valor={ativo}
          onChange={setAtivo}
          opcoes={[
            { valor: '1', titulo: 'Ativo', descricao: 'Aparece no agendamento e nos pacotes' },
            { valor: '0', titulo: 'Inativo', descricao: 'Some das telas; histórico preservado' },
          ]}
        />
      </div>

      <BotaoPrincipal pendente={pendente}>{inicial ? 'Salvar alterações' : 'Criar serviço'}</BotaoPrincipal>
    </form>
  )
}
