import { saldoDoItem, type ItemCaderneta } from '@/lib/caderneta'
import {
  dataSP,
  formatarData,
  formatarDataAmigavel,
  formatarDiaMes,
  formatarHora,
  formatarMoeda,
  hojeSP,
  primeiroNome,
  telefoneValido,
} from '@/lib/format'

const BARBEARIA = 'Velho Barba'

/**
 * Link `https://wa.me/55...` com mensagem pronta. O telefone já vem normalizado do banco
 * (só dígitos, com DDI 55). Retorna null se o telefone não for um celular válido.
 */
export function linkWhatsApp(telefone: string | null | undefined, mensagem: string): string | null {
  if (!telefone || !telefoneValido(telefone)) return null
  return `https://wa.me/${telefone.replace(/\D/g, '')}?text=${encodeURIComponent(mensagem)}`
}

/** "Hoje" / "Amanhã" / "terça-feira, 15/12/2026" → frase natural. */
function quando(inicioISO: string, hoje: string) {
  const amigavel = formatarDataAmigavel(dataSP(inicioISO), hoje)
  if (amigavel === 'Hoje' || amigavel === 'Amanhã') return amigavel.toLowerCase()
  return `${/^(sábado|domingo)/.test(amigavel) ? 'no' : 'na'} ${amigavel}`
}

export function mensagemLembrete({
  cliente,
  inicio,
  servico,
  barbeiro,
  link,
  hoje = hojeSP(),
}: {
  cliente: string
  inicio: string
  servico: string
  barbeiro?: string | null
  /** link mágico /confirmar/[token]: o cliente confirma ou cancela com um toque */
  link?: string
  hoje?: string
}) {
  const com = barbeiro ? ` com ${primeiroNome(barbeiro)}` : ''
  const lembrete =
    `Olá, ${primeiroNome(cliente)}! Passando para lembrar do seu horário na ${BARBEARIA}: ` +
    `${quando(inicio, hoje)} às ${formatarHora(inicio)} — ${servico}${com}.`
  if (link) return `${lembrete}\n\nToque no link para confirmar (ou cancelar, se não puder vir):\n${link}\n\nAté lá!`
  return `${lembrete} Se precisar remarcar, é só responder esta mensagem. Até lá!`
}

export type Restante = { servico: string; quantidade: number }

function listarRestantes(restantes: Restante[]) {
  const partes = restantes.filter((r) => r.quantidade > 0).map((r) => `${r.quantidade} ${r.servico}`)
  if (partes.length <= 1) return partes[0] ?? ''
  return `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}`
}

/** Pacote no último atendimento (pacotes sem data fixa encerram quando o saldo acaba). */
export function mensagemRenovacao({ cliente, pacote, restantes }: { cliente: string; pacote: string; restantes: Restante[] }) {
  const total = restantes.reduce((s, r) => s + r.quantidade, 0)
  const saldo = total
    ? `resta só ${listarRestantes(restantes)} no seu pacote "${pacote}"`
    : `seu pacote "${pacote}" chegou ao fim`
  return (
    `Olá, ${primeiroNome(cliente)}! Aqui é da ${BARBEARIA}. Passando para avisar que ${saldo}. ` +
    `Quer garantir o próximo ciclo? Renovando, você continua com o valor de pacote. É só responder aqui!`
  )
}

export function mensagemVencimento({
  cliente,
  pacote,
  vencimento,
  restantes,
}: {
  cliente: string
  pacote: string
  vencimento: string
  restantes: Restante[]
}) {
  const saldo = listarRestantes(restantes)
  return (
    `Olá, ${primeiroNome(cliente)}! Aqui é da ${BARBEARIA}. Seu pacote "${pacote}" vence em ${formatarData(vencimento)}` +
    `${saldo ? ` e ainda tem ${saldo} para usar` : ''}. Quer agendar um horário antes disso? É só responder aqui!`
  )
}

/** Extrato da caderneta: um item em aberto por linha e o total a pagar. */
export function mensagemCaderneta({
  cliente,
  itens,
  total,
}: {
  cliente: string
  itens: ItemCaderneta[]
  total: number
}) {
  const linhas = itens.map((i) => {
    const quantidade = i.quantidade > 1 ? `${i.quantidade}x ` : ''
    const restante = i.valor_abatido_centavos > 0 ? ' (restante)' : ''
    return `• ${formatarDiaMes(dataSP(i.data_hora))} — ${quantidade}${i.descricao}: ${formatarMoeda(saldoDoItem(i))}${restante}`
  })
  return [
    `Olá, ${primeiroNome(cliente)}! Segue o extrato da sua caderneta na ${BARBEARIA}:`,
    '',
    ...linhas,
    '',
    `*Total a pagar: ${formatarMoeda(total)}*`,
    '',
    'Qualquer dúvida, é só responder esta mensagem. Obrigado!',
  ].join('\n')
}

export function mensagemContato(cliente: string) {
  return `Olá, ${primeiroNome(cliente)}! Aqui é da ${BARBEARIA}.`
}
