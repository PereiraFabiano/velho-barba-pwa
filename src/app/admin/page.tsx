import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
  Scissors,
  Search,
  UserPlus,
  Wallet,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { exigir, listarBarbeiros } from '@/lib/dados'
import { intervaloDoDia } from '@/lib/agenda'
import {
  dataSP,
  diasEntre,
  formatarData,
  formatarDiaSemana,
  formatarFormaPagamento,
  formatarHora,
  formatarMesAno,
  formatarMoeda,
  hojeSP,
  inicioDoMes,
  primeiroNome,
  somarDias,
} from '@/lib/format'
import { mensagemLembrete, mensagemRenovacao, mensagemVencimento, type Restante } from '@/lib/whatsapp'
import type { FormaPagamento } from '@/types/database'
import { Carregando } from '@/components/ui/carregando'
import { BotaoWhatsApp } from '@/components/ui/whatsapp'

export const metadata: Metadata = { title: 'Painel' }

/** Janela do alerta de vencimento (pacotes com prazo). */
const DIAS_ALERTA_VENCIMENTO = 7

export default function AdminHome() {
  return (
    <div className="space-y-7">
      <h1 className="text-lg font-semibold">Painel</h1>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          href="/admin/clientes"
          className="flex items-center gap-3 rounded-2xl bg-amber-500 px-5 py-4 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99]"
        >
          <Search className="size-5" aria-hidden />
          Atender cliente
        </Link>
        <Link
          href="/admin/clientes/novo"
          className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-5 py-4 font-semibold transition hover:border-zinc-700 active:scale-[0.99]"
        >
          <UserPlus className="size-5 text-amber-400" aria-hidden />
          Cadastrar cliente da caderneta
        </Link>
        <Link
          href="/admin/servicos"
          className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-5 py-4 font-semibold transition hover:border-zinc-700 active:scale-[0.99] sm:col-span-2"
        >
          <Scissors className="size-5 text-amber-400" aria-hidden />
          <span className="min-w-0 flex-1">
            Serviços e preços
            <span className="block text-xs font-normal text-zinc-500">Cadastrar, editar valor e duração, desativar</span>
          </span>
        </Link>
      </div>

      <Suspense fallback={<Carregando />}>
        <Dia />
      </Suspense>
      <Suspense fallback={<Carregando />}>
        <Mes />
      </Suspense>
    </div>
  )
}

// --- Hoje (e lembretes de amanhã) ------------------------------------------------

