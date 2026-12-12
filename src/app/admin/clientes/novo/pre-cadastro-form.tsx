'use client'

import Link from 'next/link'
import { useActionState, useState, useTransition } from 'react'
import { preCadastrarClienteAction, type PreCadastroState } from '@/lib/actions/pacotes'
import { mascararTelefone } from '@/lib/format'
import { Aviso } from '@/components/ui/form'
import { BotaoPrincipal, ErroCampo, Rotulo, classeInput, enviarSemReset, type ServicoOpcao } from '@/components/admin/controles'
import { VendaCampos, type ModeloOpcao } from '@/components/admin/venda-campos'

export function PreCadastroForm({ servicos, modelos }: { servicos: ServicoOpcao[]; modelos: ModeloOpcao[] }) {
  const [state, action, pendente] = useActionState<PreCadastroState, FormData>(preCadastrarClienteAction, {})
  const [, startTransition] = useTransition()
  const [telefone, setTelefone] = useState('')
  const [ativarPacote, setAtivarPacote] = useState(true)
  const e = state.erros

  return (
    <form onSubmit={enviarSemReset(action, startTransition)} className="space-y-6" noValidate>
      <input type="hidden" name="ativar_pacote" value={ativarPacote ? '1' : '0'} />

      {state.mensagem && (
        <Aviso>
          {state.mensagem}
          {state.clienteExistenteId && (
            <>
              {' '}
              <Link href={`/admin/clientes/${state.clienteExistenteId}`} className="font-medium underline">
                Abrir cadastro
              </Link>
            </>
          )}
        </Aviso>
      )}

      <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
        <div className="space-y-1.5">
          <Rotulo htmlFor="nome_completo">Nome do cliente</Rotulo>
          <input
            id="nome_completo"
            name="nome_completo"
            className={classeInput}
            autoComplete="off"
            autoCapitalize="words"
            placeholder="Como está na caderneta"
            maxLength={120}
          />
          <ErroCampo erro={e?.nome_completo} />
        </div>
        <div className="space-y-1.5">
          <Rotulo htmlFor="telefone">Celular (WhatsApp)</Rotulo>
          <input
            id="telefone"
            name="telefone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            className={classeInput}
            value={telefone}
            onChange={(ev) => setTelefone(mascararTelefone(ev.target.value))}
            placeholder="(11) 98765-4321"
          />
          <ErroCampo erro={e?.telefone} />
        </div>
      </section>

      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 px-4 py-3">
        <span>
          <span className="block font-medium">Ativar pacote agora</span>
          <span className="block text-xs text-zinc-500">Pacote atual da caderneta, com o que já foi usado</span>
        </span>
        <input
          type="checkbox"
          checked={ativarPacote}
          onChange={(ev) => setAtivarPacote(ev.target.checked)}
          className="size-6 accent-amber-500"
        />
      </label>

      {ativarPacote && <VendaCampos servicos={servicos} modelos={modelos} erros={e} migracaoAberta />}

      <BotaoPrincipal pendente={pendente} textoCarregando="Cadastrando...">
        {ativarPacote ? 'Cadastrar e ativar pacote' : 'Cadastrar cliente'}
      </BotaoPrincipal>
    </form>
  )
}
