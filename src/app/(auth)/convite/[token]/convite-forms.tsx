'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { aceitarConviteAction, conviteCadastroAction } from '@/lib/actions/auth'
import { Aviso, BotaoEnviar, Campo } from '@/components/ui/form'
import type { FormState } from '@/lib/validation/auth'

/** Visitante sem conta: cria a conta já vinculada ao perfil da caderneta. */
export function ConviteCadastroForm({ token }: { token: string }) {
  const [state, action] = useActionState<FormState, FormData>(conviteCadastroAction, {})

  if (state.ok) {
    return <Aviso tipo="sucesso">{state.mensagem}</Aviso>
  }

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="token" value={token} />
      {state.mensagem && <Aviso>{state.mensagem}</Aviso>}

      <Campo
        label="E-mail"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="voce@email.com"
        defaultValue={state.valores?.email}
        erro={state.erros?.email}
        required
      />
      <Campo
        label="Crie uma senha"
        name="senha"
        type="password"
        autoComplete="new-password"
        dica="Mínimo de 8 caracteres, com letras e números."
        erro={state.erros?.senha}
        required
      />
      <Campo
        label="Confirmar senha"
        name="confirmar_senha"
        type="password"
        autoComplete="new-password"
        erro={state.erros?.confirmar_senha}
        required
      />

      <BotaoEnviar textoCarregando="Ativando...">Ativar minha conta</BotaoEnviar>

      <p className="text-center text-sm text-zinc-400">
        Já tem conta no app?{' '}
        <Link
          href={`/login?convite=${encodeURIComponent(token)}`}
          className="font-medium text-amber-400 hover:text-amber-300"
        >
          Entrar e vincular
        </Link>
      </p>
    </form>
  )
}

/** Usuário já logado: vincula a conta atual. */
export function ConviteVincularForm({ token, erroInicial }: { token: string; erroInicial?: string }) {
  const [state, action] = useActionState<FormState, FormData>(aceitarConviteAction, {
    mensagem: erroInicial,
  })

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {state.mensagem && <Aviso>{state.mensagem}</Aviso>}
      <BotaoEnviar textoCarregando="Vinculando...">Vincular à minha conta</BotaoEnviar>
    </form>
  )
}
