import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { exigirPerfil } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { proximosAgendamentos } from '@/lib/dados'
import { MAX_AGENDAMENTOS_CLIENTE } from '@/lib/agenda'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { AssistenteAgendamento, lerParamsAssistente } from '@/components/agenda/assistente'

export const metadata: Metadata = { title: 'Agendar horário' }

export default function AgendarPage({ searchParams }: PageProps<'/app/agendar'>) {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <h1 className="text-lg font-semibold">Agendar horário</h1>
      <Suspense fallback={<Carregando texto="Buscando horários..." />}>
        <Agendar searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function Agendar({ searchParams }: Pick<PageProps<'/app/agendar'>, 'searchParams'>) {
  const [perfil, sp] = await Promise.all([exigirPerfil(), searchParams])
  const supabase = await createClient()
  const proximos = await proximosAgendamentos(supabase, perfil.id)
  const futuros = proximos.filter((a) => new Date(a.data_hora_inicio) > new Date())

  if (futuros.length >= MAX_AGENDAMENTOS_CLIENTE) {
    return (
      <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-400">
        <p>
          Você já tem {futuros.length} horários marcados. Para agendar outro, cancele um deles em Agendamentos futuros
          ou fale com a barbearia.
        </p>
        <Link href="/app/horarios" className="inline-block font-medium text-amber-400 underline">
          Ver meus horários
        </Link>
      </div>
    )
  }

  return (
    <AssistenteAgendamento base="/app/agendar" clienteId={perfil.id} equipe={false} params={lerParamsAssistente(sp)} />
  )
}
