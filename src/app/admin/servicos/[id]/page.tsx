import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { exigir } from '@/lib/dados'
import { Carregando } from '@/components/ui/carregando'
import { VoltarEquipe } from '@/components/ui/voltar'
import { RemoverServico } from '@/components/admin/remover-servico'
import { ServicoForm } from '../servico-form'

export const metadata: Metadata = { title: 'Editar serviço' }

export default function EditarServicoPage({ params }: PageProps<'/admin/servicos/[id]'>) {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/servicos">Serviços</VoltarEquipe>
      <h1 className="text-lg font-semibold">Editar serviço</h1>
      <Suspense fallback={<Carregando />}>
        <Formulario params={params} />
      </Suspense>
    </div>
  )
}

async function Formulario({ params }: Pick<PageProps<'/admin/servicos/[id]'>, 'params'>) {
  await requireRole(['admin'])
  const { id } = await params
  if (!z.guid().safeParse(id).success) notFound()

  const supabase = await createClient()
  const contar = (tabela: 'package_template_items' | 'client_package_credits' | 'appointments') =>
    supabase
      .from(tabela)
      .select('id', { count: 'exact', head: true })
      .eq('service_id', id)
      .then((r) => {
        if (r.error) exigir(r, `uso_servico_${tabela}`)
        return r.count ?? 0
      })

  const [servico, modelos, vendidos, agendamentos] = await Promise.all([
    supabase
      .from('services')
      .select('id, nome, preco_avulso_centavos, duracao_minutos, ativo')
      .eq('id', id)
      .maybeSingle()
      .then((r) => exigir(r, 'servico')),
    contar('package_template_items'),
    contar('client_package_credits'),
    contar('appointments'),
  ])
  if (!servico) notFound()
  const temHistorico = modelos + vendidos + agendamentos > 0

  return (
    <div className="space-y-6">
      <ServicoForm inicial={servico} />
      <section className="space-y-3 border-t border-zinc-800 pt-5">
        <h2 className="text-sm font-medium text-zinc-300">Uso deste serviço</h2>
        <p className="text-sm text-zinc-500">
          {temHistorico
            ? `Em ${modelos} ${modelos === 1 ? 'modelo' : 'modelos'} de pacote, ${vendidos} ${vendidos === 1 ? 'pacote vendido' : 'pacotes vendidos'} e ${agendamentos} ${agendamentos === 1 ? 'agendamento' : 'agendamentos'}.`
            : 'Nunca foi usado em pacotes nem em agendamentos.'}
        </p>
        <RemoverServico id={servico.id} nome={servico.nome} temHistorico={temHistorico} />
      </section>
    </div>
  )
}
