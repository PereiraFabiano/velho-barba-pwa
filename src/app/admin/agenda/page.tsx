import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ChevronLeft, ChevronRight, Phone, Plus, Settings2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { exigir, listarBarbeiros } from '@/lib/dados'
import { dataDaUrl, intervaloDoDia, podeFinalizar } from '@/lib/agenda'
import { formatarDataAmigavel, formatarHora, formatarTelefone, hojeSP, primeiroNome, somarDias } from '@/lib/format'
import type { StatusAgendamento } from '@/types/database'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { AcoesAgendamento } from '@/components/agenda/acoes-agendamento'
import { BotaoWhatsApp } from '@/components/ui/whatsapp'
import { mensagemLembrete } from '@/lib/whatsapp'
import { SeletorData } from '@/components/agenda/seletor-data'

export const metadata: Metadata = { title: 'Agenda' }

const STATUS: Record<StatusAgendamento, { rotulo: string; classe: string }> = {
  agendado: { rotulo: 'Agendado', classe: 'bg-sky-500/10 text-sky-300' },
  concluido: { rotulo: 'Concluído', classe: 'bg-emerald-500/10 text-emerald-400' },
  cancelado: { rotulo: 'Cancelado', classe: 'bg-zinc-800 text-zinc-400' },
  nao_compareceu: { rotulo: 'Não compareceu', classe: 'bg-red-500/10 text-red-400' },
}

