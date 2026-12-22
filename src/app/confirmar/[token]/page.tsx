import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CalendarCheck2, CalendarX2, CheckCircle2, Clock, Scissors, TicketX, User } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { dataSP, formatarData, formatarDataAmigavel, formatarDiaSemana, formatarHora } from '@/lib/format'
import { instanteAtualMs } from '@/lib/planner'
import { tokenConfirmacaoSchema } from '@/lib/validation/lembretes'
import { Logo } from '@/components/ui/logo'
import { Carregando } from '@/components/ui/carregando'
import { RespostaConfirmacao } from './resposta'

export const metadata: Metadata = { title: 'Confirmar horário', robots: { index: false } }

// Página pública (sem login), aberta pelo link do lembrete no WhatsApp.
// Os dados vêm da RPC consultar_confirmacao, que só expõe o agendamento daquele token.
export default function ConfirmarPage(props: PageProps<'/confirmar/[token]'>) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-5 py-8">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex justify-center">
          <Logo />
        </div>
        <Suspense fallback={<Carregando texto="Carregando seu horário..." />}>
          <Confirmacao {...props} />
        </Suspense>
      </div>
    </main>
  )
}

async function Confirmacao({ params }: PageProps<'/confirmar/[token]'>) {
  const { token: bruto } = await params
  const token = tokenConfirmacaoSchema.safeParse(bruto)
  let ag = null
  if (token.success) {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('consultar_confirmacao', { p_token: token.data })
    if (error) console.error('[confirmar]', { code: error.code, message: error.message })
    ag = data?.[0] ?? null
  }

  if (!token.success || !ag) {
    return (
      <Estado Icone={TicketX} titulo="Link indisponível" cor="text-zinc-500">
        Este link é inválido ou expirou. Se precisar, fale com a barbearia pelo WhatsApp.
      </Estado>
    )
  }

  const dia = dataSP(ag.data_hora_inicio)
  const amigavel = formatarDataAmigavel(dia)
  const quando = amigavel === 'Hoje' || amigavel === 'Amanhã' ? `${amigavel}, ${formatarData(dia)}` : amigavel
  const passou = Date.parse(ag.data_hora_inicio) <= instanteAtualMs()
  const aberto = ag.status === 'agendado' && !passou

  return (
    <div className="space-y-5">
      <h1 className="text-center text-xl font-semibold">Olá, {ag.primeiro_nome}!</h1>

      <section
        aria-label="Seu agendamento"
        className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5"
      >
        <p className="flex items-center gap-3">
          <CalendarCheck2 className="size-5 shrink-0 text-amber-400" aria-hidden />
          <span className="font-semibold first-letter:uppercase">
            {quando}
            <span className="sr-only"> ({formatarDiaSemana(dia, 'longo')})</span>
          </span>
        </p>
        <p className="flex items-center gap-3">
          <Clock className="size-5 shrink-0 text-amber-400" aria-hidden />
          <span className="text-2xl font-bold tabular-nums">{formatarHora(ag.data_hora_inicio)}</span>
        </p>
        <p className="flex items-center gap-3 text-zinc-300">
          <Scissors className="size-5 shrink-0 text-amber-400" aria-hidden />
          {ag.servico}
        </p>
        <p className="flex items-center gap-3 text-zinc-300">
          <User className="size-5 shrink-0 text-amber-400" aria-hidden />
          com {ag.barbeiro}
        </p>
      </section>

      {ag.status === 'cancelado' ? (
        <Estado Icone={CalendarX2} titulo="Agendamento cancelado" cor="text-zinc-400">
          Este horário foi cancelado. Para marcar outro, é só chamar a barbearia ou agendar pelo app.
        </Estado>
      ) : ag.status === 'concluido' ? (
        <Estado Icone={CheckCircle2} titulo="Atendimento concluído" cor="text-emerald-400">
          Obrigado pela visita!
        </Estado>
      ) : ag.status === 'nao_compareceu' || passou ? (
        <Estado Icone={Clock} titulo="Este horário já passou" cor="text-zinc-400">
          Para marcar outro, é só chamar a barbearia ou agendar pelo app.
        </Estado>
      ) : (
        aberto && (
          <RespostaConfirmacao token={token.data} confirmado={Boolean(ag.confirmed_at)} podeCancelar={ag.pode_cancelar} />
        )
      )}
    </div>
  )
}

function Estado({
  Icone,
  titulo,
  cor,
  children,
}: {
  Icone: typeof TicketX
  titulo: string
  cor: string
  children: React.ReactNode
}) {
  return (
    <div role="status" className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 text-center">
      <Icone className={`mx-auto size-10 ${cor}`} aria-hidden />
      <h2 className="text-lg font-semibold">{titulo}</h2>
      <p className="text-sm text-zinc-400">{children}</p>
    </div>
  )
}
