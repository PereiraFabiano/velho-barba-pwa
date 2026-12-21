import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { BookOpen, CalendarClock, ChevronRight, History, Package, type LucideIcon } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { cadernetaEmAberto, pacotesDoCliente, proximosAgendamentos } from '@/lib/dados'
import { totalDaCaderneta } from '@/lib/caderneta'
import { MAX_AGENDAMENTOS_CLIENTE } from '@/lib/agenda'
import { dataSP, formatarDataAmigavel, formatarHora, formatarMoeda } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { disponivel } from '@/components/ui/creditos'
import { BotaoAgendar } from '@/components/cliente/botao-agendar'
import { InstalarApp } from '@/components/instalar-app'

export const metadata: Metadata = { title: 'Início' }

export default function ClienteHome({ searchParams }: PageProps<'/app'>) {
  return (
    <Suspense fallback={<Carregando />}>
      <Inicio searchParams={searchParams} />
    </Suspense>
  )
}

async function Inicio({ searchParams }: Pick<PageProps<'/app'>, 'searchParams'>) {
  const [profile, { aviso }] = await Promise.all([exigirPerfil(), searchParams])
  const supabase = await createClient()
  // RLS garante que só os dados do próprio cliente voltam
  const [pacotes, proximos, caderneta] = await Promise.all([
    pacotesDoCliente(supabase, profile.id),
    proximosAgendamentos(supabase, profile.id),
    // Falha aqui (já registrada no log) não derruba a tela inicial: o atalho avisa que não carregou
    cadernetaEmAberto(supabase, profile.id).catch(() => null),
  ])
  const saldoCaderneta = caderneta && totalDaCaderneta(caderneta)

  const ativos = pacotes.filter((p) => p.status === 'ativo')
  const creditosLivres = ativos.reduce((s, p) => s + p.creditos.reduce((t, c) => t + disponivel(c), 0), 0)
  const proximo = proximos[0]

  const resumoHorarios = proximo
    ? `${proximos.length === 1 ? '1 marcado' : `${proximos.length} marcados`} · próximo: ${formatarDataAmigavel(
        dataSP(proximo.data_hora_inicio),
      ).toLowerCase()} às ${formatarHora(proximo.data_hora_inicio)}`
    : 'Nenhum horário marcado'

  const resumoPacotes = ativos.length
    ? `${ativos.length === 1 ? '1 ativo' : `${ativos.length} ativos`} · ${
        creditosLivres === 1 ? '1 crédito disponível' : `${creditosLivres} créditos disponíveis`
      }`
    : 'Nenhum pacote ativo · ver serviços avulsos'

  return (
    <div className="space-y-6">
      {aviso === 'agendado' && <Aviso tipo="sucesso">Horário agendado! Te esperamos na barbearia.</Aviso>}

      {proximos.length < MAX_AGENDAMENTOS_CLIENTE ? (
        <BotaoAgendar />
      ) : (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 text-sm text-zinc-400">
          Você já tem {proximos.length} horários marcados (o máximo). Cancele um deles para agendar outro.
        </p>
      )}

      {/* Logo depois do cadastro/convite o cliente cai aqui: o convite para instalar fica à vista */}
      <InstalarApp variante="cartao" />

      <nav aria-label="Atalhos" className={`grid gap-3 ${saldoCaderneta === 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <Atalho
          href="/app/horarios"
          icone={CalendarClock}
          titulo="Agendamentos futuros"
          badge={proximos.length || null}
        >
          {resumoHorarios}
        </Atalho>
        <Atalho href="/app/pacotes" icone={Package} titulo={ativos.length > 1 ? 'Meus pacotes' : 'Meu pacote'}>
          {resumoPacotes}
        </Atalho>
        {saldoCaderneta !== 0 && (
          <Atalho href="/app/caderneta" icone={BookOpen} titulo="Minha caderneta">
            {saldoCaderneta === null
              ? 'Não foi possível carregar agora'
              : `${formatarMoeda(saldoCaderneta)} em aberto · ${caderneta!.length} ${caderneta!.length === 1 ? 'item' : 'itens'}`}
          </Atalho>
        )}
        <Atalho href="/app/historico" icone={History} titulo="Histórico">
          Atendimentos e movimentações
        </Atalho>
      </nav>
    </div>
  )
}

function Atalho({
  href,
  icone: Icone,
  titulo,
  badge,
  children,
}: {
  href: string
  icone: LucideIcon
  titulo: string
  badge?: number | null
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 transition hover:border-amber-500/40 active:scale-[0.99] sm:flex-col sm:items-start sm:p-5"
    >
      <span className="relative flex size-14 shrink-0 items-center justify-center rounded-2xl bg-amber-400/10 text-amber-400">
        <Icone className="size-7" aria-hidden />
        {badge ? (
          <span className="absolute -top-1.5 -right-1.5 flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-xs font-bold text-zinc-950 tabular-nums">
            {badge}
          </span>
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-zinc-100">{titulo}</span>
        <span className="mt-0.5 block text-sm text-zinc-400 first-letter:uppercase">{children}</span>
      </span>
      <ChevronRight
        className="size-5 shrink-0 text-zinc-600 transition group-hover:text-amber-400 sm:hidden"
        aria-hidden
      />
    </Link>
  )
}