export default function AgendaPage({ searchParams }: PageProps<'/admin/agenda'>) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Agenda</h1>
        <Link
          href="/admin/agenda/expediente"
          className="flex items-center gap-1.5 rounded-xl border border-zinc-800 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-700"
        >
          <Settings2 className="size-4" aria-hidden />
          Expediente e folgas
        </Link>
      </div>
      <Suspense fallback={<Carregando />}>
        <Agenda searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function Agenda({ searchParams }: Pick<PageProps<'/admin/agenda'>, 'searchParams'>) {
  const [perfil, sp] = await Promise.all([exigirPerfil(), searchParams])
  const supabase = await createClient()
  const barbeiros = await listarBarbeiros(supabase)
  const hoje = hojeSP()
  const data = dataDaUrl(sp.data, hoje)

  const pedido = typeof sp.barbeiro === 'string' ? sp.barbeiro : 'meu'
  const filtro = pedido === 'todos' || barbeiros.some((b) => b.id === pedido) ? pedido : 'meu'
  const barberId = filtro === 'meu' ? perfil.id : filtro === 'todos' ? null : filtro
  const nomeBarbeiro = (id: string) => barbeiros.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro'

  const { inicio, fim } = intervaloDoDia(data)
  let consulta = supabase
    .from('appointments')
    .select(
      'id, data_hora_inicio, data_hora_fim, status, tipo, client_id, barber_id, service_id, client_package_id, services(nome), cliente:profiles!appointments_client_id_fkey(nome_completo, telefone)',
    )
    .gte('data_hora_inicio', inicio)
    .lt('data_hora_inicio', fim)
    .order('data_hora_inicio')
    .order('barber_id')
  if (barberId) consulta = consulta.eq('barber_id', barberId)
  const doDia = exigir(await consulta, 'agenda_dia')

  // Observação interna não é legível pela API (o cliente leria a dele): vem por RPC só da equipe.
  const observacoes = doDia.length
    ? exigir(await supabase.rpc('observacoes_agendamentos', { p_ids: doDia.map((a) => a.id) }), 'observacoes_agenda')
    : []
  const obsPorId = new Map(observacoes.map((o) => [o.id, o.observacao]))
  const agendamentos = doDia.map((a) => ({ ...a, observacao: obsPorId.get(a.id) ?? null }))

  // Saldo atual (pacotes ativos) dos clientes do dia
  const clientes = [...new Set(agendamentos.map((a) => a.client_id))]
  const pacotes = clientes.length
    ? exigir(
        await supabase
          .from('client_packages')
          .select(
            'id, client_id, client_package_credits(service_id, quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
          )
          .in('client_id', clientes)
          .eq('status', 'ativo'),
        'saldos_agenda',
      )
    : []

  function saldoDoCliente(clientId: string) {
    const porServico = new Map<string, { nome: string; livres: number; reservados: number }>()
    for (const p of pacotes.filter((p) => p.client_id === clientId)) {
      for (const c of p.client_package_credits) {
        const atual = porServico.get(c.service_id) ?? { nome: c.services?.nome ?? 'Serviço', livres: 0, reservados: 0 }
        atual.livres += Math.max(c.quantidade_total - c.quantidade_usada - c.quantidade_reservada, 0)
        atual.reservados += c.quantidade_reservada
        porServico.set(c.service_id, atual)
      }
    }
    return [...porServico.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  }

  const ativos = agendamentos.filter((a) => a.status !== 'cancelado')
  const cancelados = agendamentos.filter((a) => a.status === 'cancelado')
  const abertos = ativos.filter((a) => a.status === 'agendado').length
  const concluidos = ativos.filter((a) => a.status === 'concluido').length

  const linkFiltro = (b: string) => `/admin/agenda?${new URLSearchParams({ data, barbeiro: b })}`
  const linkData = (d: string) => `/admin/agenda?${new URLSearchParams({ data: d, barbeiro: filtro })}`
  const novoHref = `/admin/agenda/novo?${new URLSearchParams({
    data,
    ...(barberId ? { barbeiro: barberId } : {}),
  })}`
  const aviso = sp.aviso === 'agendado'
  const filtros = [
    { valor: 'meu', rotulo: 'Minha agenda' },
    ...barbeiros.map((b) => ({ valor: b.id, rotulo: primeiroNome(b.nome_completo) })),
    { valor: 'todos', rotulo: 'Todos' },
  ]

  return (
    <div className="space-y-4">
      {aviso && <Aviso tipo="sucesso">Cliente agendado.</Aviso>}

      <Link
        href={novoHref}
        className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99]"
      >
        <Plus className="size-5" aria-hidden />
        Agendar cliente manualmente
      </Link>

      {/* Data */}
      <div className="flex items-center gap-2">
        <Link
          href={linkData(somarDias(data, -1))}
          aria-label="Dia anterior"
          className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate font-semibold first-letter:uppercase">{formatarDataAmigavel(data, hoje)}</p>
          {data !== hoje && (
            <Link href={linkData(hoje)} className="text-xs text-amber-400">
              Voltar para hoje
            </Link>
          )}
        </div>
        <Link
          href={linkData(somarDias(data, 1))}
          aria-label="Próximo dia"
          className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
        >
          <ChevronRight className="size-5" aria-hidden />
        </Link>
        <SeletorData valor={data} base="/admin/agenda" extras={{ barbeiro: filtro }} />
      </div>

      {/* Filtro por barbeiro */}
      <nav aria-label="Filtrar por barbeiro" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {filtros.map((f) => {
          const ativo = f.valor === filtro
          return (
            <Link
              key={f.valor}
              href={linkFiltro(f.valor)}
              aria-current={ativo ? 'page' : undefined}
              className={`shrink-0 rounded-full border px-4 py-2 text-sm transition ${
                ativo
                  ? 'border-amber-500 bg-amber-500 font-semibold text-zinc-950'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              {f.rotulo}
            </Link>
          )
        })}
      </nav>

      <p className="text-sm text-zinc-500">
        {abertos} {abertos === 1 ? 'agendado' : 'agendados'} · {concluidos} {concluidos === 1 ? 'concluído' : 'concluídos'}
        {cancelados.length > 0 && ` · ${cancelados.length} ${cancelados.length === 1 ? 'cancelado' : 'cancelados'}`}
      </p>

      {ativos.length ? (
        <ul className="space-y-3">
          {ativos.map((a) => (
            <CardAgendamento
              key={a.id}
              a={a}
              barbeiro={nomeBarbeiro(a.barber_id)}
              mostrarBarbeiro={filtro === 'todos'}
              saldo={saldoDoCliente(a.client_id)}
              podeFinalizar={podeFinalizar(a.data_hora_inicio, hoje)}
              hoje={hoje}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhum atendimento neste dia.
        </p>
      )}

      {cancelados.length > 0 && (
        <details className="rounded-2xl border border-zinc-800 bg-zinc-900/40">
          <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-400">
            Cancelados ({cancelados.length})
          </summary>
          <ul className="divide-y divide-zinc-800 border-t border-zinc-800">
            {cancelados.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm text-zinc-500">
                <span className="tabular-nums">{formatarHora(a.data_hora_inicio)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {a.cliente?.nome_completo ?? 'Cliente'} · {a.services?.nome ?? 'Serviço'}
                </span>
                <span className="shrink-0 text-xs">{primeiroNome(nomeBarbeiro(a.barber_id))}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

type Agendamento = {
  id: string
  data_hora_inicio: string
  data_hora_fim: string
  status: StatusAgendamento
  tipo: 'pacote' | 'avulso'
  observacao: string | null
  client_id: string
  service_id: string
  services: { nome: string } | null
  cliente: { nome_completo: string; telefone: string | null } | null
}

function CardAgendamento({
  a,
  barbeiro,
  mostrarBarbeiro,
  saldo,
  podeFinalizar,
  hoje,
}: {
  a: Agendamento
  barbeiro: string
  mostrarBarbeiro: boolean
  saldo: { nome: string; livres: number; reservados: number }[]
  podeFinalizar: boolean
  hoje: string
}) {
  const status = STATUS[a.status]
  const aberto = a.status === 'agendado'
  return (
    <li
      className={`space-y-3 rounded-2xl border p-4 ${
        aberto ? 'border-zinc-800 bg-zinc-900/60' : 'border-zinc-800/60 bg-zinc-900/30'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="w-14 shrink-0 text-center">
          <p className="text-lg font-semibold tabular-nums">{formatarHora(a.data_hora_inicio)}</p>
          <p className="text-xs text-zinc-500 tabular-nums">{formatarHora(a.data_hora_fim)}</p>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide ${
                a.tipo === 'pacote' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-700 text-zinc-100'
              }`}
            >
              {a.tipo === 'pacote' ? 'PACOTE' : 'AVULSO'}
            </span>
            {!aberto && <span className={`rounded-full px-2 py-0.5 text-xs ${status.classe}`}>{status.rotulo}</span>}
          </div>
          <Link href={`/admin/clientes/${a.client_id}`} className="block truncate font-semibold hover:text-amber-300">
            {a.cliente?.nome_completo ?? 'Cliente'}
          </Link>
          <p className="text-sm text-zinc-400">
            {a.services?.nome ?? 'Serviço'}
            {mostrarBarbeiro && <> · com {primeiroNome(barbeiro)}</>}
          </p>
          {a.cliente?.telefone && (
            <a
              href={`tel:+${a.cliente.telefone}`}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300"
            >
              <Phone className="size-3" aria-hidden />
              {formatarTelefone(a.cliente.telefone)}
            </a>
          )}
          <p className="text-xs text-zinc-500">
            {saldo.length ? (
              <>
                Saldo:{' '}
                {saldo.map((s, i) => (
                  <span key={s.nome}>
                    {i > 0 && ' · '}
                    <span className={s.livres > 0 ? 'text-amber-400' : 'text-zinc-400'}>{s.livres}</span> {s.nome}
                    {s.reservados > 0 && <span className="text-sky-400/80"> (+{s.reservados} res.)</span>}
                  </span>
                ))}
              </>
            ) : (
              'Sem pacote ativo'
            )}
          </p>
          {a.observacao && <p className="text-xs text-zinc-400 italic">“{a.observacao}”</p>}
        </div>
        {aberto && (
          <BotaoWhatsApp
            compacto
            rotulo={`Lembrete por WhatsApp para ${a.cliente?.nome_completo ?? 'o cliente'}`}
            telefone={a.cliente?.telefone}
            mensagem={mensagemLembrete({
              cliente: a.cliente?.nome_completo ?? '',
              inicio: a.data_hora_inicio,
              servico: a.services?.nome ?? 'atendimento',
              barbeiro,
              hoje,
            })}
          />
        )}
      </div>
      {aberto && <AcoesAgendamento id={a.id} podeFinalizar={podeFinalizar} />}
    </li>
  )
}
