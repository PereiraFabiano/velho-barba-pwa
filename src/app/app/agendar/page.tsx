import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { requireRole } from '@/lib/auth'
import { MAX_AGENDAMENTOS_CLIENTE } from '@/lib/agenda'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { AssistenteAgendamento } from '@/components/agenda/assistente'
import { dadosDoAgendamento } from './dados'

export const metadata: Metadata = { title: 'Agendar horário' }

export default function AgendarPage() {
  return (
    <div className="space-y-5">
      <Voltar href="/app">Início</Voltar>
      <h1 className="text-lg font-semibold">Agendar horário</h1>
      <Suspense fallback={<Carregando texto="Carregando serviços..." />}>
        <Agendar />
      </Suspense>
    </div>
  )
}

async function Agendar() {
  const dados = await dadosDoAgendamento()
  if (!dados) {
    // Sem sessão, perfil inativo ou equipe: requireRole redireciona para o lugar certo
    await requireRole(['client'])
    throw new Error('Não foi possível carregar o agendamento. Tente novamente.')
  }

  if (dados.futuros >= MAX_AGENDAMENTOS_CLIENTE) {
    return (
      <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-400">
        <p>
          Você já tem {dados.futuros} horários marcados. Para agendar outro, cancele um deles em Agendamentos futuros ou
          fale com a barbearia.
        </p>
        <Link href="/app/horarios" className="inline-block font-medium text-amber-400 underline">
          Ver meus horários
        </Link>
      </div>
    )
  }

  return (
    <AssistenteAgendamento
      servicos={dados.servicos}
      barbeiros={dados.barbeiros}
      pacotes={dados.pacotes}
      hoje={dados.hoje}
      ultimoDia={dados.ultimoDia}
    />
  )
}
