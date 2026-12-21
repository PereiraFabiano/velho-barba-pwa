'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { cadastroAction } from '@/lib/actions/auth'
import { Aviso, BotaoEnviar, Campo } from '@/components/ui/form'
import { mascararTelefone } from '@/lib/format'
import { DICA_SENHA, SENHA_MINIMO, type FormState } from '@/lib/validation/auth'

export function CadastroForm() {
  const [state, action] = useActionState<FormState, FormData>(cadastroAction, {})
  const [telefone, setTelefone] = useState('')

  return (
    <form action={action} className="space-y-5" noValidate>
      {state.mensagem && <Aviso>{state.mensagem}</Aviso>}

      <Campo
        label="Nome completo"
        name="nome_completo"
        autoComplete="name"
        placeholder="Seu nome e sobrenome"
        defaultValue={state.valores?.nome_completo}
        erro={state.erros?.nome_completo}
        required
      />
      <Campo
        label="Celular (WhatsApp)"
        name="telefone"
        type="tel"
        autoComplete="tel-national"
        inputMode="numeric"
        placeholder="(11) 98765-4321"
        value={telefone}
        onChange={(e) => setTelefone(mascararTelefone(e.target.value))}
        erro={state.erros?.telefone}
        required
      />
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
        autoComplete="new-password"
        minLength={SENHA_MINIMO}
        dica={DICA_SENHA}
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

      <BotaoEnviar textoCarregando="Criando conta...">Criar conta</BotaoEnviar>

      <p className="text-center text-sm text-zinc-400">
        Já tem conta?{' '}
        <Link href="/login" className="font-medium text-amber-400 hover:text-amber-300">
          Entrar
        </Link>
      </p>
    </form>
  )
}
