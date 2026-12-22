import type { CSSProperties, ReactNode } from 'react'
import { CalendarOff, CircleCheck, Lock } from 'lucide-react'
import { dataSP, formatarDiaMes, formatarDiaSemana, formatarHora, primeiroNome } from '@/lib/format'
import {
  diaDaSemana,
  ehFeriado,
  horarioDosMinutos,
  inicioDoDiaMs,
  minutosDoHorario,
  minutosNoDia,
  type CorBarbeiro,
} from '@/lib/planner'
import type { StatusAgendamento } from '@/types/database'
import { DesbloquearDia } from '@/components/agenda/desbloquear-dia'
import { LinkLocal } from '@/components/agenda/navegacao-local'

// --- Tipos ------------------------------------------------------------------------------

export type BarbeiroPlanner = { id: string; nome: string; cor: CorBarbeiro }

export type AgendamentoPlanner = {
  id: string
  inicio: string
  fim: string
  status: StatusAgendamento
  tipo: 'pacote' | 'avulso'
  barber_id: string
  cliente: string
  servico: string
  /** o cliente confirmou pelo link do lembrete (WhatsApp) */
  confirmado?: boolean
}

export type BloqueioPlanner = { id: string; barber_id: string | null; inicio: string; fim: string; motivo: string }

export type ExpedientePlanner = {
  barber_id: string
  dia_semana: number
  hora_abertura: string
  hora_fechamento: string
  almoco_inicio: string | null
  almoco_fim: string | null
  ativo: boolean
}

export type LivrePlanner = { inicio: string; fim: string; barber_id: string }

/** O que foi tocado na grade: abre o modal de ações rápidas (agendar, bloquear, liberar). */
export type ToqueGrade =
  | { tipo: 'livre'; livre: LivrePlanner }
  /** cabeçalho do dia; barberId = coluna tocada (visão Dia) */
  | { tipo: 'dia'; dia: string; barberId: string | null }
  | { tipo: 'bloqueio'; bloqueio: BloqueioPlanner; dia: string; barberId: string }

export type ContextoPlanner = {
  /** barbeiros exibidos (filtro aplicado), com a cor fixa de cada um */
  barbeiros: BarbeiroPlanner[]
  agendamentos: AgendamentoPlanner[]
  bloqueios: BloqueioPlanner[]
  expediente: ExpedientePlanner[]
  livres: LivrePlanner[]
  hoje: string
  agoraMs: number
  permissao: { admin: boolean; eu: string }
  linkAgendamento: (a: AgendamentoPlanner) => string
  linkLivre: (l: LivrePlanner) => string
  linkDia: (dia: string) => string
  aoTocar: (toque: ToqueGrade) => void
}

// --- Consultas no contexto ---------------------------------------------------------------

function expedienteDe(ctx: ContextoPlanner, barberId: string, dia: string) {
  const dow = diaDaSemana(dia)
  return ctx.expediente.find((e) => e.barber_id === barberId && e.dia_semana === dow && e.ativo)
}

function agendamentosDe(ctx: ContextoPlanner, dia: string, barberId?: string) {
  return ctx.agendamentos.filter(
    (a) => a.status !== 'cancelado' && dataSP(a.inicio) === dia && (!barberId || a.barber_id === barberId),
  )
}

/** Bloqueios que tocam o dia, no escopo do barbeiro (os da barbearia inteira valem para todos). */
function bloqueiosDe(ctx: ContextoPlanner, dia: string, barberId: string) {
  const ini = inicioDoDiaMs(dia)
  const fim = ini + 86_400_000
  return ctx.bloqueios.filter(
    (b) =>
      (b.barber_id === null || b.barber_id === barberId) &&
      Date.parse(b.inicio) < fim &&
      Date.parse(b.fim) > ini,
  )
}

/** Bloqueios que fecham o dia inteiro (feriado, folga): viram faixa com botão de desbloqueio. */
export function bloqueiosDoDiaInteiro(ctx: ContextoPlanner, dia: string) {
  const ini = inicioDoDiaMs(dia)
  const fim = ini + 86_400_000
  const exibidos = new Set(ctx.barbeiros.map((b) => b.id))
  return ctx.bloqueios.filter(
    (b) =>
      (b.barber_id === null || exibidos.has(b.barber_id)) &&
      Date.parse(b.inicio) <= ini &&
      Date.parse(b.fim) >= fim,
  )
}

