'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { loginAction } from '@/lib/actions/auth'
import { Aviso, BotaoEnviar, Campo } from '@/components/ui/form'
import type { FormState } from '@/lib/validation/auth'

export function LoginForm({ next, convite }: { next?: string; convite?: string }) {
  const [state, action] = useActionState<FormState, FormData>(loginAction, {})

  return (
    <form action={action} className="space-y-5" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      {convite && <input type="hidden" name="convite" value={convite} />}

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
        label="Senha"
        name="senha"
        type="password"
        autoComplete="current-password"
        placeholder="••••••••"
        erro={state.erros?.senha}
        required
      />

      <BotaoEnviar textoCarregando="Entrando...">Entrar</BotaoEnviar>

      <p className="text-center text-sm text-zinc-400">
        Ainda não tem conta?{' '}
        <Link href="/cadastro" className="font-medium text-amber-400 hover:text-amber-300">
          Cadastre-se
        </Link>
      </p>
    </form>
  )
}
