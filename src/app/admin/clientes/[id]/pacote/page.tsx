import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { exigir, modelosDePacote, servicosAtivos } from '@/lib/dados'
import { Carregando } from '@/components/ui/carregando'
import { VoltarEquipe } from '@/components/ui/voltar'
import { VendaForm } from './venda-form'

export const metadata: Metadata = { title: 'Ativar pacote' }

export default function VenderPacotePage(props: PageProps<'/admin/clientes/[id]/pacote'>) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo params={props.params} />
    </Suspense>
  )
}

async function Conteudo({ params }: Pick<PageProps<'/admin/clientes/[id]/pacote'>, 'params'>) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) notFound()

  const supabase = await createClient()
  const [cliente, ativos, servicos, modelos] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, nome_completo, role')
      .eq('id', id)
      .maybeSingle()
      .then((r) => exigir(r, 'cliente')),
    supabase
      .from('client_packages')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', id)
      .eq('status', 'ativo')
      .then((r) => exigir({ data: r.count, error: r.error }, 'pacotes_ativos')),
    servicosAtivos(supabase),
    modelosDePacote(supabase, { apenasAtivos: true }),
  ])
  if (!cliente || cliente.role !== 'client') notFound()

  return (
    <div className="space-y-5">
      <VoltarEquipe href={`/admin/clientes/${cliente.id}`}>{cliente.nome_completo}</VoltarEquipe>
      <div>
        <h1 className="text-lg font-semibold">Ativar / renovar pacote</h1>
        <p className="text-sm text-zinc-500">
          {ativos
            ? 'O pacote atual continua valendo: os créditos novos são somados como um novo ciclo.'
            : 'Escolha um modelo pronto ou monte um pacote personalizado.'}
        </p>
      </div>
      <VendaForm clientId={cliente.id} servicos={servicos} modelos={modelos} />
    </div>
  )
}
