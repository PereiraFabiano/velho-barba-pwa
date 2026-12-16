import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatarDiaMes, formatarDiaSemana, formatarMesAno } from '@/lib/format'
import { gradeDoMes } from '@/lib/planner'
import type { DiaCalendarioCliente } from '@/types/database'

const INICIAIS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

/** Mês seguinte/anterior de "AAAA-MM". */
export function somarMes(mes: string, n: number) {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(Date.UTC(a, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/**
 * Calendário mensal da escolha de data do agendamento (mesmo padrão visual do mini-calendário da agenda).
 * Status de cada dia pela RPC resumo_mes_cliente (serviço + barbeiro escolhidos):
 * só os dias com horário livre são clicáveis; lotado (laranja) e bloqueado (vermelho) ficam desabilitados;
 * dias passados ou fora da janela de agendamento ficam apagados.
 * Sem navegação: o toque chama `aoEscolherDia`/`aoTrocarMes` e o pai troca o estado na hora (ver escolha-horario.tsx).
 */
export function CalendarioAgendamento({
  mes,
  dias,
  selecionado,
  hoje,
  ultimoDia,
  carregando = false,
  aoEscolherDia,
  aoTrocarMes,
}: {
  /** AAAA-MM exibido */
  mes: string
  dias: DiaCalendarioCliente[]
  selecionado: string | null
  hoje: string
  /** último dia agendável (AAAA-MM-DD) */
  ultimoDia: string
  /** Status do mês ainda chegando: dias da janela pulsam, sem clique. */
  carregando?: boolean
  aoEscolherDia: (data: string) => void
  aoTrocarMes: (mes: string) => void
}) {
  const grade = gradeDoMes(`${mes}-01`)
  const porData = new Map(dias.map((d) => [d.data, d.status]))
  const anterior = mes > hoje.slice(0, 7) ? somarMes(mes, -1) : null
  const seguinte = mes < ultimoDia.slice(0, 7) ? somarMes(mes, 1) : null
  const titulo = formatarMesAno(`${mes}-01`)

  return (
    <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
      <div className="flex items-center gap-1">
        <NavMes aoClicar={anterior ? () => aoTrocarMes(anterior) : null} rotulo="Mês anterior">
          <ChevronLeft className="size-5" aria-hidden />
        </NavMes>
        <p className="min-w-0 flex-1 truncate text-center text-sm font-semibold first-letter:uppercase" aria-live="polite">
          {titulo}
        </p>
        <NavMes aoClicar={seguinte ? () => aoTrocarMes(seguinte) : null} rotulo="Próximo mês">
          <ChevronRight className="size-5" aria-hidden />
        </NavMes>
      </div>

      <div
        className="grid grid-cols-7 gap-1 text-center"
        role="grid"
        aria-label={`Dias de ${titulo}`}
        aria-busy={carregando || undefined}
      >
        {INICIAIS.map((l, i) => (
          <span key={i} className="pb-1 text-[11px] font-medium text-zinc-500" aria-hidden>
            {l}
          </span>
        ))}
        {grade.dias.map((d) => {
          const numero = Number(d.slice(8))
          if (d.slice(0, 7) !== mes) return <span key={d} aria-hidden />

          const status = porData.get(d) ?? 'bloqueado'
          const ativo = d === selecionado
          const ehHoje = d === hoje
          const rotuloDia = `${formatarDiaSemana(d)}, ${formatarDiaMes(d)}`
          const sublinhado = ehHoje ? 'underline decoration-2 underline-offset-2' : ''

          // Passado / fora da janela: só o número, apagado
          if (d < hoje || d > ultimoDia) {
            return (
              <span
                key={d}
                aria-disabled
                aria-label={`${rotuloDia} — indisponível`}
                className="flex aspect-square items-center justify-center text-xs tabular-nums text-zinc-700"
              >
                {numero}
              </span>
            )
          }

          if (carregando) {
            return (
              <span
                key={d}
                aria-hidden
                className="flex aspect-square animate-pulse items-center justify-center rounded-lg bg-zinc-800 text-xs tabular-nums text-zinc-500"
              >
                {numero}
              </span>
            )
          }

          if (status === 'disponivel') {
            return (
              <button
                key={d}
                type="button"
                onClick={() => aoEscolherDia(d)}
                aria-pressed={ativo}
                aria-label={`${rotuloDia} — com horários livres`}
                aria-current={ativo ? 'date' : undefined}
                className={`flex aspect-square cursor-pointer items-center justify-center rounded-lg text-sm font-semibold tabular-nums transition active:scale-95 ${
                  ativo
                    ? 'bg-amber-500 text-zinc-950 ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-900'
                    : 'bg-zinc-200 text-zinc-950 hover:bg-white'
                } ${sublinhado}`}
              >
                {numero}
              </button>
            )
          }

          const lotado = status === 'lotado'
          return (
            <span
              key={d}
              aria-disabled
              title={lotado ? 'Agenda cheia' : 'Fechado'}
              aria-label={`${rotuloDia} — ${lotado ? 'agenda cheia' : 'fechado'}`}
              className={`relative flex aspect-square cursor-not-allowed items-center justify-center rounded-lg text-xs tabular-nums ${
                lotado ? 'text-orange-400/80' : 'text-red-400/60'
              } ${sublinhado}`}
            >
              {numero}
              <span
                className={`absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full ${lotado ? 'bg-orange-400/80' : 'bg-red-400/60'}`}
                aria-hidden
              />
            </span>
          )
        })}
      </div>

      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-zinc-500" aria-label="Legenda do calendário">
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-zinc-200" aria-hidden />
          Disponível
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-orange-400/80" aria-hidden />
          Lotado
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-red-400/60" aria-hidden />
          Bloqueado
        </li>
      </ul>
    </div>
  )
}

function NavMes({ aoClicar, rotulo, children }: { aoClicar: (() => void) | null; rotulo: string; children: ReactNode }) {
  const classe = 'flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800'
  if (!aoClicar) {
    return (
      <span aria-disabled aria-label={rotulo} className={`${classe} text-zinc-700`}>
        {children}
      </span>
    )
  }
  return (
    <button type="button" onClick={aoClicar} aria-label={rotulo} className={`${classe} cursor-pointer text-zinc-300 hover:border-zinc-700 active:scale-95`}>
      {children}
    </button>
  )
}
