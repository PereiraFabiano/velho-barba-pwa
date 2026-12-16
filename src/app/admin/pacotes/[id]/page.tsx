import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { exigir, servicosAtivos } from '@/lib/dados'
import { Carregando } from '@/components/ui/carregando'
import { VoltarEquipe } from '@/components/ui/voltar'
import { ModeloForm } from '../modelo-form'

export const metadata: Metadata = { title: 'Editar modelo de pacote' }

export default function EditarModeloPage(props: PageProps<'/admin/pacotes/[id]'>) {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/pacotes">Modelos</VoltarEquipe>
      <h1 className="text-lg font-semibold">Editar modelo</h1>
      <Suspense fallback={<Carregando />}>
        <Formulario params={props.params} />
      </Suspense>
    </div>
  )
}

async function Formulario({ params }: Pick<PageProps<'/admin/pacotes/[id]'>, 'params'>) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) notFound()

  const supabase = await createClient()
  const [servicos, modelo] = await Promise.all([
    servicosAtivos(supabase),
    supabase
      .from('package_templates')
      .select('id, nome, descricao, preco_centavos, tem_validade, validade_dias, package_template_items(service_id, quantidade)')
      .eq('id', id)
      .maybeSingle()
      .then((r) => exigir(r, 'modelo')),
  ])
  if (!modelo) notFound()

  const itens = Object.fromEntries(modelo.package_template_items.map((i) => [i.service_id, i.quantidade]))
  const inativos = modelo.package_template_items.filter((i) => !servicos.some((s) => s.id === i.service_id))

  return (
    <div className="space-y-4">
      {inativos.length > 0 && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
          Este modelo tinha serviço(s) que foram desativados. Ao salvar, eles saem do modelo.
        </p>
      )}
      <ModeloForm
        servicos={servicos}
        inicial={{
          id: modelo.id,
          nome: modelo.nome,
          descricao: modelo.descricao,
          preco_centavos: modelo.preco_centavos,
          tem_validade: modelo.tem_validade,
          validade_dias: modelo.validade_dias,
          itens,
        }}
      />
    </div>
  )
}
