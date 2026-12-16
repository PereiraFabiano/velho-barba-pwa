import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { Clock, Pencil, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { exigir } from '@/lib/dados'
import { formatarMoeda } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { VoltarEquipe } from '@/components/ui/voltar'
import { AlternarServico } from '@/components/admin/alternar-servico'

export const metadata: Metadata = { title: 'Serviços' }

const AVISOS: Record<string, string> = {
  novo: 'Serviço criado. Já aparece no agendamento e na montagem de pacotes.',
  editado: 'Serviço atualizado. Preço e duração valem para os próximos agendamentos.',
  excluido: 'Serviço excluído.',
  desativado:
    'Serviço desativado. Ele já tinha histórico (pacotes ou agendamentos), que foi preservado — por isso não foi apagado.',
}

export default function ServicosPage(props: PageProps<'/admin/servicos'>) {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/pacotes">Pacotes</VoltarEquipe>
      <Suspense fallback={<Carregando />}>
        <ListaServicos searchParams={props.searchParams} />
      </Suspense>
    </div>
  )
}

async function ListaServicos({ searchParams }: Pick<PageProps<'/admin/servicos'>, 'searchParams'>) {
  const [{ salvo }, perfil] = await Promise.all([searchParams, exigirPerfil()])
  const admin = perfil.role === 'admin'
  const supabase = await createClient()
  const servicos = exigir(
    await supabase
      .from('services')
      .select('id, nome, duracao_minutos, preco_avulso_centavos, ativo')
      .order('ativo', { ascending: false })
      .order('nome'),
    'servicos_lista',
  )

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Serviços</h1>
          <p className="text-sm text-zinc-500">
            {admin ? 'Preço avulso e duração de cada serviço.' : 'Tabela de preços e durações (só o administrador altera).'}
          </p>
        </div>
        {admin && (
          <Link
            href="/admin/servicos/novo"
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
          >
            <Plus className="size-4" aria-hidden />
            Novo
          </Link>
        )}
      </div>

      {typeof salvo === 'string' && AVISOS[salvo] && <Aviso tipo="sucesso">{AVISOS[salvo]}</Aviso>}

      {!servicos.length ? (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhum serviço cadastrado.
        </p>
      ) : (
        <ul className="space-y-3">
          {servicos.map((s) => (
            <li
              key={s.id}
              className={`flex items-center gap-3 rounded-2xl border p-4 ${
                s.ativo ? 'border-zinc-800 bg-zinc-900/60' : 'border-zinc-900 bg-zinc-950 opacity-60'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="truncate font-medium">{s.nome}</h2>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold text-amber-400">{formatarMoeda(s.preco_avulso_centavos)}</span>
                  <span className="flex items-center gap-1 text-zinc-400">
                    <Clock className="size-3.5" aria-hidden />
                    {s.duracao_minutos} min
                  </span>
                  {!s.ativo && <span className="text-xs text-zinc-500">inativo</span>}
                </p>
              </div>
              {admin && (
                <>
                  <Link
                    href={`/admin/servicos/${s.id}`}
                    aria-label={`Editar ${s.nome}`}
                    className="flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-700"
                  >
                    <Pencil className="size-3.5" aria-hidden />
                    <span className="hidden sm:inline">Editar</span>
                  </Link>
                  <AlternarServico id={s.id} ativo={s.ativo} nome={s.nome} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
