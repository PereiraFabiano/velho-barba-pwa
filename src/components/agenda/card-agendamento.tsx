import Link from 'next/link'
import { CircleCheck, Phone } from 'lucide-react'
import { formatarHora, formatarTelefone, primeiroNome } from '@/lib/format'
import { mensagemLembrete } from '@/lib/whatsapp'
import type { CorBarbeiro } from '@/lib/planner'
import type { StatusAgendamento } from '@/types/database'
import { BotaoWhatsApp } from '@/components/ui/whatsapp'
import { AcoesAgendamento } from '@/components/agenda/acoes-agendamento'

const STATUS: Record<StatusAgendamento, { rotulo: string; classe: string }> = {
  agendado: { rotulo: 'Agendado', classe: 'bg-sky-500/10 text-sky-300' },
  concluido: { rotulo: 'Concluído', classe: 'bg-emerald-500/10 text-emerald-400' },
  cancelado: { rotulo: 'Cancelado', classe: 'bg-zinc-800 text-zinc-400' },
  nao_compareceu: { rotulo: 'Não compareceu', classe: 'bg-red-500/10 text-red-400' },
}

export type AgendamentoCard = {
  id: string
  data_hora_inicio: string
  data_hora_fim: string
  status: StatusAgendamento
  tipo: 'pacote' | 'avulso'
  observacao: string | null
  /** valor combinado do avulso em aberto (via valores_agendamentos_abertos) */
  valor_centavos: number | null
  client_id: string
  /** o cliente confirmou pelo link do lembrete */
  confirmed_at?: string | null
  services: { nome: string } | null
  cliente: { nome_completo: string; telefone: string | null } | null
}

export type SaldoServico = { nome: string; livres: number; reservados: number }

/** Card com detalhes e ações (concluir, falta, cancelar, lembrete) de um agendamento. */
export function CardAgendamento({
  a,
  barbeiro,
  cor,
  saldo,
  podeFinalizar,
  hoje,
  destaque = false,
}: {
  a: AgendamentoCard
  barbeiro: string
  cor?: CorBarbeiro
  /** null = saldo, observação e valor ainda estão chegando (as ações esperam por eles) */
  saldo: SaldoServico[] | null
  podeFinalizar: boolean
  hoje: string
  /** agendamento tocado na grade */
  destaque?: boolean
}) {
  const status = STATUS[a.status]
  const aberto = a.status === 'agendado'
  return (
    <li
      id={`ag-${a.id}`}
      className={`scroll-mt-4 space-y-3 rounded-2xl border p-4 ${
        destaque ? 'border-amber-500/70 ring-2 ring-amber-500/30' : aberto ? 'border-zinc-800' : 'border-zinc-800/60'
      } ${aberto ? 'bg-zinc-900/60' : 'bg-zinc-900/30'}`}
    >
      <div className="flex items-start gap-3">
        <div className="w-14 shrink-0 text-center">
          <p className="text-lg font-semibold tabular-nums">{formatarHora(a.data_hora_inicio)}</p>
          <p className="text-xs text-zinc-500 tabular-nums">{formatarHora(a.data_hora_fim)}</p>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide ${
                a.tipo === 'pacote' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-700 text-zinc-100'
              }`}
            >
              {a.tipo === 'pacote' ? 'PACOTE' : 'AVULSO'}
            </span>
            {!aberto && <span className={`rounded-full px-2 py-0.5 text-xs ${status.classe}`}>{status.rotulo}</span>}
            {aberto && a.confirmed_at && (
              <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-300">
                <CircleCheck className="size-3.5" aria-hidden />
                Confirmado pelo cliente
              </span>
            )}
          </div>
          <Link href={`/admin/clientes/${a.client_id}`} className="block truncate font-semibold hover:text-amber-300">
            {a.cliente?.nome_completo ?? 'Cliente'}
          </Link>
          <p className="flex items-center gap-1.5 text-sm text-zinc-400">
            {cor && <span className={`size-2 shrink-0 rounded-full ${cor.ponto}`} aria-hidden />}
            {a.services?.nome ?? 'Serviço'} · com {primeiroNome(barbeiro)}
          </p>
          {a.cliente?.telefone && (
            <a
              href={`tel:+${a.cliente.telefone}`}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
            >
              <Phone className="size-3" aria-hidden />
              {formatarTelefone(a.cliente.telefone)}
            </a>
          )}
          <p className="text-xs text-zinc-500">
            {saldo === null ? (
              'Carregando saldo...'
            ) : saldo.length ? (
              <>
                Saldo:{' '}
                {saldo.map((s, i) => (
                  <span key={s.nome}>
                    {i > 0 && ' · '}
                    <span className={s.livres > 0 ? 'text-amber-400' : 'text-zinc-400'}>{s.livres}</span> {s.nome}
                    {s.reservados > 0 && <span className="text-sky-400/80"> (+{s.reservados} res.)</span>}
                  </span>
                ))}
              </>
            ) : (
              'Sem pacote ativo'
            )}
          </p>
          {a.observacao && <p className="text-xs text-zinc-400 italic">“{a.observacao}”</p>}
        </div>
        {aberto && (
          <BotaoWhatsApp
            compacto
            rotulo={`Lembrete por WhatsApp para ${a.cliente?.nome_completo ?? 'o cliente'}`}
            telefone={a.cliente?.telefone}
            mensagem={mensagemLembrete({
              cliente: a.cliente?.nome_completo ?? '',
              inicio: a.data_hora_inicio,
              servico: a.services?.nome ?? 'atendimento',
              barbeiro,
              hoje,
            })}
          />
        )}
      </div>
      {/* O valor combinado pré-preenche a cobrança: as ações só abrem depois que ele chega */}
      {aberto &&
        (saldo === null ? (
          <div className="h-[6.5rem] animate-pulse rounded-xl bg-zinc-800/60" role="status" aria-label="Carregando ações" />
        ) : (
          <AcoesAgendamento
            id={a.id}
            podeFinalizar={podeFinalizar}
            tipo={a.tipo}
            valorCentavos={a.valor_centavos}
            cliente={{ id: a.client_id, nome: a.cliente?.nome_completo ?? 'Cliente' }}
          />
        ))}
    </li>
  )
}
