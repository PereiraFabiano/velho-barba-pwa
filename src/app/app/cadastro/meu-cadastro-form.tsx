'use client'

import { useActionState, useState } from 'react'
import { atualizarMeuCadastroAction } from '@/lib/actions/perfil'
import { Aviso, BotaoEnviar, Campo } from '@/components/ui/form'
import { mascararTelefone } from '@/lib/format'
import type { FormState } from '@/lib/validation/auth'

export function MeuCadastroForm({ nome, telefone: telefoneAtual, email }: { nome: string; telefone: string; email: string }) {
  const [estado, acao] = useActionState<FormState, FormData>(atualizarMeuCadastroAction, {})
  const [telefone, setTelefone] = useState(telefoneAtual)

  return (
    <form action={acao} className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5" noValidate>
      {estado.mensagem && <Aviso tipo={estado.ok ? 'sucesso' : 'erro'}>{estado.mensagem}</Aviso>}

      <Campo
        label="Nome completo"
        name="nome_completo"
        autoComplete="name"
        placeholder="Seu nome e sobrenome"
        defaultValue={estado.valores?.nome_completo ?? nome}
        erro={estado.erros?.nome_completo}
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
        erro={estado.erros?.telefone}
        dica="A barbearia usa este número para falar com você."
        required
      />
      <Campo
        label="E-mail"
        name="email_somente_leitura"
        type="email"
        value={email || 'Não informado'}
        readOnly
        disabled
        dica="É o seu login. Para trocar o e-mail, fale com a barbearia."
        className="cursor-not-allowed text-zinc-400"
      />

      <BotaoEnviar textoCarregando="Salvando...">Salvar alterações</BotaoEnviar>
    </form>
  )
}
