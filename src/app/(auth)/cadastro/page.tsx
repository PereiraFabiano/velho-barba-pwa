import type { Metadata } from 'next'
import { CadastroForm } from './cadastro-form'

export const metadata: Metadata = { title: 'Criar conta' }

export default function CadastroPage() {
  return (
    <div className="space-y-8">
      <header className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold">Crie sua conta</h1>
        <p className="text-sm text-zinc-400">Agende seus horários e acompanhe seus pacotes pelo celular.</p>
      </header>
      <CadastroForm />
    </div>
  )
}
