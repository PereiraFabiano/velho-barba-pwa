export const FUSO_HORARIO = 'America/Sao_Paulo'

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const data = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_HORARIO,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const hora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_HORARIO,
  hour: '2-digit',
  minute: '2-digit',
})

/** 15000 -> "R$ 150,00" */
export function formatarMoeda(centavos: number) {
  return moeda.format(centavos / 100)
}

/** "150,00" | "150" | "R$ 1.500,50" -> 15000 / 150050. Retorna null se inválido. */
export function reaisParaCentavos(valor: string): number | null {
  const limpo = valor.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')
  if (!limpo) return null
  const numero = Number(limpo)
  return Number.isFinite(numero) && numero >= 0 ? Math.round(numero * 100) : null
}

/**
 * Formata como DD/MM/AAAA.
 * - "AAAA-MM-DD" (coluna date) é tratada como data de calendário, sem conversão de fuso.
 * - Timestamps ISO / Date são convertidos para o fuso de São Paulo.
 */
export function formatarData(valor: string | Date) {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [a, m, d] = valor.split('-')
    return `${d}/${m}/${a}`
  }
  return data.format(typeof valor === 'string' ? new Date(valor) : valor)
}

/** HH:mm no fuso de São Paulo */
export function formatarHora(valor: string | Date) {
  return hora.format(typeof valor === 'string' ? new Date(valor) : valor)
}

/** DD/MM/AAAA às HH:mm */
export function formatarDataHora(valor: string | Date) {
  return `${formatarData(valor)} às ${formatarHora(valor)}`
}

/** Mesmo algoritmo de public.normalizar_telefone(): só dígitos, DDI 55. */
export function normalizarTelefone(telefone: string): string {
  const digitos = telefone.replace(/\D/g, '')
  return digitos.length === 10 || digitos.length === 11 ? `55${digitos}` : digitos
}

export function telefoneValido(telefone: string) {
  return /^55[1-9]{2}9?\d{8}$/.test(normalizarTelefone(telefone))
}

/** "5511987654321" -> "(11) 98765-4321" */
export function formatarTelefone(telefone: string | null | undefined) {
  if (!telefone) return ''
  const d = normalizarTelefone(telefone).replace(/^55/, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return telefone
}

/** Máscara progressiva para inputs de telefone. */
export function mascararTelefone(valor: string) {
  const d = valor.replace(/\D/g, '').slice(0, 11)
  if (d.length <= 2) return d.length ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

export function primeiroNome(nomeCompleto: string) {
  return nomeCompleto.trim().split(/\s+/)[0] ?? nomeCompleto
}

/** Data de hoje (AAAA-MM-DD) no fuso da barbearia — mesmo resultado de public.hoje_sp(). */
export function hojeSP(agora: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_HORARIO }).format(agora)
}

/** Soma dias a uma data de calendário "AAAA-MM-DD" (sem efeito de fuso). */
export function somarDias(dataISO: string, dias: number) {
  const [a, m, d] = dataISO.split('-').map(Number)
  const data = new Date(Date.UTC(a, m - 1, d + dias))
  return data.toISOString().slice(0, 10)
}

/** Diferença em dias entre duas datas de calendário "AAAA-MM-DD" (fim - inicio). */
export function diasEntre(inicioISO: string, fimISO: string) {
  const [a1, m1, d1] = inicioISO.split('-').map(Number)
  const [a2, m2, d2] = fimISO.split('-').map(Number)
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000)
}

/** 15000 -> "150,00" (para preencher inputs de valor). */
export function centavosParaReais(centavos: number) {
  return (centavos / 100).toFixed(2).replace('.', ',')
}

export const FORMAS_PAGAMENTO = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Crédito',
  cartao_debito: 'Débito',
} as const

export function formatarFormaPagamento(forma: keyof typeof FORMAS_PAGAMENTO) {
  return FORMAS_PAGAMENTO[forma] ?? forma
}

/** "1 dia" / "30 dias" */
export function formatarDias(dias: number) {
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}`
}

const diaSemanaCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'short' })
const diaSemanaLongo = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' })

function dataCalendarioUTC(dataISO: string) {
  const [a, m, d] = dataISO.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d))
}

/** "AAAA-MM-DD" -> "sáb" / "sábado" (data de calendário, sem conversão de fuso). */
export function formatarDiaSemana(dataISO: string, formato: 'curto' | 'longo' = 'curto') {
  const f = formato === 'curto' ? diaSemanaCurto : diaSemanaLongo
  return f.format(dataCalendarioUTC(dataISO)).replace('.', '')
}

/** "AAAA-MM-DD" -> "12/12" */
export function formatarDiaMes(dataISO: string) {
  const [, m, d] = dataISO.split('-')
  return `${d}/${m}`
}

/** "AAAA-MM-DD" -> "Hoje" | "Amanhã" | "terça-feira, 15/12/2026" */
export function formatarDataAmigavel(dataISO: string, hoje: string = hojeSP()) {
  const diff = diasEntre(hoje, dataISO)
  if (diff === 0) return 'Hoje'
  if (diff === 1) return 'Amanhã'
  return `${formatarDiaSemana(dataISO, 'longo')}, ${formatarData(dataISO)}`
}

/** Data de calendário (AAAA-MM-DD) de um timestamp no fuso da barbearia. */
export function dataSP(valor: string | Date) {
  return hojeSP(typeof valor === 'string' ? new Date(valor) : valor)
}

/** "09:00:00" -> "09:00" */
export function formatarHorario(hhmmss: string | null | undefined) {
  return hhmmss ? hhmmss.slice(0, 5) : ''
}

const mesAno = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' })

/** "AAAA-MM-DD" -> "dezembro de 2026" */
export function formatarMesAno(dataISO: string) {
  return mesAno.format(dataCalendarioUTC(dataISO))
}

/** Primeiro dia do mês de uma data de calendário "AAAA-MM-DD". */
export function inicioDoMes(dataISO: string) {
  return `${dataISO.slice(0, 7)}-01`
}

/** 390 -> "6h 30min" · 45 -> "45min" · 540 -> "9h 00min" */
export function formatarDuracao(minutos: number) {
  const m = Math.max(Math.round(minutos), 0)
  const h = Math.floor(m / 60)
  return h ? `${h}h ${String(m % 60).padStart(2, '0')}min` : `${m}min`
}
