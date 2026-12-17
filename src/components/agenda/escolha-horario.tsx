'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react'
import { Clock, Loader2, RotateCw } from 'lucide-react'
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

type Contexto = { serviceId: string; barberId: string | null; hoje: string; ultimoDia: string }
const chaveDe = (c: Contexto, sufixo: string) => `${c.serviceId}|${c.barberId ?? 'qualquer'}|${sufixo}`

/** Status dos dias do mês (RPC resumo_mes_cliente), com cache. */
function resumoDoMes(c: Contexto, mes: string) {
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

async function buscarHorarios(c: Contexto, de: string, ate: string) {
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
function horariosDoMes(c: Contexto, mes: string) {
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
function resumoEmCache(c: Contexto, mes: string) {
  const e = cacheResumo.get(chaveDe(c, mes))
  return e?.resultado && fresco(e.em) ? e.resultado : undefined
}

/** Primeiro mês com vaga a partir de `mes`, avançando no máximo `saltos` meses (ex.: fim do mês lotado). */
async function primeiroMesComVaga(c: Contexto, mes: string, saltos: number) {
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
function horariosEmCache(c: Contexto, dia: string) {
  const e = cacheHorariosDia.get(chaveDe(c, dia))
  return e && fresco(e.em) ? e.slots : undefined
}

/** Horários de um dia: cache → mês já carregado → consulta só do dia (rápida). */
async function horariosDoDia(c: Contexto, dia: string) {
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
 *
 * Dois modos:
 * - **URL** (equipe, `caminho` + dados iniciais do servidor): a URL acompanha (?mes&data) via replaceState e
 *   escolher o horário navega para o passo seguinte, com spinner no botão tocado e os demais travados.
 * - **Local** (cliente, `aoEscolherHorario`): sem dados iniciais, busca o mês sozinho (pulando meses lotados)
 *   e escolher o horário só avisa o pai — o passo seguinte abre na hora, sem ida ao servidor.
 */
export function EscolhaHorario({
  caminho,
  parametros,
  serviceId,
  barberId,
  nomes,
  hoje,
  ultimoDia,
  mesInicial,
  diasIniciais = null,
  diaInicial,
  slotsIniciais = null,
  aviso,
  linkQualquer = null,
  aoVerQualquer,
  aoEscolherHorario,
}: {
  /** Modo URL: ex.: /admin/agenda/novo */
  caminho?: string
  /** Modo URL: parâmetros fixos (cliente escolhido pela equipe, serviço, barbeiro) */
  parametros?: Record<string, string>
  serviceId: string
  /** null = sem preferência */
  barberId: string | null
  nomes: Record<string, string>
  hoje: string
  ultimoDia: string
  mesInicial: string
  /** Vindos do servidor (modo URL). null = o componente busca (modo local). */
  diasIniciais?: DiaCalendarioCliente[] | null
  /** Dia a abrir (se tiver vaga); senão o primeiro dia com vaga */
  diaInicial: string | null
  slotsIniciais?: SlotLivre[] | null
  aviso?: ReactNode
  /** "Ver horários de qualquer barbeiro" (só com barbeiro específico e mais de um atendendo) */
  linkQualquer?: string | null
  /** Mesmo atalho, no modo local */
  aoVerQualquer?: () => void
  /** Modo local: horário escolhido (o pai abre o passo seguinte na hora) */
  aoEscolherHorario?: (slot: SlotLivre, dia: string, mes: string) => void
}) {
  const router = useRouter()
  const ctx = useMemo<Contexto>(() => ({ serviceId, barberId, hoje, ultimoDia }), [serviceId, barberId, hoje, ultimoDia])
  const qualquer = barberId === null

  // Modo local: o que já estiver em cache aparece na primeira pintura (voltar ao passo é instantâneo)
  const [inicial] = useState(() => {
    if (diasIniciais) return { dias: diasIniciais, dia: diaInicial, slots: slotsIniciais }
    const emCache = resumoEmCache(ctx, mesInicial)
    const d = emCache ? primeiroLivre(emCache, diaInicial) : null
    return { dias: emCache ?? null, dia: d, slots: emCache ? (d ? (horariosEmCache(ctx, d) ?? null) : []) : null }
  })
  const [mes, setMes] = useState(mesInicial)
  const [dias, setDias] = useState<DiaCalendarioCliente[] | null>(inicial.dias)
  const [dia, setDia] = useState<string | null>(inicial.dia)
  const [slots, setSlots] = useState<SlotLivre[] | null>(inicial.slots)
  const [erro, setErro] = useState(false)
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [indo, iniciar] = useTransition()
  // Só a resposta do último toque vale (toques rápidos em vários dias)
  const pedido = useRef(0)

  const url = useCallback(
    (extra: Record<string, string>) => `${caminho}?${new URLSearchParams({ ...parametros, ...extra }).toString()}`,
    [caminho, parametros],
  )

  const sincronizarUrl = useCallback(
    (m: string, d: string | null) => {
      if (caminho) window.history.replaceState(null, '', url(d ? { mes: m, data: d } : { mes: m }))
    },
    [caminho, url],
  )

  const escolherDia = useCallback(
    (d: string, m: string) => {
      const n = ++pedido.current
      setDia(d)
      setErro(false)
      sincronizarUrl(m, d)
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
    [ctx, sincronizarUrl],
  )

  /** `saltos`: sem vaga no mês, avança até N meses (abertura do passo, como o servidor fazia). */
  const trocarMes = useCallback(
    (m: string, diaPreferido?: string | null, saltos = 0) => {
      const n = ++pedido.current
      setMes(m)
      setErro(false)
      sincronizarUrl(m, null)
      void horariosDoMes(ctx, m).catch(() => {}) // em paralelo: horários do mês para os próximos toques
      const aplicar = ({ mes: mm, dias: r }: { mes: string; dias: DiaCalendarioCliente[] }) => {
        if (n !== pedido.current) return
        if (mm !== m) {
          setMes(mm)
          sincronizarUrl(mm, null)
          void horariosDoMes(ctx, mm).catch(() => {})
        }
        setDias(r)
        const alvo = primeiroLivre(r, diaPreferido)
        if (alvo) escolherDia(alvo, mm)
        else {
          setDia(null)
          setSlots([])
        }
      }
      // Mês já visto (ou pré-carregado) e com vaga: troca na hora, sem esqueleto
      const emCache = resumoEmCache(ctx, m)
      if (emCache && (saltos === 0 || emCache.some((x) => x.status === 'disponivel'))) return aplicar({ mes: m, dias: emCache })
      setDias(null)
      setSlots(null)
      primeiroMesComVaga(ctx, m, saltos).then(aplicar, () => n === pedido.current && setErro(true))
    },
    [ctx, escolherDia, sincronizarUrl],
  )

  // Primeira montagem: guarda o que veio do servidor (ou busca, no modo local) e pré-carrega o resto
  useEffect(() => {
    const ociosoLocal = () =>
      window.setTimeout(() => {
        void horariosDoMes(ctx, mesInicial).catch(() => {})
        if (mesInicial < ultimoDia.slice(0, 7)) void resumoDoMes(ctx, somarMes(mesInicial, 1)).catch(() => {})
      }, 150)

    if (!diasIniciais) {
      // Modo local: o que não veio do cache é buscado agora (pulando até 2 meses lotados)
      // (fora do corpo do efeito, como o "restaurar" abaixo: as funções mudam estado)
      const buscar = window.setTimeout(() => {
        if (inicial.dias === null) trocarMes(mesInicial, diaInicial, 2)
        else if (inicial.dia && inicial.slots === null) escolherDia(inicial.dia, mesInicial)
      }, 0)
      const ocioso = ociosoLocal()
      return () => {
        window.clearTimeout(buscar)
        window.clearTimeout(ocioso)
      }
    }

    const agora = Date.now()
    // O que veio do servidor é o dado mais novo: sempre substitui o cache
    cacheResumo.set(chaveDe(ctx, mesInicial), {
      em: agora,
      valor: Promise.resolve(diasIniciais),
      pronto: true,
      resultado: diasIniciais,
    })
    if (diaInicial && slotsIniciais) cacheHorariosDia.set(chaveDe(ctx, diaInicial), { em: agora, slots: slotsIniciais })

    // Voltar do navegador pode restaurar esta tela com a URL de um dia escolhido depois (replaceState)
    const restaurar = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search)
      const mesUrl = q.get('mes')
      const diaUrl = q.get('data')
      const mesValido = mesUrl && /^\d{4}-\d{2}$/.test(mesUrl) && mesUrl >= hoje.slice(0, 7) && mesUrl <= ultimoDia.slice(0, 7)
      if (mesValido && mesUrl !== mesInicial) trocarMes(mesUrl, diaUrl)
      else if (diaUrl && diaUrl !== diaInicial && diasIniciais.some((x) => x.data === diaUrl && x.status === 'disponivel'))
        escolherDia(diaUrl, mesInicial)
    }, 0)

    const ocioso = ociosoLocal()
    return () => {
      window.clearTimeout(restaurar)
      window.clearTimeout(ocioso)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na montagem
  }, [])

  // Ao abrir um mês, adianta o resumo do seguinte (setas ficam instantâneas)
  useEffect(() => {
    if (mes === mesInicial || mes >= ultimoDia.slice(0, 7)) return
    void resumoDoMes(ctx, somarMes(mes, 1)).catch(() => {})
  }, [ctx, mes, mesInicial, ultimoDia])

  const travado = escolhido !== null && indo
  function escolherHorario(s: SlotLivre) {
    if (travado || !dia) return // trava toque duplo
    if (aoEscolherHorario) return aoEscolherHorario(s, dia, mes) // modo local: passo seguinte na hora
    setEscolhido(s.inicio)
    iniciar(() => router.push(url({ mes, data: dia, inicio: s.inicio })))
  }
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
          aoEscolherDia={(d) => !travado && escolherDia(d, mes)}
          aoTrocarMes={(m) => !travado && trocarMes(m)}
        />
      </div>
      <div className="min-w-0 space-y-4">
        {aviso}
        {erro ? (
          <div className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-zinc-300" role="alert">
            <span className="flex-1">Não foi possível carregar os horários. Verifique a conexão e tente de novo.</span>
            <button
              type="button"
              onClick={() => (dias === null || !dia ? trocarMes(mes, dia) : escolherDia(dia, mes))}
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
                <button type="button" onClick={() => trocarMes(proximoMes)} className="cursor-pointer text-amber-400 underline">
                  Ver o próximo mês
                </button>
              </>
            )}
            {linkQualquer ? (
              <>
                {' '}
                <Link href={linkQualquer} className="text-amber-400 underline">
                  Ver horários de qualquer barbeiro
                </Link>
              </>
            ) : aoVerQualquer ? (
              <>
                {' '}
                <button type="button" onClick={aoVerQualquer} className="cursor-pointer text-amber-400 underline">
                  Ver horários de qualquer barbeiro
                </button>
              </>
            ) : null}
          </Vazio>
        ) : (
          <div>
            <p className="mb-2 text-sm text-zinc-400 first-letter:uppercase" aria-live="polite">
              {formatarDataAmigavel(dia, hoje)}
            </p>
            {slots === null ? (
              <EsqueletoHorarios />
            ) : slots.length ? (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-3 lg:grid-cols-4" aria-label="Horários livres">
                {slots.map((s) => {
                  const este = travado && escolhido === s.inicio
                  return (
                    <li key={s.inicio}>
                      <button
                        type="button"
                        onClick={() => escolherHorario(s)}
                        disabled={travado}
                        aria-busy={este || undefined}
                        className={`flex w-full cursor-pointer flex-col items-center rounded-xl border py-3 font-semibold tabular-nums transition active:scale-95 disabled:cursor-wait ${
                          este
                            ? 'border-amber-500 bg-amber-500 text-zinc-950'
                            : 'border-zinc-800 bg-zinc-900 hover:border-amber-500/60 disabled:opacity-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          {este && <Loader2 className="size-4 animate-spin" aria-hidden />}
                          {formatarHora(s.inicio)}
                        </span>
                        {qualquer && (
                          <span className={`text-[10px] font-normal ${este ? 'text-zinc-800' : 'text-zinc-500'}`}>
                            {s.barbeiros.length > 1
                              ? `${s.barbeiros.length} livres`
                              : primeiroNome(nomes[s.barbeiros[0]] ?? 'Barbeiro')}
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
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

function EsqueletoHorarios() {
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
