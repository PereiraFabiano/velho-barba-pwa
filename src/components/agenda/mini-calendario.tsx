import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatarDiaMes, formatarDiaSemana, formatarMesAno } from '@/lib/format'
import { gradeDoMes } from '@/lib/planner'
import type { DiaResumoAgenda } from '@/types/database'
import { LinkLocal } from '@/components/agenda/navegacao-local'

const INICIAIS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

// Classes completas (o Tailwind só gera o que vê escrito)
const COR: Record<DiaResumoAgenda['status'], string> = {
  bloqueado: 'bg-red-500/25 text-red-200 hover:bg-red-500/40',
  lotado: 'bg-orange-500/30 text-orange-100 hover:bg-orange-500/45',
  livre: 'bg-zinc-200 text-zinc-950 hover:bg-white',
}
const ROTULO: Record<DiaResumoAgenda['status'], string> = {
  bloqueado: 'Bloqueado',
  lotado: 'Sem horários livres',
  livre: 'Com horários livres',
}

/**
 * Mini-calendário do mês (estilo Google Agenda): cor de cada dia pela RPC resumo_mes_agenda,
 * respeitando o filtro de barbeiro. Clicar num dia leva o planner para a data.
 */
export function MiniCalendario({
  mes,
  dias,
  selecionado,
  hoje,
  linkDia,
  linkMes,
}: {
  /** AAAA-MM exibido */
  mes: string
  /** undefined = as cores ainda estão chegando (os dias já podem ser tocados) */
  dias: DiaResumoAgenda[] | undefined
  selecionado: string
  hoje: string
  linkDia: (data: string) => string
  linkMes: (mes: string) => string
}) {
  const grade = gradeDoMes(`${mes}-01`)
  const porData = new Map((dias ?? []).map((d) => [d.data, d]))
  const [a, m] = mes.split('-').map(Number)
  const mesAnterior = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`
  const mesSeguinte = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate pl-1 text-sm font-semibold first-letter:uppercase">
          {formatarMesAno(`${mes}-01`)}
        </p>
        <LinkLocal
          href={linkDia(hoje)}
          className="rounded-lg border border-zinc-800 px-2 py-1 text-xs text-zinc-300 hover:border-zinc-700"
        >
          Hoje
        </LinkLocal>
        <LinkLocal
          href={linkMes(mesAnterior)}
          aria-label="Mês anterior"
          className="flex size-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-zinc-800"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </LinkLocal>
        <LinkLocal
          href={linkMes(mesSeguinte)}
          aria-label="Próximo mês"
          className="flex size-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-zinc-800"
        >
          <ChevronRight className="size-4" aria-hidden />
        </LinkLocal>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center" role="grid" aria-label={`Dias de ${formatarMesAno(`${mes}-01`)}`}>
        {INICIAIS.map((l, i) => (
          <span key={i} className="pb-1 text-[11px] font-medium text-zinc-500" aria-hidden>
            {l}
          </span>
        ))}
        {grade.dias.map((d) => {
          const doMes = d.slice(0, 7) === mes
          const info = porData.get(d)
          const ativo = d === selecionado
          const ehHoje = d === hoje
          if (!doMes || (dias && !info)) {
            return (
              <span key={d} className="flex aspect-square items-center justify-center text-xs text-zinc-700" aria-hidden>
                {Number(d.slice(8))}
              </span>
            )
          }
          const detalhe = !info
            ? 'Carregando'
            : info.status === 'bloqueado'
              ? (info.motivo ?? ROTULO.bloqueado)
              : `${ROTULO[info.status]}${info.horarios_livres ? ` (${info.horarios_livres})` : ''}`
          const titulo = `${formatarDiaSemana(d)}, ${formatarDiaMes(d)} — ${detalhe}${
            info ? ` · ${info.agendamentos} ${info.agendamentos === 1 ? 'agendamento' : 'agendamentos'}` : ''
          }`
          return (
            <LinkLocal
              key={d}
              href={linkDia(d)}
              title={titulo}
              aria-label={titulo}
              aria-current="date"
              ativo={ativo}
              classeAtivo="ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-950"
              className={`relative flex aspect-square items-center justify-center rounded-lg text-xs tabular-nums transition ${info ? COR[info.status] : 'animate-pulse bg-zinc-800 text-zinc-400'} ${ehHoje ? 'font-bold underline decoration-2 underline-offset-2' : ''} ${d < hoje ? 'opacity-55' : ''}`}
            >
              {Number(d.slice(8))}
            </LinkLocal>
          )
        })}
      </div>

      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500" aria-label="Legenda do calendário">
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-zinc-200" aria-hidden />
          Com horários
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-orange-500/70" aria-hidden />
          Lotado
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-red-500/60" aria-hidden />
          Bloqueado
        </li>
      </ul>
    </div>
  )
}