// --- Faixa de dia bloqueado --------------------------------------------------------------

export function FaixasBloqueio({ ctx, dia, compacto = false }: { ctx: ContextoPlanner; dia: string; compacto?: boolean }) {
  const bloqueios = bloqueiosDoDiaInteiro(ctx, dia)
  if (!bloqueios.length) return null
  const { admin, eu } = ctx.permissao
  const nome = (id: string) => primeiroNome(ctx.barbeiros.find((b) => b.id === id)?.nome ?? 'Barbeiro')

  return (
    <div className={compacto ? 'space-y-1' : 'space-y-2'}>
      {bloqueios.map((b) => {
        const geral = b.barber_id === null
        const feriado = ehFeriado(b.motivo)
        const botoes: ReactNode[] = []
        if (geral && admin) {
          botoes.push(
            <DesbloquearDia
              key="todos"
              blockId={b.id}
              data={dia}
              compacto={compacto}
              rotulo="Desbloquear dia"
              confirmacao="Abrir a agenda de todos neste dia?"
            />,
          )
          if (!compacto && ctx.barbeiros.length === 1) {
            const so = ctx.barbeiros[0]
            botoes.push(
              <DesbloquearDia
                key="so"
                blockId={b.id}
                data={dia}
                barberId={so.id}
                rotulo={`Abrir só para ${primeiroNome(so.nome)}`}
                confirmacao={`Abrir só a agenda de ${primeiroNome(so.nome)}?`}
              />,
            )
          }
        } else if (geral) {
          botoes.push(
            <DesbloquearDia
              key="eu"
              blockId={b.id}
              data={dia}
              barberId={eu}
              compacto={compacto}
              rotulo={compacto ? 'Abrir minha' : 'Abrir minha agenda'}
              confirmacao="Abrir só a sua agenda neste dia?"
            />,
          )
        } else if (admin || b.barber_id === eu) {
          botoes.push(
            <DesbloquearDia
              key="barbeiro"
              blockId={b.id}
              data={dia}
              compacto={compacto}
              rotulo="Desbloquear dia"
              confirmacao="Abrir esta agenda neste dia?"
            />,
          )
        }

        const escopo = geral ? 'Barbearia fechada' : `Agenda de ${nome(b.barber_id!)} bloqueada`
        return compacto ? (
          <div
            key={b.id}
            className={`space-y-1 rounded-md px-1.5 py-1 text-left text-[11px] leading-tight ${
              feriado ? 'bg-rose-500/15 text-rose-200' : 'bg-zinc-800 text-zinc-300'
            }`}
          >
            <p className="line-clamp-2 font-medium" title={`${b.motivo} — ${escopo}`}>
              {b.motivo}
              {!geral && <span className="font-normal text-zinc-400"> · {nome(b.barber_id!)}</span>}
            </p>
            {botoes}
          </div>
        ) : (
          <div
            key={b.id}
            className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 ${
              feriado ? 'border-rose-500/30 bg-rose-500/10' : 'border-zinc-700 bg-zinc-900'
            }`}
          >
            <CalendarOff className={`size-4 shrink-0 ${feriado ? 'text-rose-300' : 'text-zinc-400'}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{b.motivo}</p>
              <p className="text-xs text-zinc-400">{escopo} o dia todo. Nenhum horário é oferecido aos clientes.</p>
            </div>
            <div className="flex flex-wrap gap-2">{botoes}</div>
          </div>
        )
      })}
    </div>
  )
}

/** Motivos dos dias bloqueados no cabeçalho da semana (o toque no cabeçalho abre as ações). */
function ChipsBloqueio({ ctx, dia }: { ctx: ContextoPlanner; dia: string }) {
  const bloqueios = bloqueiosDoDiaInteiro(ctx, dia)
  if (!bloqueios.length) return null
  const nome = (id: string) => primeiroNome(ctx.barbeiros.find((b) => b.id === id)?.nome ?? 'Barbeiro')
  return (
    <span className="block space-y-1">
      {bloqueios.map((b) => (
        <span
          key={b.id}
          className={`flex items-start gap-1 rounded-md px-1.5 py-1 text-left text-[11px] leading-tight ${
            ehFeriado(b.motivo) ? 'bg-rose-500/15 text-rose-200' : 'bg-zinc-800 text-zinc-300'
          }`}
        >
          <Lock className="mt-px size-3 shrink-0" aria-hidden />
          <span className="line-clamp-2 font-medium">
            {b.motivo}
            {b.barber_id && <span className="font-normal text-zinc-400"> · {nome(b.barber_id)}</span>}
          </span>
        </span>
      ))}
    </span>
  )
}

