import { CalendarCheck, CalendarClock, Infinity as InfinityIcon } from 'lucide-react'
import { formatarData, formatarDias, diasEntre, hojeSP } from '@/lib/format'

export type Credito = {
  service_id: string
  nome: string
  total: number
  usada: number
  reservada: number
}

export function disponivel(c: Pick<Credito, 'total' | 'usada' | 'reservada'>) {
  return Math.max(c.total - c.usada - c.reservada, 0)
}

/** Barra visual de um serviço do pacote: realizados | reservados | disponíveis. */
export function BarraCreditos({ credito, compacta = false }: { credito: Credito; compacta?: boolean }) {
  const livres = disponivel(credito)
  const pct = (n: number) => `${(n / Math.max(credito.total, 1)) * 100}%`

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-medium text-zinc-100">{credito.nome}</p>
        <p className="text-sm">
          <span className="text-lg font-semibold text-amber-400">{livres}</span>
          <span className="text-zinc-500"> de {credito.total} disponíveis</span>
        </p>
      </div>

      <div
        className="flex h-3 overflow-hidden rounded-full bg-zinc-800"
        role="img"
        aria-label={`${credito.nome}: ${credito.usada} realizados, ${credito.reservada} reservados, ${livres} disponíveis de ${credito.total}`}
      >
        <span className="bg-zinc-500" style={{ width: pct(credito.usada) }} />
        <span className="bg-sky-500/80" style={{ width: pct(credito.reservada) }} />
        <span className="bg-amber-400" style={{ width: pct(livres) }} />
      </div>

      {!compacta && (
        <dl className="grid grid-cols-4 gap-2 text-center">
          <Numero rotulo="Contratados" valor={credito.total} />
          <Numero rotulo="Realizados" valor={credito.usada} cor="bg-zinc-500" />
          <Numero rotulo="Reservados" valor={credito.reservada} cor="bg-sky-500/80" />
          <Numero rotulo="Disponíveis" valor={livres} cor="bg-amber-400" destaque />
        </dl>
      )}
    </div>
  )
}

function Numero({ rotulo, valor, cor, destaque }: { rotulo: string; valor: number; cor?: string; destaque?: boolean }) {
  return (
    <div className="rounded-xl bg-zinc-950/60 px-1 py-2">
      <dd className={`text-lg font-semibold ${destaque ? 'text-amber-400' : 'text-zinc-100'}`}>{valor}</dd>
      <dt className="flex items-center justify-center gap-1 text-[11px] text-zinc-500">
        {cor && <span className={`size-2 rounded-full ${cor}`} aria-hidden />}
        {rotulo}
      </dt>
    </div>
  )
}

/** Texto de validade do pacote. */
export function Validade({ vencimento }: { vencimento: string | null }) {
  if (!vencimento) {
    return (
      <p className="flex items-center gap-2 text-sm text-zinc-400">
        <InfinityIcon className="size-4 shrink-0 text-amber-400" aria-hidden />
        Sem prazo — válido até concluir os atendimentos
      </p>
    )
  }
  const restantes = diasEntre(hojeSP(), vencimento)
  const vencido = restantes < 0
  return (
    <p className={`flex items-center gap-2 text-sm ${vencido ? 'text-red-400' : 'text-zinc-400'}`}>
      <CalendarClock className="size-4 shrink-0 text-amber-400" aria-hidden />
      {vencido ? `Venceu em ${formatarData(vencimento)}` : `Vence em ${formatarData(vencimento)}`}
      {!vencido && (
        <span className={restantes <= 7 ? 'text-amber-400' : 'text-zinc-500'}>
          ({restantes === 0 ? 'hoje' : `faltam ${formatarDias(restantes)}`})
        </span>
      )}
    </p>
  )
}

export function DataPagamento({ data, extra }: { data: string; extra?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-zinc-400">
      <CalendarCheck className="size-4 shrink-0 text-amber-400" aria-hidden />
      Pago em {formatarData(data)}
      {extra && <span className="text-zinc-500">· {extra}</span>}
    </p>
  )
}
