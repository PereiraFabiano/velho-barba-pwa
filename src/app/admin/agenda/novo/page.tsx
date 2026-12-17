import type { Metadata } from 'next'
import { Suspense } from 'react'
import { VoltarEquipe } from '@/components/ui/voltar'
import { EsqueletoLista } from '@/components/admin/estado-consulta'
import { NovoAgendamento } from '@/components/admin/novo-agendamento'

export const metadata: Metadata = { title: 'Agendar cliente' }

// Casca estática; o assistente roda inteiro no navegador (nenhum passo recarrega a página).
export default function NovoAgendamentoPage() {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/agenda">Agenda</VoltarEquipe>
      <h1 className="text-lg font-semibold">Agendar cliente</h1>
      <Suspense fallback={<EsqueletoLista />}>
        <NovoAgendamento />
      </Suspense>
    </div>
  )
}
