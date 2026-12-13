import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { CalendarClock, CalendarPlus, History, Package, Scissors } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import {
  historicoDoCliente,
  listarBarbeiros,
  pacotesDoCliente,
  proximosAgendamentos,
  servicosAtivos,
  type PacoteCliente,
} from '@/lib/dados'
import { HORAS_MINIMAS_CANCELAMENTO, MAX_AGENDAMENTOS_CLIENTE, podeClienteCancelar } from '@/lib/agenda'
import { dataSP, formatarDataAmigavel, formatarHora, formatarMoeda } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { CancelarAgendamento } from '@/components/agenda/cancelar-agendamento'
import { BarraCreditos, DataPagamento, Validade } from '@/components/ui/creditos'
import { ListaHistorico } from '@/components/ui/historico'

/** Próximos horários exibidos de cara; o resto fica recolhido (o cliente pode ter até 60). */
const VISIVEIS = 5

export const metadata: Metadata = { title: 'Meus pacotes' }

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
  const [pacotes, historico, proximos, barbeiros] = await Promise.all([
    pacotesDoCliente(supabase, profile.id),
    historicoDoCliente(supabase, profile.id, 50),
    proximosAgendamentos(supabase, profile.id),
    listarBarbeiros(supabase),
  ])
  const ativos = pacotes.filter((p) => p.status === 'ativo')
  const nomeBarbeiro = (id: string) => barbeiros.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro'

  const itemProximo = (a: (typeof proximos)[number]) => {
    const servico = a.services?.nome ?? 'Serviço'
    const quando = `${formatarDataAmigavel(dataSP(a.data_hora_inicio))} às ${formatarHora(a.data_hora_inicio)}`
    return (
      <li key={a.id} className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold first-letter:uppercase">{quando}</p>
            <p className="text-sm text-zinc-400">
              {servico} com {nomeBarbeiro(a.barber_id)}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
              a.tipo === 'pacote' ? 'bg-amber-400/10 text-amber-400' : 'bg-zinc-800 text-zinc-300'
            }`}
          >
            {a.tipo === 'pacote' ? 'Pacote' : 'Avulso'}
          </span>
        </div>
        {podeClienteCancelar(a.data_hora_inicio) ? (
          <CancelarAgendamento id={a.id} descricao={`${servico} de ${quando.toLowerCase()}`} />
        ) : (
          <p className="text-xs text-zinc-500">
            Faltam menos de {HORAS_MINIMAS_CANCELAMENTO} horas: para cancelar, fale com a barbearia.
          </p>
        )}
      </li>
    )
  }

  return (
    <div className="space-y-8">
      {aviso === 'agendado' && <Aviso tipo="sucesso">Horário agendado! Te esperamos na barbearia.</Aviso>}

      <section className="space-y-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <CalendarClock className="size-5 text-amber-400" aria-hidden />
          Próximos horários
        </h1>
        {proximos.length ? (
          <>
            <ul className="space-y-2">{proximos.slice(0, VISIVEIS).map(itemProximo)}</ul>
            {proximos.length > VISIVEIS && (
              <details className="group rounded-2xl border border-zinc-800 bg-zinc-900/40">
                <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-400">
                  Ver todos os horários marcados ({proximos.length})
                </summary>
                <ul className="space-y-2 p-2">{proximos.slice(VISIVEIS).map(itemProximo)}</ul>
              </details>
            )}
          </>
        ) : (
          <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-500">
            Nenhum horário marcado.
          </p>
        )}
        {proximos.length < MAX_AGENDAMENTOS_CLIENTE && (
          <Link
            href="/app/agendar"
            className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99]"
          >
            <CalendarPlus className="size-5" aria-hidden />
            Agendar horário
          </Link>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Package className="size-5 text-amber-400" aria-hidden />
          {ativos.length > 1 ? 'Meus pacotes' : 'Meu pacote'}
        </h2>
        {ativos.length ? ativos.map((p) => <CardPacote key={p.id} pacote={p} />) : <SemPacote />}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <History className="size-5 text-amber-400" aria-hidden />
          Histórico de serviços
        </h2>
        <ListaHistorico itens={historico} vazio="Seus atendimentos aparecerão aqui." />
      </section>
    </div>
  )
}

function CardPacote({ pacote }: { pacote: PacoteCliente }) {
  return (
    <article className="space-y-5 rounded-2xl border border-amber-500/20 bg-gradient-to-b from-zinc-900 to-zinc-900/40 p-5">
      <header className="space-y-1.5">
        <h2 className="text-lg font-semibold">{pacote.nome}</h2>
        <DataPagamento data={pacote.data_pagamento} />
        <Validade vencimento={pacote.data_vencimento} />
      </header>
      <div className="space-y-5">
        {pacote.creditos.map((c) => (
          <BarraCreditos key={c.service_id} credito={c} />
        ))}
      </div>
    </article>
  )
}

async function SemPacote() {
  const supabase = await createClient()
  const servicos = await servicosAtivos(supabase)

  return (
    <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
      <p className="text-sm text-zinc-400">
        Você não tem pacote ativo no momento. Agende um serviço avulso ou peça um pacote ao seu barbeiro.
      </p>
      {servicos.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {servicos.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <Scissors className="size-4 shrink-0 text-amber-400" aria-hidden />
              <span className="flex-1">
                <span className="block font-medium">{s.nome}</span>
                <span className="block text-xs text-zinc-500">{s.duracao_minutos} min</span>
              </span>
              <span className="font-semibold text-zinc-200">{formatarMoeda(s.preco_avulso_centavos)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
