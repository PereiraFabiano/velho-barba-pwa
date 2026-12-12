'use client'

import { useActionState, useTransition } from 'react'
import { venderPacoteAction } from '@/lib/actions/pacotes'
import type { FormState } from '@/lib/validation/auth'
import { Aviso } from '@/components/ui/form'
import { BotaoPrincipal, enviarSemReset, type ServicoOpcao } from '@/components/admin/controles'
import { VendaCampos, type ModeloOpcao } from '@/components/admin/venda-campos'

export function VendaForm({
  clientId,
  servicos,
  modelos,
}: {
  clientId: string
  servicos: ServicoOpcao[]
  modelos: ModeloOpcao[]
}) {
  const [state, action, pendente] = useActionState<FormState, FormData>(venderPacoteAction, {})
  const [, startTransition] = useTransition()

  return (
    <form onSubmit={enviarSemReset(action, startTransition)} className="space-y-6" noValidate>
      <input type="hidden" name="client_id" value={clientId} />
      {state.mensagem && <Aviso>{state.mensagem}</Aviso>}
      <VendaCampos servicos={servicos} modelos={modelos} erros={state.erros} />
      <BotaoPrincipal pendente={pendente} textoCarregando="Ativando...">
        Ativar pacote
      </BotaoPrincipal>
    </form>
  )
}
