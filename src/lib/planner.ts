// Cálculos da agenda em grade (planner) da equipe: períodos, posições e cores.
// Datas de calendário são "AAAA-MM-DD" no fuso de São Paulo (offset fixo -03:00, ver instanteSP).

import { instanteSP } from '@/lib/agenda'
import { formatarDiaMes, formatarMesAno, somarDias } from '@/lib/format'

export type Visao = 'dia' | 'semana' | 'mes'

export function visaoDaUrl(valor: unknown): Visao | null {
  return valor === 'dia' || valor === 'semana' || valor === 'mes' ? valor : null
}

/** 0 = domingo ... 6 = sábado (mesmo padrão de barber_hours.dia_semana). */
export function diaDaSemana(dataISO: string) {
  const [a, m, d] = dataISO.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay()
}

/** Domingo da semana da data. */
export function inicioDaSemana(dataISO: string) {
  return somarDias(dataISO, -diaDaSemana(dataISO))
}

export function diasEntreInclusive(de: string, ate: string) {
  const dias: string[] = []
  for (let d = de; d <= ate; d = somarDias(d, 1)) dias.push(d)
  return dias
}

/** Semanas completas (domingo a sábado) que cobrem o mês da data. */
export function gradeDoMes(dataISO: string) {
  const primeiro = `${dataISO.slice(0, 7)}-01`
  const [a, m] = primeiro.split('-').map(Number)
  const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)
  const inicio = inicioDaSemana(primeiro)
  const fim = somarDias(inicioDaSemana(ultimo), 6)
  return { primeiro, ultimo, inicio, fim, dias: diasEntreInclusive(inicio, fim) }
}

/** Mesmo dia no mês anterior/seguinte (limitado ao último dia do mês). */
export function somarMeses(dataISO: string, meses: number) {
  const [a, m, d] = dataISO.split('-').map(Number)
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1))
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate()
  alvo.setUTCDate(Math.min(d, ultimoDia))
  return alvo.toISOString().slice(0, 10)
}

/** Período consultado e título de cada visão. */
export function periodoDaVisao(visao: Visao, data: string) {
  if (visao === 'dia') return { de: data, ate: data, dias: [data] }
  if (visao === 'semana') {
    const de = inicioDaSemana(data)
    const ate = somarDias(de, 6)
    return { de, ate, dias: diasEntreInclusive(de, ate) }
  }
  const g = gradeDoMes(data)
  return { de: g.inicio, ate: g.fim, dias: g.dias }
}

export function tituloDaSemana(data: string) {
  const de = inicioDaSemana(data)
  const ate = somarDias(de, 6)
  return `${formatarDiaMes(de)} a ${formatarDiaMes(ate)}/${ate.slice(0, 4)}`
}

export function tituloDoMes(data: string) {
  return formatarMesAno(data)
}

/** Navegação: anterior/próximo período da visão. */
export function deslocar(visao: Visao, data: string, passos: number) {
  if (visao === 'dia') return somarDias(data, passos)
  if (visao === 'semana') return somarDias(data, 7 * passos)
  return somarMeses(data, passos)
}

// --- Posições na grade -------------------------------------------------------------

/** Instante atual (ms) — linha "agora" da grade. */
export function instanteAtualMs() {
  return Date.now()
}

/** Início do dia (ms) em São Paulo. */
export function inicioDoDiaMs(dataISO: string) {
  return Date.parse(instanteSP(dataISO))
}

/** Minutos desde 00:00 (SP) do dia `dataISO` até o instante (pode passar de 1440 ou ser negativo). */
export function minutosNoDia(instante: string | number, dataISO: string) {
  const ms = typeof instante === 'number' ? instante : Date.parse(instante)
  return Math.round((ms - inicioDoDiaMs(dataISO)) / 60_000)
}

/** "09:30:00" -> 570 */
export function minutosDoHorario(hhmmss: string) {
  const [h, m] = hhmmss.split(':').map(Number)
  return h * 60 + m
}

/** 570 -> "09:30" */
export function horarioDosMinutos(min: number) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

// --- Cores fixas por barbeiro ----------------------------------------------------------
// Ordem = ordem de listar_barbeiros (por nome). Classes completas (o Tailwind só gera o que vê escrito).

export type CorBarbeiro = {
  ponto: string
  bloco: string
  livre: string
  texto: string
  chipAtivo: string
}

export const CORES_BARBEIROS: CorBarbeiro[] = [
  {
    ponto: 'bg-amber-400',
    bloco: 'border-amber-400 bg-amber-500/20 hover:bg-amber-500/30',
    livre: 'hover:border-amber-400/70 hover:bg-amber-400/10 hover:text-amber-200',
    texto: 'text-amber-300',
    chipAtivo: 'border-amber-400 bg-amber-400 text-zinc-950',
  },
  {
    ponto: 'bg-sky-400',
    bloco: 'border-sky-400 bg-sky-500/20 hover:bg-sky-500/30',
    livre: 'hover:border-sky-400/70 hover:bg-sky-400/10 hover:text-sky-200',
    texto: 'text-sky-300',
    chipAtivo: 'border-sky-400 bg-sky-400 text-zinc-950',
  },
  {
    ponto: 'bg-emerald-400',
    bloco: 'border-emerald-400 bg-emerald-500/20 hover:bg-emerald-500/30',
    livre: 'hover:border-emerald-400/70 hover:bg-emerald-400/10 hover:text-emerald-200',
    texto: 'text-emerald-300',
    chipAtivo: 'border-emerald-400 bg-emerald-400 text-zinc-950',
  },
  {
    ponto: 'bg-fuchsia-400',
    bloco: 'border-fuchsia-400 bg-fuchsia-500/20 hover:bg-fuchsia-500/30',
    livre: 'hover:border-fuchsia-400/70 hover:bg-fuchsia-400/10 hover:text-fuchsia-200',
    texto: 'text-fuchsia-300',
    chipAtivo: 'border-fuchsia-400 bg-fuchsia-400 text-zinc-950',
  },
  {
    ponto: 'bg-rose-400',
    bloco: 'border-rose-400 bg-rose-500/20 hover:bg-rose-500/30',
    livre: 'hover:border-rose-400/70 hover:bg-rose-400/10 hover:text-rose-200',
    texto: 'text-rose-300',
    chipAtivo: 'border-rose-400 bg-rose-400 text-zinc-950',
  },
]

export function corDoBarbeiro(indice: number) {
  return CORES_BARBEIROS[((indice % CORES_BARBEIROS.length) + CORES_BARBEIROS.length) % CORES_BARBEIROS.length]
}

/** Bloqueio de feriado nacional (carga automática) — o motivo começa com "Feriado". */
export function ehFeriado(motivo: string) {
  return /^feriado\b/i.test(motivo.trim())
}
