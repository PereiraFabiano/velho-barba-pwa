'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Clock, RotateCw } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { agruparHorarios, type SlotLivre } from '@/lib/agenda'
import { formatarDataAmigavel, formatarHora, formatarMesAno, primeiroNome } from '@/lib/format'
import type { DiaCalendarioCliente } from '@/types/database'
import { CalendarioAgendamento, somarMes } from '@/components/agenda/calendario-agendamento'

// --- Cache em memória (vive enquanto o app está aberto) --------------------------------------
// A disponibilidade muda quando alguém agenda: guardamos por pouco tempo. A confirmação sempre
// confere no servidor ("Esse horário acabou de ser ocupado"), então um cache curto é seguro.
const VALIDADE_MS = 60_000

type Entrada<T> = { em: number; valor: Promise<T>; pronto: boolean; resultado?: T }
const cacheResumo = new Map<string, Entrada<DiaCalendarioCliente[]>>()
const cacheHorariosMes = new Map<string, Entrada<Map<string, SlotLivre[]>>>()
const cacheHorariosDia = new Map<string, { em: number; slots: SlotLivre[] }>()

const fresco = (em: number) => Date.now() - em < VALIDADE_MS

/** Esquece toda a disponibilidade guardada (ao confirmar um agendamento a agenda mudou). */
export function limparCacheHorarios() {
  cacheResumo.clear()
  cacheHorariosMes.clear()
  cacheHorariosDia.clear()
}

function lembrar<T>(cache: Map<string, Entrada<T>>, chave: string, buscar: () => Promise<T>): Promise<T> {
  const atual = cache.get(chave)
  if (atual && fresco(atual.em)) return atual.valor
  const entrada: Entrada<T> = { em: Date.now(), valor: buscar(), pronto: false }
  entrada.valor.then(
    (r) => {
      entrada.pronto = true
      entrada.resultado = r
    },
    () => cache.delete(chave), // erro não fica em cache
  )
  cache.set(chave, entrada)
  return entrada.valor
}

function falha(contexto: string, error: { code?: string; message: string }): never {
  console.error(`[agendar] ${contexto}`, { code: error.code, message: error.message })
  throw new Error(contexto)
}

export type ContextoHorarios = { serviceId: string; barberId: string | null; hoje: string; ultimoDia: string }
const chaveDe = (c: ContextoHorarios, sufixo: string) => `${c.serviceId}|${c.barberId ?? 'qualquer'}|${sufixo}`

/** Status dos dias do mês (RPC resumo_mes_cliente), com cache. */
function resumoDoMes(c: ContextoHorarios, mes: string) {
  return lembrar(cacheResumo, chaveDe(c, mes), async () => {
    const { data, error } = await createClient().rpc('resumo_mes_cliente', {
      p_ano: Number(mes.slice(0, 4)),
      p_mes: Number(mes.slice(5, 7)),
      p_service_id: c.serviceId,
      p_barber_id: c.barberId,
    })
    if (error) falha('resumo_mes_cliente', error)
    return data ?? []
  })
}

async function buscarHorarios(c: ContextoHorarios, de: string, ate: string) {
  const { data, error } = await createClient().rpc('horarios_disponiveis', {
    p_service_id: c.serviceId,
    p_data_inicio: de,
    p_data_fim: ate,
    p_barber_id: c.barberId,
  })
  if (error) falha('horarios_disponiveis', error)
  return agruparHorarios(data ?? [])
}

