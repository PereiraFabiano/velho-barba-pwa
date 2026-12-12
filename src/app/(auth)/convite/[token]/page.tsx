import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { Carregando } from '@/components/ui/carregando'
import { TicketX } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getCurrentProfile } from '@/lib/auth'
import { conviteTokenSchema } from '@/lib/validation/auth'
import { ConviteCadastroForm, ConviteVincularForm } from './convite-forms'

export const metadata: Metadata = { title: 'Convite', robots: { index: false } }

const ERROS_VINCULO: Record<string, string> = {
  historico: 'Sua conta já possui histórico. Peça à barbearia para unificar os cadastros.',
  falha: 'Não foi possível vincular o convite. Tente novamente.',
}

export default function ConvitePage(props: PageProps<'/convite/[token]'>) {
  return (
    <Suspense fallback={<Carregando texto="Verificando convite..." />}>
      <Convite {...props} />
    </Suspense>
  )
}

async function Convite({ params, searchParams }: PageProps<'/convite/[token]'>) {
  const { token: tokenBruto } = await params
  const { erro } = await searchParams
  const token = conviteTokenSchema.safeParse(tokenBruto)

  let primeiroNome: string | null = null
  if (token.success) {
    const supabase = await createClient()
    const { data } = await supabase.rpc('consultar_convite', { p_token: token.data })
    primeiroNome = data?.[0]?.primeiro_nome ?? null
  }

  if (!token.success || !primeiroNome) {
    return (
      <div className="space-y-6 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-500">
          <TicketX className="size-7" aria-hidden />
        </span>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Convite indisponível</h1>
          <p className="text-sm text-zinc-400">
            Este link é inválido ou já foi utilizado. Se você já ativou sua conta, é só entrar.
          </p>
        </div>
        <Link
          href="/login"
          className="block rounded-xl bg-amber-500 px-4 py-3 font-semibold text-zinc-950 hover:bg-amber-400"
        >
          Ir para o login
        </Link>
      </div>
    )
  }

  const sessao = await getCurrentProfile()
  const profile = sessao.status === 'ok' ? sessao.profile : null

  return (
    <div className="space-y-8">
      <header className="space-y-2 text-center">
        <p className="text-sm uppercase tracking-[0.2em] text-amber-400/80">Convite</p>
        <h1 className="text-2xl font-semibold">Olá, {primeiroNome}!</h1>
        <p className="text-sm text-zinc-400">
          Seus pacotes da caderneta já estão cadastrados. Ative sua conta para acompanhar seus créditos e agendar
          pelo celular.
        </p>
      </header>

      {profile ? (
        <div className="space-y-4">
          <p className="text-center text-sm text-zinc-400">
            Você está conectado como <span className="text-zinc-200">{profile.email ?? profile.nome_completo}</span>.
          </p>
          <ConviteVincularForm token={token.data} erroInicial={typeof erro === 'string' ? ERROS_VINCULO[erro] : undefined} />
        </div>
      ) : (
        <ConviteCadastroForm token={token.data} />
      )}
    </div>
  )
}