// --- Grade de horários (dia e semana) ---------------------------------------------------

type Coluna = { dia: string; barbeiro: BarbeiroPlanner | null }

/**
 * Grade estilo planner: colunas por (dia, barbeiro), linhas por horário.
 * Mostra expediente/almoço, bloqueios, agendamentos (cor do barbeiro) e espaços livres clicáveis.
 * `semana`: colunas estreitas, só barbeiros que trabalham no dia; dia sem ninguém vira coluna "Fechado".
 */
export function GradeHorarios({ ctx, dias, semana = false }: { ctx: ContextoPlanner; dias: string[]; semana?: boolean }) {
  const colunas: Coluna[] = []
  for (const dia of dias) {
    const doDia = semana
      ? ctx.barbeiros.filter((b) => expedienteDe(ctx, b.id, dia) || agendamentosDe(ctx, dia, b.id).length)
      : ctx.barbeiros
    if (doDia.length) doDia.forEach((b) => colunas.push({ dia, barbeiro: b }))
    else colunas.push({ dia, barbeiro: null })
  }

  // Faixa de horas: expediente dos barbeiros exibidos + agendamentos fora dele
  let ini = Infinity
  let fim = -Infinity
  for (const dia of dias) {
    for (const b of ctx.barbeiros) {
      const e = expedienteDe(ctx, b.id, dia)
      if (!e) continue
      ini = Math.min(ini, minutosDoHorario(e.hora_abertura))
      fim = Math.max(fim, minutosDoHorario(e.hora_fechamento))
    }
    for (const a of agendamentosDe(ctx, dia)) {
      ini = Math.min(ini, minutosNoDia(a.inicio, dia))
      fim = Math.max(fim, minutosNoDia(a.fim, dia))
    }
  }
  if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim <= ini) {
    ini = 9 * 60
    fim = 19 * 60
  }
  ini = Math.max(0, Math.floor(ini / 60) * 60)
  fim = Math.min(24 * 60, Math.ceil(fim / 60) * 60)

  const escala = semana ? 1 : 1.3 // px por minuto
  const altura = (fim - ini) * escala
  const px = (min: number) => (min - ini) * escala
  const horas = Array.from({ length: (fim - ini) / 60 + 1 }, (_, i) => ini + i * 60)

  const larguras = colunas.map((c) =>
    c.barbeiro ? `minmax(${semana ? 72 : 150}px, 1fr)` : semana ? 'minmax(44px, 0.35fr)' : 'minmax(150px, 1fr)',
  )
  const grade: CSSProperties = { gridTemplateColumns: `3rem ${larguras.join(' ')}` }
  const linhasHora: CSSProperties = {
    height: altura,
    backgroundImage: `repeating-linear-gradient(to bottom, rgb(39 39 42 / 0.9) 0 1px, transparent 1px ${60 * escala}px)`,
  }
  const subcabecalho = semana && ctx.barbeiros.length > 1

  // Cabeçalho de dia (semana): ocupa as colunas daquele dia
  const grupos = dias.map((dia) => ({ dia, n: colunas.filter((c) => c.dia === dia).length }))

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div className="grid min-w-full rounded-2xl border border-zinc-800 bg-zinc-950" style={grade}>
        {/* Cabeçalho */}
        {semana ? (
          <>
            <div className="border-b border-zinc-800" />
            {grupos.map(({ dia, n }) => {
              const ehHoje = dia === ctx.hoje
              return (
                <button
                  key={dia}
                  type="button"
                  onClick={() => ctx.aoTocar({ tipo: 'dia', dia, barberId: null })}
                  aria-label={`${formatarDiaSemana(dia, 'longo')}, ${formatarDiaMes(dia)}: ver, bloquear ou liberar o dia`}
                  style={{ gridColumn: `span ${n}` }}
                  className="space-y-1 border-b border-l border-zinc-800 p-1.5 text-center transition hover:bg-zinc-900"
                >
                  <span
                    className={`mx-auto flex w-fit flex-col items-center rounded-lg px-2 py-0.5 ${
                      ehHoje ? 'text-amber-300' : 'text-zinc-300'
                    }`}
                  >
                    <span className="text-[11px] uppercase">{formatarDiaSemana(dia)}</span>
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        ehHoje ? 'rounded-full bg-amber-500 px-1.5 text-zinc-950' : ''
                      }`}
                    >
                      {formatarDiaMes(dia)}
                    </span>
                  </span>
                  <ChipsBloqueio ctx={ctx} dia={dia} />
                </button>
              )
            })}
            {subcabecalho && (
              <>
                <div className="border-b border-zinc-800" />
                {colunas.map((c) => (
                  <div
                    key={`${c.dia}-${c.barbeiro?.id ?? 'fechado'}-sub`}
                    className="flex items-center justify-center gap-1 truncate border-b border-l border-zinc-800 px-1 py-1 text-[11px] text-zinc-400"
                  >
                    {c.barbeiro ? (
                      <>
                        <span className={`size-2 shrink-0 rounded-full ${c.barbeiro.cor.ponto}`} aria-hidden />
                        <span className="truncate">{primeiroNome(c.barbeiro.nome)}</span>
                      </>
                    ) : null}
                  </div>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            <div className="border-b border-zinc-800" />
            {colunas.map((c) => (
              <button
                key={`${c.dia}-${c.barbeiro?.id ?? 'fechado'}-cab`}
                type="button"
                onClick={() => ctx.aoTocar({ tipo: 'dia', dia: c.dia, barberId: c.barbeiro?.id ?? null })}
                aria-label={`${c.barbeiro?.nome ?? 'Agenda'}: bloquear ou liberar o dia`}
                className="flex items-center justify-center gap-2 border-b border-l border-zinc-800 px-2 py-2.5 text-sm font-medium transition hover:bg-zinc-900"
              >
                {c.barbeiro && (
                  <>
                    <span className={`size-2.5 shrink-0 rounded-full ${c.barbeiro.cor.ponto}`} aria-hidden />
                    <span className="truncate">{c.barbeiro.nome}</span>
                  </>
                )}
                <Lock className="size-3.5 shrink-0 text-zinc-600" aria-hidden />
              </button>
            ))}
          </>
        )}

        {/* Régua de horas */}
        <div className="relative" style={{ height: altura }}>
          {horas.map((m) => (
            <span
              key={m}
              className="absolute right-1.5 -translate-y-1/2 text-[10px] text-zinc-500 tabular-nums first:translate-y-0"
              style={{ top: px(m) }}
            >
              {m < fim ? horarioDosMinutos(m) : ''}
            </span>
          ))}
        </div>

        {/* Colunas */}
        {colunas.map((c) => (
          <div
            key={`${c.dia}-${c.barbeiro?.id ?? 'fechado'}`}
            className="relative border-l border-zinc-800"
            style={linhasHora}
          >
            {c.barbeiro ? (
              <ColunaBarbeiro ctx={ctx} dia={c.dia} barbeiro={c.barbeiro} px={px} escala={escala} semana={semana} fimGrade={fim} />
            ) : (
              <p className="absolute inset-x-0 top-3 text-center text-[11px] text-zinc-600 [writing-mode:vertical-rl] mx-auto">
                Fechado
              </p>
            )}
            {c.dia === ctx.hoje && <LinhaAgora ctx={ctx} dia={c.dia} px={px} ini={ini} fim={fim} />}
          </div>
        ))}
      </div>
    </div>
  )
}

function LinhaAgora({
  ctx,
  dia,
  px,
  ini,
  fim,
}: {
  ctx: ContextoPlanner
  dia: string
  px: (m: number) => number
  ini: number
  fim: number
}) {
  const agora = minutosNoDia(ctx.agoraMs, dia)
  if (agora < ini || agora > fim) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-red-500" style={{ top: px(agora) }} aria-hidden>
      <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-red-500" />
    </div>
  )
}

function ColunaBarbeiro({
  ctx,
  dia,
  barbeiro,
  px,
  escala,
  semana,
  fimGrade,
}: {
  ctx: ContextoPlanner
  dia: string
  barbeiro: BarbeiroPlanner
  px: (m: number) => number
  escala: number
  semana: boolean
  fimGrade: number
}) {
  const e = expedienteDe(ctx, barbeiro.id, dia)
  const turnos: [number, number][] = e
    ? ([
        [minutosDoHorario(e.hora_abertura), minutosDoHorario(e.almoco_inicio ?? e.hora_fechamento)],
        e.almoco_fim ? [minutosDoHorario(e.almoco_fim), minutosDoHorario(e.hora_fechamento)] : null,
      ].filter((t): t is [number, number] => !!t && t[1] > t[0]))
    : []
  const almoco = e?.almoco_inicio && e.almoco_fim ? [minutosDoHorario(e.almoco_inicio), minutosDoHorario(e.almoco_fim)] : null
  const livres = ctx.livres.filter((l) => l.barber_id === barbeiro.id && dataSP(l.inicio) === dia)
  const ags = agendamentosDe(ctx, dia, barbeiro.id)
  const bloqueios = bloqueiosDe(ctx, dia, barbeiro.id)
  const nome = primeiroNome(barbeiro.nome)

  return (
    <>
      {/* Expediente (fora dele fica escuro) */}
      {turnos.map(([a, b]) => (
        <div key={a} className="absolute inset-x-0 bg-zinc-900/70" style={{ top: px(a), height: (b - a) * escala }} aria-hidden />
      ))}
      {almoco && (
        <p
          className="absolute inset-x-0 flex items-center justify-center text-[10px] text-zinc-600"
          style={{ top: px(almoco[0]), height: (almoco[1] - almoco[0]) * escala }}
        >
          Almoço
        </p>
      )}
      {!e && !semana && (
        <p className="absolute inset-x-0 top-3 text-center text-xs text-zinc-600">Não atende neste dia</p>
      )}

      {/* Bloqueios */}
      {bloqueios.map((b) => {
        const a = Math.max(minutosNoDia(b.inicio, dia), 0)
        const z = Math.min(minutosNoDia(b.fim, dia), fimGrade)
        const topo = Math.max(px(a), 0)
        const alt = px(z) - topo
        if (alt <= 0) return null
        return (
          <button
            key={b.id}
            type="button"
            onClick={() => ctx.aoTocar({ tipo: 'bloqueio', bloqueio: b, dia, barberId: barbeiro.id })}
            title={`${b.motivo} — toque para liberar`}
            aria-label={`Bloqueado: ${b.motivo}. Liberar`}
            className="absolute inset-x-0 z-10 overflow-hidden border-y border-rose-500/20 bg-[repeating-linear-gradient(135deg,rgb(244_63_94/0.12)_0_6px,transparent_6px_12px)] px-1.5 py-1 text-left align-top text-[11px] text-rose-200/90 transition hover:bg-rose-500/10"
            style={{ top: topo, height: alt }}
          >
            <span className="line-clamp-2 flex items-start gap-1">
              <Lock className="mt-px size-3 shrink-0" aria-hidden />
              {b.motivo}
            </span>
          </button>
        )
      })}

      {/* Espaços livres: toque para agendar ou bloquear */}
      {livres.map((l) => {
        const a = minutosNoDia(l.inicio, dia)
        const z = minutosNoDia(l.fim, dia)
        const hora = formatarHora(l.inicio)
        return (
          <button
            key={l.inicio}
            type="button"
            onClick={() => ctx.aoTocar({ tipo: 'livre', livre: l })}
            aria-label={`Livre com ${nome} em ${formatarDiaMes(dia)} às ${hora}: agendar ou bloquear`}
            title={`Livre — agendar ou bloquear com ${nome} às ${hora}`}
            className={`absolute inset-x-1 z-10 flex items-start gap-1 rounded-md text-left border border-dashed border-zinc-700/80 px-1.5 py-1 text-[11px] text-zinc-500 transition ${barbeiro.cor.livre}`}
            style={{ top: px(a) + 1, height: (z - a) * escala - 2 }}
          >
            <span className="font-medium tabular-nums">{hora}</span>
            {!semana && <span>· Livre</span>}
            <span className="ml-auto" aria-hidden>
              +
            </span>
          </button>
        )
      })}

      {/* Agendamentos */}
      {ags.map((ag) => {
        const a = minutosNoDia(ag.inicio, dia)
        const z = minutosNoDia(ag.fim, dia)
        const finalizado = ag.status !== 'agendado'
        const alt = (z - a) * escala - 2
        return (
          <LinkLocal
            key={ag.id}
            href={ctx.linkAgendamento(ag)}
            title={`${formatarHora(ag.inicio)}–${formatarHora(ag.fim)} · ${ag.cliente} · ${ag.servico} · ${
              ag.tipo === 'pacote' ? 'Pacote' : 'Avulso'
            }${ag.confirmado && !finalizado ? ' · Confirmado pelo cliente' : ''}`}
            className={`absolute inset-x-0.5 z-10 flex flex-col overflow-hidden rounded-md border-l-4 px-1.5 py-1 text-[11px] leading-tight text-zinc-100 transition ${
              barbeiro.cor.bloco
            } ${finalizado ? 'opacity-55' : ''}`}
            style={{ top: px(a) + 1, height: alt }}
          >
            <span className="flex items-center gap-1">
              <span className="tabular-nums text-zinc-300">{formatarHora(ag.inicio)}</span>
              <span
                className={`rounded px-1 text-[9px] font-bold tracking-wide ${
                  ag.tipo === 'pacote' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-600 text-zinc-50'
                }`}
              >
                {ag.tipo === 'pacote' ? 'PACOTE' : 'AVULSO'}
              </span>
              {ag.status === 'concluido' && <span className="text-emerald-300">✓</span>}
              {ag.status === 'nao_compareceu' && <span className="text-red-300">falta</span>}
              {ag.confirmado && !finalizado && (
                <CircleCheck className="size-3.5 shrink-0 text-emerald-400" aria-label="Confirmado pelo cliente" />
              )}
            </span>
            <span className={`truncate font-semibold ${ag.status === 'nao_compareceu' ? 'line-through' : ''}`}>
              {ag.cliente}
            </span>
            {alt > 44 && <span className="truncate text-zinc-300">{ag.servico}</span>}
          </LinkLocal>
        )
      })}
    </>
  )
}

// --- Mês ---------------------------------------------------------------------------------

const CABECALHO_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function VisaoMes({ ctx, dias, mes }: { ctx: ContextoPlanner; dias: string[]; mes: string }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-800">
      <div className="grid grid-cols-7 border-b border-zinc-800 bg-zinc-900/60 text-center text-[11px] text-zinc-500 uppercase">
        {CABECALHO_SEMANA.map((d) => (
          <div key={d} className="py-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {dias.map((dia) => {
          const foraDoMes = dia.slice(0, 7) !== mes
          const ehHoje = dia === ctx.hoje
          const bloqueios = bloqueiosDoDiaInteiro(ctx, dia)
          const contagens = ctx.barbeiros
            .map((b) => ({ b, n: agendamentosDe(ctx, dia, b.id).length }))
            .filter((c) => c.n > 0)
          return (
            <LinkLocal
              key={dia}
              href={ctx.linkDia(dia)}
              className={`flex min-h-20 flex-col gap-1 border-b border-l border-zinc-800 p-1.5 transition first:border-l-0 hover:bg-zinc-900 sm:min-h-28 sm:p-2 [&:nth-child(7n+1)]:border-l-0 ${
                foraDoMes ? 'bg-zinc-950 text-zinc-600' : 'bg-zinc-950/40'
              }`}
            >
              <span
                className={`w-fit text-xs font-semibold tabular-nums sm:text-sm ${
                  ehHoje ? 'rounded-full bg-amber-500 px-1.5 text-zinc-950' : ''
                }`}
              >
                {Number(dia.slice(8))}
              </span>
              {bloqueios.map((b) => (
                <span
                  key={b.id}
                  title={b.motivo}
                  className={`line-clamp-2 rounded px-1 text-[10px] leading-tight sm:text-[11px] ${
                    ehFeriado(b.motivo) ? 'bg-rose-500/15 text-rose-200' : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {b.motivo.replace(/^feriado:\s*/i, '')}
                </span>
              ))}
              <span className="mt-auto flex flex-wrap gap-x-2 gap-y-0.5">
                {contagens.map(({ b, n }) => (
                  <span key={b.id} className="flex items-center gap-1 text-[11px] text-zinc-300 tabular-nums" title={`${b.nome}: ${n}`}>
                    <span className={`size-2 rounded-full ${b.cor.ponto}`} aria-hidden />
                    {n}
                  </span>
                ))}
              </span>
            </LinkLocal>
          )
        })}
      </div>
    </div>
  )
}