/** Horários livres do mês inteiro numa única chamada: depois disso, trocar de dia é instantâneo. */
function horariosDoMes(c: ContextoHorarios, mes: string) {
  return lembrar(cacheHorariosMes, chaveDe(c, mes), async () => {
    const primeiro = `${mes}-01`
    const ultimo = `${somarMes(mes, 1)}-01`
    const de = primeiro < c.hoje ? c.hoje : primeiro
    // último dia do mês = véspera do dia 1 do mês seguinte (comparação de strings AAAA-MM-DD)
    const fimMes = new Date(Date.parse(`${ultimo}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    const ate = fimMes > c.ultimoDia ? c.ultimoDia : fimMes
    if (de > ate) return new Map<string, SlotLivre[]>()
    const porDia = await buscarHorarios(c, de, ate)
    const agora = Date.now()
    // Dias sem linha também entram (lista vazia): evita buscar de novo
    for (let d = de; d <= ate; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
      cacheHorariosDia.set(chaveDe(c, d), { em: agora, slots: porDia.get(d) ?? [] })
    }
    return porDia
  })
}

/** Resumo do mês já em cache (síncrono) — ou undefined. */
function resumoEmCache(c: ContextoHorarios, mes: string) {
  const e = cacheResumo.get(chaveDe(c, mes))
  return e?.resultado && fresco(e.em) ? e.resultado : undefined
}

/** Primeiro mês com vaga a partir de `mes`, avançando no máximo `saltos` meses (ex.: fim do mês lotado). */
async function primeiroMesComVaga(c: ContextoHorarios, mes: string, saltos: number) {
  let m = mes
  let dias = await resumoDoMes(c, m)
  const ultimoMes = c.ultimoDia.slice(0, 7)
  for (let i = 0; i < saltos && m < ultimoMes && !dias.some((d) => d.status === 'disponivel'); i++) {
    m = somarMes(m, 1)
    dias = await resumoDoMes(c, m)
  }
  return { mes: m, dias }
}

const primeiroLivre = (dias: DiaCalendarioCliente[], preferido?: string | null) => {
  const livres = dias.filter((x) => x.status === 'disponivel').map((x) => x.data)
  return preferido && livres.includes(preferido) ? preferido : (livres[0] ?? null)
}

/** Horários do dia já em cache (síncrono) — ou undefined. */
export function horariosEmCache(c: ContextoHorarios, dia: string) {
  const e = cacheHorariosDia.get(chaveDe(c, dia))
  return e && fresco(e.em) ? e.slots : undefined
}

/** Horários de um dia: cache → mês já carregado → consulta só do dia (rápida). */
export async function horariosDoDia(c: ContextoHorarios, dia: string) {
  const emCache = horariosEmCache(c, dia)
  if (emCache) return emCache
  const mes = cacheHorariosMes.get(chaveDe(c, dia.slice(0, 7)))
  if (mes?.pronto && fresco(mes.em)) return (await mes.valor).get(dia) ?? []
  const slots = (await buscarHorarios(c, dia, dia)).get(dia) ?? []
  cacheHorariosDia.set(chaveDe(c, dia), { em: Date.now(), slots })
  return slots
}

// --- Componente ------------------------------------------------------------------------------

/**
 * Passo 3 do assistente ("Quando?"), no navegador: trocar de dia ou de mês não recarrega a página.
 * O dia tocado acende na hora; os horários vêm do cache (o mês inteiro é buscado em segundo plano numa
 * só chamada) ou mostram um esqueleto enquanto chegam.
 * Sem dados iniciais: busca o mês sozinho (pulando meses lotados). Escolher o horário só avisa o pai — o passo
 * seguinte abre na hora, sem ida ao servidor.
 */
export function EscolhaHorario({
  serviceId,
  barberId,
  nomes,
  hoje,
  ultimoDia,
  mesInicial,
  diaInicial,
  aviso,
  aoVerQualquer,
  aoEscolherHorario,
}: {
  serviceId: string
  /** null = sem preferência */
  barberId: string | null
  nomes: Record<string, string>
  hoje: string
  ultimoDia: string
  mesInicial: string
  /** Dia a abrir (se tiver vaga); senão o primeiro dia com vaga */
  diaInicial: string | null
  aviso?: ReactNode
  /** "Ver horários de qualquer barbeiro" (só com barbeiro específico e mais de um atendendo) */
  aoVerQualquer?: () => void
  /** Horário escolhido (o pai abre o passo seguinte na hora) */
  aoEscolherHorario: (slot: SlotLivre, dia: string, mes: string) => void
}) {
  const ctx = useMemo<ContextoHorarios>(
    () => ({ serviceId, barberId, hoje, ultimoDia }),
    [serviceId, barberId, hoje, ultimoDia],
  )
  const qualquer = barberId === null

  // O que já estiver em cache aparece na primeira pintura (voltar ao passo é instantâneo)
  const [inicial] = useState(() => {
    const emCache = resumoEmCache(ctx, mesInicial)
    const d = emCache ? primeiroLivre(emCache, diaInicial) : null
    return { dias: emCache ?? null, dia: d, slots: emCache ? (d ? (horariosEmCache(ctx, d) ?? null) : []) : null }
  })
  const [mes, setMes] = useState(mesInicial)
  const [dias, setDias] = useState<DiaCalendarioCliente[] | null>(inicial.dias)
  const [dia, setDia] = useState<string | null>(inicial.dia)
  const [slots, setSlots] = useState<SlotLivre[] | null>(inicial.slots)
  const [erro, setErro] = useState(false)
  // Só a resposta do último toque vale (toques rápidos em vários dias)
  const pedido = useRef(0)

  const escolherDia = useCallback(
    (d: string) => {
      const n = ++pedido.current
      setDia(d)
      setErro(false)
      const emCache = horariosEmCache(ctx, d)
      if (emCache) {
        setSlots(emCache)
        return
      }
      setSlots(null) // esqueleto
      horariosDoDia(ctx, d).then(
        (s) => n === pedido.current && setSlots(s),
        () => n === pedido.current && setErro(true),
      )
    },
    [ctx],
  )

  /** `saltos`: sem vaga no mês, avança até N meses (abertura do passo, como o servidor fazia). */
  const trocarMes = useCallback(
    (m: string, diaPreferido?: string | null, saltos = 0) => {
      const n = ++pedido.current
      setMes(m)
      setErro(false)
      void horariosDoMes(ctx, m).catch(() => {}) // em paralelo: horários do mês para os próximos toques
      const aplicar = ({ mes: mm, dias: r }: { mes: string; dias: DiaCalendarioCliente[] }) => {
        if (n !== pedido.current) return
        if (mm !== m) {
          setMes(mm)
          void horariosDoMes(ctx, mm).catch(() => {})
        }
        setDias(r)
        const alvo = primeiroLivre(r, diaPreferido)
        if (alvo) escolherDia(alvo)
        else {
          setDia(null)
          setSlots([])
        }
      }
      // Mês já visto (ou pré-carregado) e com vaga: troca na hora, sem esqueleto
      const emCache = resumoEmCache(ctx, m)
      if (emCache && (saltos === 0 || emCache.some((x) => x.status === 'disponivel')))
        return aplicar({ mes: m, dias: emCache })
      setDias(null)
      setSlots(null)
      primeiroMesComVaga(ctx, m, saltos).then(aplicar, () => n === pedido.current && setErro(true))
    },
    [ctx, escolherDia],
  )

  // Ao abrir: busca o que não veio do cache (pulando até 2 meses lotados) e pré-carrega o resto
  useEffect(() => {
    // (fora do corpo do efeito: as funções mudam estado)
    const buscar = window.setTimeout(() => {
      if (inicial.dias === null) trocarMes(mesInicial, diaInicial, 2)
      else if (inicial.dia && inicial.slots === null) escolherDia(inicial.dia)
    }, 0)
    const ocioso = window.setTimeout(() => {
      void horariosDoMes(ctx, mesInicial).catch(() => {})
      if (mesInicial < ultimoDia.slice(0, 7)) void resumoDoMes(ctx, somarMes(mesInicial, 1)).catch(() => {})
    }, 150)
    return () => {
      window.clearTimeout(buscar)
      window.clearTimeout(ocioso)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na montagem
  }, [])

  // Ao abrir um mês, adianta o resumo do seguinte (setas ficam instantâneas)
  useEffect(() => {
    if (mes === mesInicial || mes >= ultimoDia.slice(0, 7)) return
    void resumoDoMes(ctx, somarMes(mes, 1)).catch(() => {})
  }, [ctx, mes, mesInicial, ultimoDia])

  const proximoMes = mes < ultimoDia.slice(0, 7) ? somarMes(mes, 1) : null

  return (
    <div className="grid gap-4 md:grid-cols-[20rem_minmax(0,1fr)] md:items-start">
      {/* Calendário com largura limitada; a partir de md fica ao lado dos horários (tudo visível sem rolar) */}
      <div className="mx-auto w-full max-w-sm md:sticky md:top-4">
        <CalendarioAgendamento
          mes={mes}
          dias={dias ?? []}
          carregando={dias === null && !erro}
          selecionado={dia}
          hoje={hoje}
          ultimoDia={ultimoDia}
          aoEscolherDia={(d) => escolherDia(d)}
          aoTrocarMes={(m) => trocarMes(m)}
        />
      </div>
      <div className="min-w-0 space-y-4">
        {aviso}
        {erro ? (
          <div
            className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-zinc-300"
            role="alert"
          >
            <span className="flex-1">Não foi possível carregar os horários. Verifique a conexão e tente de novo.</span>
            <button
              type="button"
              onClick={() => (dias === null || !dia ? trocarMes(mes, dia) : escolherDia(dia))}
              className="flex shrink-0 cursor-pointer items-center gap-1.5 font-medium text-amber-400"
            >
              <RotateCw className="size-4" aria-hidden />
              Tentar de novo
            </button>
          </div>
        ) : dias === null ? (
          <EsqueletoHorarios />
        ) : !dia ? (
          <Vazio>
            Nenhum horário livre em {formatarMesAno(`${mes}-01`)}
            {qualquer ? '' : ' com este barbeiro'}.
            {proximoMes && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() => trocarMes(proximoMes)}
                  className="cursor-pointer text-amber-400 underline"
                >
                  Ver o próximo mês
                </button>
              </>
            )}
            {aoVerQualquer && (
              <>
                {' '}
                <button type="button" onClick={aoVerQualquer} className="cursor-pointer text-amber-400 underline">
                  Ver horários de qualquer barbeiro
                </button>
              </>
            )}
          </Vazio>
        ) : (
          <div>
            <p className="mb-2 text-sm text-zinc-400 first-letter:uppercase" aria-live="polite">
              {formatarDataAmigavel(dia, hoje)}
            </p>
            {slots === null ? (
              <EsqueletoHorarios />
            ) : slots.length ? (
              <ul
                className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3 lg:grid-cols-4"
                aria-label="Horários livres"
              >
                {slots.map((s) => (
                  <li key={s.inicio}>
                    <button
                      type="button"
                      onClick={() => aoEscolherHorario(s, dia, mes)}
                      className="flex w-full cursor-pointer flex-col items-center rounded-xl border border-zinc-800 bg-zinc-900 py-3 font-semibold tabular-nums transition hover:border-amber-500/60 active:scale-95 active:border-amber-500 active:bg-amber-500 active:text-zinc-950"
                    >
                      {formatarHora(s.inicio)}
                      {qualquer && (
                        <span className="text-[10px] font-normal text-zinc-500">
                          {s.barbeiros.length > 1
                            ? `${s.barbeiros.length} livres`
                            : primeiroNome(nomes[s.barbeiros[0]] ?? 'Barbeiro')}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Vazio>Os horários deste dia acabaram de ser ocupados. Escolha outro dia.</Vazio>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function EsqueletoHorarios() {
  return (
    <div role="status" aria-label="Carregando horários">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3 lg:grid-cols-4" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="h-[3.25rem] animate-pulse rounded-xl border border-zinc-800 bg-zinc-900" />
        ))}
      </ul>
    </div>
  )
}

function Vazio({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl border border-dashed border-zinc-800 p-5 text-sm text-zinc-500">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}
