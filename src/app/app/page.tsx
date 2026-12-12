import type { Metadata } from 'next'
import { CalendarClock, Package } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { formatarData } from '@/lib/format'

export const metadata: Metadata = { title: 'Meus pacotes' }

export default async function ClienteHome() {
  const supabase = await createClient()
  // RLS garante que só os pacotes do próprio cliente voltam
  const { data: pacotes } = await supabase
    .from('client_packages')
    .select(
      'id, nome_pacote_snapshot, data_vencimento, status, client_package_credits(quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
    )
    .eq('status', 'ativo')
    .order('data_pagamento', { ascending: false })

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <Package className="size-5 text-amber-400" aria-hidden />
          Meus pacotes
        </h1>

        {!pacotes?.length ? (
          <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm text-zinc-400">
            Você ainda não tem pacotes ativos. Fale com seu barbeiro para contratar um.
          </p>
        ) : (
          <ul className="space-y-3">
            {pacotes.map((p) => (
              <li key={p.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-medium">{p.nome_pacote_snapshot}</h2>
                  <span className="shrink-0 text-xs text-zinc-500">
                    {p.data_vencimento ? `Vence em ${formatarData(p.data_vencimento)}` : 'Sem prazo'}
                  </span>
                </div>
                <ul className="mt-4 space-y-2">
                  {p.client_package_credits.map((c, i) => {
                    const disponivel = c.quantidade_total - c.quantidade_usada - c.quantidade_reservada
                    return (
                      <li key={i} className="flex items-center justify-between text-sm">
                        <span className="text-zinc-300">{c.services?.nome}</span>
                        <span>
                          <span className="font-semibold text-amber-400">{disponivel}</span>
                          <span className="text-zinc-500"> de {c.quantidade_total} disponíveis</span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-dashed border-zinc-800 p-5 text-sm text-zinc-500">
        <p className="flex items-center gap-2">
          <CalendarClock className="size-4" aria-hidden />
          Agendamento online chega na próxima fase.
        </p>
      </section>
    </div>
  )
}
