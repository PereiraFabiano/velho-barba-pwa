import type { Metadata } from 'next'
import { Suspense } from 'react'
import { exigirPerfil } from '@/lib/auth'
import { formatarTelefone } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { MeuCadastroForm } from './meu-cadastro-form'

export const metadata: Metadata = { title: 'Meu cadastro' }

export default function MeuCadastroPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <h1 className="text-lg font-semibold">Meu cadastro</h1>
      <Suspense fallback={<Carregando />}>
        <MeuCadastro />
      </Suspense>
    </div>
  )
}

async function MeuCadastro() {
  const perfil = await exigirPerfil()
  return (
    <MeuCadastroForm
      nome={perfil.nome_completo}
      telefone={formatarTelefone(perfil.telefone)}
      email={perfil.email ?? ''}
    />
  )
}
