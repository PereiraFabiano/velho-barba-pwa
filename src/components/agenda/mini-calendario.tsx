import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatarDiaMes, formatarDiaSemana, formatarMesAno, formatarMoeda } from '@/lib/format'
import { gradeDoMes } from '@/lib/planner'
import type { DiaResumoAgenda, DiaResumoCaixa } from '@/types/database'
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

type Navegacao = {
  /** AAAA-MM exibido */
  mes: string
  hoje: string
  linkDia: (data: string) => string
  linkMes: (mes: string) => string
}

/** Grade do mês com setas e "Hoje", comum à agenda e ao financeiro. `dia` desenha cada data do mês. */
function CalendarioMes({
  mes,
  hoje,
  linkDia,
  linkMes,
  selecionado,
  dia,
  legenda,
}: Navegacao & {
  /** dia com o anel de seleção (nulo = nenhum) */
  selecionado: string | null
  /** null = fora do calendário (número apagado, sem toque) */
  dia: (data: string) => { detalhe: string; classe: string; ponto?: boolean } | null
  legenda: ReactNode
}) {
  const grade = gradeDoMes(`${mes}-01`)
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
          const info = d.slice(0, 7) === mes ? dia(d) : null
          if (!info) {
            return (
              <span key={d} className="flex aspect-square items-center justify-center text-xs text-zinc-700" aria-hidden>
                {Number(d.slice(8))}
              </span>
            )
          }
          const titulo = `${formatarDiaSemana(d)}, ${formatarDiaMes(d)} — ${info.detalhe}`
          return (
            <LinkLocal
              key={d}
              href={linkDia(d)}
              title={titulo}
              aria-label={titulo}
              aria-current="date"
              ativo={d === selecionado}
              classeAtivo="ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-950"
              className={`relative flex aspect-square items-center justify-center rounded-lg text-xs tabular-nums transition ${info.classe} ${d === hoje ? 'font-bold underline decoration-2 underline-offset-2' : ''}`}
            >
              {Number(d.slice(8))}
              {info.ponto && <span className="absolute bottom-1 size-1 rounded-full bg-amber-400" aria-hidden />}
            </LinkLocal>
          )
        })}
      </div>

      {legenda}
    </div>
  )
}

/**
 * Mini-calendário da agenda (estilo Google Agenda): cor de cada dia pela RPC resumo_mes_agenda,
 * respeitando o filtro de barbeiro. Clicar num dia leva o planner para a data.
 */
export function MiniCalendario({
  dias,
  selecionado,
  ...navegacao
}: Navegacao & {
  /** undefined = as cores ainda estão chegando (os dias já podem ser tocados) */
  dias: DiaResumoAgenda[] | undefined
  selecionado: string
}) {
  const porData = new Map((dias ?? []).map((d) => [d.data, d]))
  return (
    <CalendarioMes
      {...navegacao}
      selecionado={selecionado}
      dia={(d) => {
        const passado = d < navegacao.hoje ? 'opacity-55' : ''
        const info = porData.get(d)
        if (!info) {
          return dias ? null : { detalhe: 'Carregando', classe: `animate-pulse bg-zinc-800 text-zinc-400 ${passado}` }
        }
        const detalhe =
          info.status === 'bloqueado'
            ? (info.motivo ?? ROTULO.bloqueado)
            : `${ROTULO[info.status]}${info.horarios_livres ? ` (${info.horarios_livres})` : ''}`
        return {
          detalhe: `${detalhe} · ${info.agendamentos} ${info.agendamentos === 1 ? 'agendamento' : 'agendamentos'}`,
          classe: `${COR[info.status]} ${passado}`,
        }
      }}
      legenda={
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
      }
    />
  )
}

/** Mini-calendário do financeiro: ponto nos dias com entrada no caixa; o período exibido fica realçado. */
export function MiniCalendarioCaixa({
  dias,
  falhou,
  de,
  ate,
  ...navegacao
}: Navegacao & {
  /** undefined = os pontos ainda estão chegando */
  dias: DiaResumoCaixa[] | undefined
  falhou: boolean
  /** período exibido no painel (um dia, semana ou mês) */
  de: string
  ate: string
}) {
  const porData = new Map((dias ?? []).map((d) => [d.data, d]))
  return (
    <CalendarioMes
      {...navegacao}
      selecionado={de === ate ? de : null}
      dia={(d) => {
        const info = porData.get(d)
        const noPeriodo = d >= de && d <= ate
        return {
          detalhe: info
            ? `${formatarMoeda(info.total_centavos)} em ${info.entradas} ${info.entradas === 1 ? 'entrada' : 'entradas'}`
            : dias
              ? 'Sem entradas'
              : 'Ver este dia',
          ponto: Boolean(info),
          classe: `${noPeriodo ? 'bg-amber-500/15 text-amber-100 hover:bg-amber-500/25' : 'bg-zinc-800/60 hover:bg-zinc-800'} ${
            d > navegacao.hoje ? 'text-zinc-600' : 'text-zinc-200'
          }`,
        }
      }}
      legenda={
        <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          {falhou ? (
            'Não foi possível marcar os dias com movimento.'
          ) : (
            <>
              <span className="size-1.5 rounded-full bg-amber-400" aria-hidden />
              Dia com entrada no caixa
            </>
          )}
        </p>
      }
    />
  )
}
