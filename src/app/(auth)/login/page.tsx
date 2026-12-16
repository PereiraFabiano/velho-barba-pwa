import type { Metadata } from 'next'
import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { caminhoSeguro, getCurrentProfile, rotaInicialPorRole } from '@/lib/auth'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { LoginForm } from './login-form'

export const metadata: Metadata = { title: 'Entrar' }

const ERROS: Record<string, string> = {
  link: 'O link de confirmação é inválido ou expirou. Faça login ou cadastre-se novamente.',
  perfil: 'Sua conta está inativa. Fale com a barbearia.',
}

function texto(valor: string | string[] | undefined) {
  return typeof valor === 'string' ? valor : undefined
}

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <div className="space-y-8">
      <header className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold">Bem-vindo de volta</h1>
        <p className="text-sm text-zinc-400">Entre para agendar e acompanhar seus pacotes.</p>
      </header>
      <Suspense fallback={<Carregando />}>
        <LoginConteudo searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function LoginConteudo({ searchParams }: Pick<PageProps<'/login'>, 'searchParams'>) {
  const [params, sessao] = await Promise.all([searchParams, getCurrentProfile()])
  // Já logado (ex.: PWA aberto pelo ícone com sessão salva): vai direto para a área certa, sem mostrar o formulário.
  // O proxy já faz isso; aqui é a garantia no servidor caso a requisição chegue sem passar por ele.
  if (sessao.status === 'ok') {
    const destino = caminhoSeguro(params.next)
    const area = rotaInicialPorRole(sessao.profile.role)
    redirect(destino && destino.startsWith(area) ? destino : area)
  }
  const erro = texto(params.erro)
  const convite = texto(params.convite)

  return (
    <div className="space-y-5">
      {convite && (
        <Aviso tipo="sucesso">Entre com sua conta para vincular os pacotes da caderneta.</Aviso>
      )}
      {erro && ERROS[erro] && <Aviso>{ERROS[erro]}</Aviso>}
      <LoginForm next={texto(params.next)} convite={convite} />
    </div>
  )
}