async function Dia() {
  const supabase = await createClient()
  const hoje = hojeSP()
  const amanha = somarDias(hoje, 1)
  const agora = new Date().toISOString()

  const [barbeiros, agendamentos] = await Promise.all([
    listarBarbeiros(supabase),
    supabase
      .from('appointments')
      .select(
        'id, data_hora_inicio, data_hora_fim, status, tipo, barber_id, services(nome), cliente:profiles!appointments_client_id_fkey(nome_completo, telefone)',
      )
      .gte('data_hora_inicio', intervaloDoDia(hoje).inicio)
      .lt('data_hora_inicio', intervaloDoDia(amanha).fim)
      .neq('status', 'cancelado')
      .order('data_hora_inicio')
      .then((r) => exigir(r, 'painel_dia')),
  ])

  const nomeBarbeiro = (id: string) => barbeiros.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro'
  const deHoje = agendamentos.filter((a) => dataSP(a.data_hora_inicio) === hoje)
  const deAmanha = agendamentos.filter((a) => dataSP(a.data_hora_inicio) === amanha && a.status === 'agendado')
  const proximos = deHoje.filter((a) => a.status === 'agendado' && a.data_hora_fim > agora)

  const contar = (lista: typeof deHoje) => ({
    agendados: lista.filter((a) => a.status === 'agendado').length,
    concluidos: lista.filter((a) => a.status === 'concluido').length,
    faltas: lista.filter((a) => a.status === 'nao_compareceu').length,
    total: lista.length,
  })
  const total = contar(deHoje)
  const ids = [...new Set([...barbeiros.filter((b) => b.atende).map((b) => b.id), ...deHoje.map((a) => a.barber_id)])]
  const porBarbeiro = ids.map((id) => ({ id, nome: nomeBarbeiro(id), ...contar(deHoje.filter((a) => a.barber_id === id)) }))

  const lembrete = (a: (typeof agendamentos)[number]) => (
    <BotaoWhatsApp
      compacto
      rotulo={`Lembrete por WhatsApp para ${a.cliente?.nome_completo ?? 'o cliente'}`}
      telefone={a.cliente?.telefone}
      mensagem={mensagemLembrete({
        cliente: a.cliente?.nome_completo ?? '',
        inicio: a.data_hora_inicio,
        servico: a.services?.nome ?? 'atendimento',
        barbeiro: nomeBarbeiro(a.barber_id),
        hoje,
      })}
    />
  )

  return (
    <section className="space-y-3" aria-labelledby="titulo-hoje">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="titulo-hoje" className="font-semibold">
          Hoje
        </h2>
        <span className="text-xs text-zinc-500 first-letter:uppercase">{formatarDiaSemana(hoje, 'longo')}, {formatarData(hoje)}</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Indicador
          Icone={CalendarDays}
          valor={total.agendados}
          rotulo={total.agendados === 1 ? 'Agendado (a fazer)' : 'Agendados (a fazer)'}
          href="/admin/agenda?barbeiro=todos"
        />
        <Indicador
          Icone={CheckCircle2}
          valor={total.concluidos}
          rotulo={total.concluidos === 1 ? 'Concluído' : 'Concluídos'}
          detalhe={total.faltas ? `${total.faltas} ${total.faltas === 1 ? 'falta' : 'faltas'}` : undefined}
        />
      </div>

      {porBarbeiro.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {porBarbeiro.map((b) => (
            <li key={b.id}>
              <Link
                href={`/admin/agenda?barbeiro=${b.id}`}
                className="block space-y-2 px-4 py-3 transition hover:bg-zinc-900"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{primeiroNome(b.nome)}</span>
                  <span className="text-sm text-zinc-400 tabular-nums">
                    {b.concluidos} de {b.total} concluído{b.total === 1 ? '' : 's'}
                  </span>
                </div>
                <Medidor
                  valor={b.concluidos}
                  total={b.total}
                  rotulo={`${primeiroNome(b.nome)}: ${b.concluidos} de ${b.total} atendimentos concluídos`}
                />
                <p className="text-xs text-zinc-500">
                  {b.agendados} agendado{b.agendados === 1 ? '' : 's'}
                  {b.faltas > 0 && ` · ${b.faltas} falta${b.faltas === 1 ? '' : 's'}`}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {proximos.length > 0 && (
        <Lista titulo="Próximos de hoje" Icone={Clock}>
          {proximos.map((a) => (
            <ItemAgendamento key={a.id} a={a} barbeiro={nomeBarbeiro(a.barber_id)} acao={lembrete(a)} />
          ))}
        </Lista>
      )}

      {deAmanha.length > 0 && (
        <Lista titulo="Lembretes para amanhã" Icone={BellRing} dica="Toque no WhatsApp para enviar o lembrete pronto.">
          {deAmanha.map((a) => (
            <ItemAgendamento key={a.id} a={a} barbeiro={nomeBarbeiro(a.barber_id)} acao={lembrete(a)} />
          ))}
        </Lista>
      )}
    </section>
  )
}

function ItemAgendamento({
  a,
  barbeiro,
  acao,
}: {
  a: {
    data_hora_inicio: string
    tipo: 'pacote' | 'avulso'
    services: { nome: string } | null
    cliente: { nome_completo: string } | null
  }
  barbeiro: string
  acao: ReactNode
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="w-12 shrink-0 font-semibold tabular-nums">{formatarHora(a.data_hora_inicio)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{a.cliente?.nome_completo ?? 'Cliente'}</p>
        <p className="truncate text-xs text-zinc-500">
          {a.services?.nome ?? 'Serviço'} · {primeiroNome(barbeiro)} · {a.tipo === 'pacote' ? 'Pacote' : 'Avulso'}
        </p>
      </div>
      {acao}
    </li>
  )
}

// --- Mês: pacotes e faturamento -------------------------------------------------

async function Mes() {
  const [supabase, eu] = await Promise.all([createClient(), exigirPerfil()])
  const hoje = hojeSP()
  const limiteVencimento = somarDias(hoje, DIAS_ALERTA_VENCIMENTO)

  const pacotes = exigir(
    await supabase
      .from('client_packages')
      .select(
        'id, client_id, nome_pacote_snapshot, data_vencimento, cliente:profiles!client_packages_client_id_fkey(nome_completo, telefone), client_package_credits(quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
      )
      .eq('status', 'ativo')
      .order('data_vencimento', { ascending: true, nullsFirst: false }),
    'painel_pacotes',
  )

  // Pacote vencido ainda "ativo" (job de expiração não rodou) não conta como ativo.
  const validos = pacotes
    .filter((p) => !p.data_vencimento || p.data_vencimento >= hoje)
    .map((p) => {
      // Restante = contratado − realizado (reservas contam: são atendimentos ainda por vir)
      const restantes: (Restante & { reservada: number })[] = p.client_package_credits
        .map((c) => ({
          servico: c.services?.nome ?? 'Serviço',
          quantidade: c.quantidade_total - c.quantidade_usada,
          reservada: c.quantidade_reservada,
        }))
        .filter((r) => r.quantidade > 0)
      return { ...p, restantes, totalRestante: restantes.reduce((s, r) => s + r.quantidade, 0) }
    })

  // Último serviço: o cliente inteiro (somando pacotes ativos) tem só 1 atendimento restante.
  const restantePorCliente = new Map<string, number>()
  for (const p of validos) restantePorCliente.set(p.client_id, (restantePorCliente.get(p.client_id) ?? 0) + p.totalRestante)
  const ultimoServico = validos.filter((p) => p.totalRestante === 1 && restantePorCliente.get(p.client_id) === 1)

  const vencendo = validos.filter(
    (p) => p.data_vencimento && p.data_vencimento <= limiteVencimento && p.totalRestante > 0,
  )

  return (
    <section className="space-y-3" aria-labelledby="titulo-mes">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="titulo-mes" className="font-semibold">
          Este mês
        </h2>
        <span className="text-xs text-zinc-500 first-letter:uppercase">{formatarMesAno(hoje)}</span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Indicador Icone={Package} valor={validos.length} rotulo="Pacotes ativos" href="/admin/clientes" />
        <Indicador
          Icone={RefreshCw}
          valor={ultimoServico.length}
          rotulo="No último serviço"
          destaque={ultimoServico.length > 0}
        />
        <Indicador
          Icone={CalendarClock}
          valor={vencendo.length}
          rotulo={`Vencem em ${DIAS_ALERTA_VENCIMENTO} dias`}
          destaque={vencendo.length > 0}
        />
      </div>

      {eu.role === 'admin' && (
        <Suspense fallback={<Carregando />}>
          <Faturamento inicio={inicioDoMes(hoje)} fim={hoje} />
        </Suspense>
      )}

      {ultimoServico.length > 0 && (
        <Lista
          titulo="Resta 1 serviço — ofereça a renovação"
          Icone={RefreshCw}
          dica="Pacotes sem data fixa encerram quando o saldo acaba: este é o melhor momento para renovar."
        >
          {ultimoServico.map((p) => {
            const nome = p.cliente?.nome_completo ?? 'Cliente'
            const r = p.restantes[0]
            return (
              <ItemPacote
                key={p.id}
                clientId={p.client_id}
                nome={nome}
                detalhe={`${p.nome_pacote_snapshot} · resta 1 ${r?.servico ?? 'serviço'}${r?.reservada ? ' (já agendado)' : ''}`}
                acao={
                  <BotaoWhatsApp
                    compacto
                    rotulo={`Oferecer renovação a ${nome} no WhatsApp`}
                    telefone={p.cliente?.telefone}
                    mensagem={mensagemRenovacao({ cliente: nome, pacote: p.nome_pacote_snapshot, restantes: p.restantes })}
                  />
                }
              />
            )
          })}
        </Lista>
      )}

      {vencendo.length > 0 && (
        <Lista titulo={`Vencem nos próximos ${DIAS_ALERTA_VENCIMENTO} dias`} Icone={AlertTriangle}>
          {vencendo.map((p) => {
            const nome = p.cliente?.nome_completo ?? 'Cliente'
            const dias = diasEntre(hoje, p.data_vencimento!)
            const quando = dias === 0 ? 'vence hoje' : dias === 1 ? 'vence amanhã' : `vence em ${formatarData(p.data_vencimento!)}`
            return (
              <ItemPacote
                key={p.id}
                clientId={p.client_id}
                nome={nome}
                detalhe={`${quando} · ${p.restantes.map((r) => `${r.quantidade} ${r.servico}`).join(', ')}`}
                urgente={dias <= 2}
                acao={
                  <BotaoWhatsApp
                    compacto
                    rotulo={`Avisar ${nome} do vencimento no WhatsApp`}
                    telefone={p.cliente?.telefone}
                    mensagem={mensagemVencimento({
                      cliente: nome,
                      pacote: p.nome_pacote_snapshot,
                      vencimento: p.data_vencimento!,
                      restantes: p.restantes,
                    })}
                  />
                }
              />
            )
          })}
        </Lista>
      )}
    </section>
  )
}

function ItemPacote({
  clientId,
  nome,
  detalhe,
  acao,
  urgente = false,
}: {
  clientId: string
  nome: string
  detalhe: string
  acao: ReactNode
  urgente?: boolean
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Link href={`/admin/clientes/${clientId}`} className="min-w-0 flex-1 hover:text-amber-300">
        <p className="truncate font-medium">{nome}</p>
        <p className={`truncate text-xs ${urgente ? 'text-amber-400' : 'text-zinc-500'}`}>{detalhe}</p>
      </Link>
      {acao}
    </li>
  )
}

/** Receita recebida no mês: pacotes vendidos x avulsos concluídos. Só admin (o banco também barra). */
async function Faturamento({ inicio, fim }: { inicio: string; fim: string }) {
  const supabase = await createClient()
  const [dados] = exigir(await supabase.rpc('painel_financeiro', { p_inicio: inicio, p_fim: fim }), 'painel_financeiro')
  const pacotes = dados?.receita_pacotes_centavos ?? 0
  const avulsos = dados?.receita_avulsos_centavos ?? 0
  const total = pacotes + avulsos
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0)
  const formas = Object.entries(dados?.pacotes_por_forma ?? {})
    .filter(([, f]) => f && f.quantidade > 0)
    .sort(([, a], [, b]) => (b?.total_centavos ?? 0) - (a?.total_centavos ?? 0)) as [
    FormaPagamento,
    { quantidade: number; total_centavos: number },
  ][]

  return (
    <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm text-zinc-400">
            <Wallet className="size-4 text-amber-400" aria-hidden />
            Receita recebida no mês
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatarMoeda(total)}</p>
        </div>
        <Link href="/admin/financeiro" className="rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-amber-400 hover:bg-zinc-700">
          Ver caixa
        </Link>
      </div>

      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-zinc-950/60 p-3">
          <dt className="text-xs text-zinc-500">Pacotes</dt>
          <dd className="mt-1 font-semibold tabular-nums">{formatarMoeda(pacotes)}</dd>
          <dd className="text-xs text-zinc-500">
            {dados?.pacotes_vendidos ?? 0} vendido{dados?.pacotes_vendidos === 1 ? '' : 's'} · {pct(pacotes)}%
          </dd>
        </div>
        <div className="rounded-xl bg-zinc-950/60 p-3">
          <dt className="text-xs text-zinc-500">Serviços avulsos</dt>
          <dd className="mt-1 font-semibold tabular-nums">{formatarMoeda(avulsos)}</dd>
          <dd className="text-xs text-zinc-500">
            {dados?.avulsos_concluidos ?? 0} concluído{dados?.avulsos_concluidos === 1 ? '' : 's'} · {pct(avulsos)}%
          </dd>
        </div>
      </dl>

      {formas.length > 0 && (
        <p className="text-xs text-zinc-500">
          Pacotes por forma de pagamento:{' '}
          {formas.map(([forma, f]) => `${formatarFormaPagamento(forma)} ${formatarMoeda(f.total_centavos)}`).join(' · ')}
        </p>
      )}
      <p className="text-[11px] text-zinc-600">
        Pacotes pela data de pagamento (inclui renovações e cadernetas migradas com pagamento no mês); avulsos pelos
        atendimentos concluídos, pelo valor efetivamente cobrado.
      </p>
    </div>
  )
}

// --- Peças visuais ---------------------------------------------------------------

function Indicador({
  Icone,
  valor,
  rotulo,
  detalhe,
  href,
  destaque = false,
}: {
  Icone: typeof Package
  valor: number
  rotulo: string
  detalhe?: string
  href?: string
  destaque?: boolean
}) {
  const conteudo = (
    <>
      <Icone className={`size-5 ${destaque ? 'text-amber-400' : 'text-zinc-500'}`} aria-hidden />
      <p className="mt-3 text-2xl font-semibold tabular-nums">{valor}</p>
      <p className="text-xs text-zinc-400">{rotulo}</p>
      {detalhe && <p className="text-xs text-zinc-500">{detalhe}</p>}
    </>
  )
  const classe = `block rounded-2xl border bg-zinc-900/60 p-4 ${destaque ? 'border-amber-500/40' : 'border-zinc-800'}`
  return href ? (
    <Link href={href} className={`${classe} transition hover:border-zinc-700`}>
      {conteudo}
    </Link>
  ) : (
    <div className={classe}>{conteudo}</div>
  )
}

function Medidor({ valor, total, rotulo }: { valor: number; total: number; rotulo: string }) {
  const pct = total ? Math.round((valor / total) * 100) : 0
  return (
    <div
      role="meter"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={valor}
      className="h-1.5 overflow-hidden rounded-full bg-zinc-800"
    >
      <div className="h-full rounded-full bg-amber-500" style={{ width: `${pct}%` }} />
    </div>
  )
}

function Lista({
  titulo,
  Icone,
  dica,
  children,
}: {
  titulo: string
  Icone: typeof Package
  dica?: string
  children: ReactNode
}) {
  return (
    <div className="space-y-2 pt-1">
      <h3 className="flex items-center gap-2 text-sm font-medium text-zinc-300">
        <Icone className="size-4 text-amber-400" aria-hidden />
        {titulo}
      </h3>
      {dica && <p className="text-xs text-zinc-500">{dica}</p>}
      <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/60">{children}</ul>
    </div>
  )
}
