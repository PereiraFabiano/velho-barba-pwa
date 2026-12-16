import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { CalendarRange, ChevronLeft, ChevronRight, Plus, Settings2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { exigir, horariosLivres, listarBarbeiros, servicosAtivos } from '@/lib/dados'
import { dataDaUrl, instanteSP, podeFinalizar } from '@/lib/agenda'
import { dataSP, formatarDataAmigavel, formatarHora, formatarMesAno, hojeSP, primeiroNome, somarDias } from '@/lib/format'
import {
  corDoBarbeiro,
  deslocar,
  instanteAtualMs,
  periodoDaVisao,
  tituloDaSemana,
  tituloDoMes,
  visaoDaUrl,
  type Visao,
} from '@/lib/planner'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { SeletorData } from '@/components/agenda/seletor-data'
import { MiniCalendario } from '@/components/agenda/mini-calendario'
import { AreaTransicao, LinkTransicao, ProvedorTransicao } from '@/components/agenda/transicao'
import { CardAgendamento, type SaldoServico } from '@/components/agenda/card-agendamento'
import {
  FaixasBloqueio,
  GradeHorarios,
  VisaoMes,
  type BarbeiroPlanner,
  type ContextoPlanner,
  type LivrePlanner,
} from '@/components/agenda/planner'

export const metadata: Metadata = { title: 'Agenda' }

export default function AgendaPage({ searchParams }: PageProps<'/admin/agenda'>) {
  return (
    <div className="space-y-4">
      <VoltarEquipe />
      <div className="flex flex-wrap items-center justify-between gap-3">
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

const ROTULO_VISAO: Record<Visao, string> = { dia: 'Dia', semana: 'Semana', mes: 'Mês' }

async function Agenda({ searchParams }: Pick<PageProps<'/admin/agenda'>, 'searchParams'>) {
  const [perfil, sp] = await Promise.all([exigirPerfil(), searchParams])
  const supabase = await createClient()
  const [barbeiros, servicos] = await Promise.all([listarBarbeiros(supabase), servicosAtivos(supabase)])
  const hoje = hojeSP()
  const agoraMs = instanteAtualMs()
  const data = dataDaUrl(sp.data, hoje)
  const visaoPedida = visaoDaUrl(sp.visao)

  // Filtro: 'todos' (padrão) ou um barbeiro. 'meu' (links antigos) = o próprio usuário.
  const pedido = typeof sp.barbeiro === 'string' ? (sp.barbeiro === 'meu' ? perfil.id : sp.barbeiro) : 'todos'
  const filtro = barbeiros.some((b) => b.id === pedido) ? pedido : 'todos'
  const barberId = filtro === 'todos' ? null : filtro

  // Cor fixa por barbeiro (ordem de listar_barbeiros, por nome)
  const comCor: (BarbeiroPlanner & { atende: boolean })[] = barbeiros.map((b, i) => ({
    id: b.id,
    nome: b.nome_completo,
    atende: b.atende,
    cor: corDoBarbeiro(i),
  }))
  const nomeBarbeiro = (id: string) => comCor.find((b) => b.id === id)?.nome ?? 'Barbeiro'

  // Sem ?visao: celular vê o dia, telas médias/grandes veem a semana (troca só por CSS, sem JS).
  const visoes: { visao: Visao; classe: string }[] = visaoPedida
    ? [{ visao: visaoPedida, classe: '' }]
    : [
        { visao: 'dia', classe: 'md:hidden' },
        { visao: 'semana', classe: 'hidden md:block' },
      ]
  const periodos = visoes.map((v) => periodoDaVisao(v.visao, data))
  const de = periodos.map((p) => p.de).sort()[0]
  const ate = periodos.map((p) => p.ate).sort().at(-1)!

  // Espaços livres (dia/semana): grade do serviço mais curto — o assistente confere o serviço escolhido.
  const comGrade = visoes.filter((v) => v.visao !== 'mes').map((v) => periodoDaVisao(v.visao, data))
  const livresDe = comGrade.length ? [hoje, ...comGrade.map((p) => p.de)].sort().at(-1)! : null
  const livresAte = comGrade.length ? comGrade.map((p) => p.ate).sort().at(-1)! : null
  const servicoGrade = [...servicos].sort((a, b) => a.duracao_minutos - b.duracao_minutos)[0]

  let consulta = supabase
    .from('appointments')
    .select(
      'id, data_hora_inicio, data_hora_fim, status, tipo, client_id, barber_id, service_id, client_package_id, services(nome), cliente:profiles!appointments_client_id_fkey(nome_completo, telefone)',
    )
    .gte('data_hora_inicio', instanteSP(de))
    .lt('data_hora_inicio', instanteSP(somarDias(ate, 1)))
    .order('data_hora_inicio')
    .order('barber_id')
  if (barberId) consulta = consulta.eq('barber_id', barberId)

  // Mini-calendário: mês navegável à parte (?mes=AAAA-MM); padrão = mês da data do planner
  const mesMini = typeof sp.mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes) ? sp.mes : data.slice(0, 7)

  const [doPeriodo, bloqueios, expediente, livres, resumoMes] = await Promise.all([
    consulta.then((r) => exigir(r, 'agenda_periodo')),
    supabase
      .from('schedule_blocks')
      .select('id, barber_id, inicio, fim, motivo')
      .lt('inicio', instanteSP(somarDias(ate, 1)))
      .gt('fim', instanteSP(de))
      .order('inicio')
      .then((r) => exigir(r, 'agenda_bloqueios')),
    supabase
      .from('barber_hours')
      .select('barber_id, dia_semana, hora_abertura, hora_fechamento, almoco_inicio, almoco_fim, ativo')
      .then((r) => exigir(r, 'agenda_expediente')),
    servicoGrade && livresDe && livresAte && livresDe <= livresAte
      ? horariosLivres(supabase, { serviceId: servicoGrade.id, de: livresDe, ate: livresAte, barberId })
      : Promise.resolve([]),
    supabase
      .rpc('resumo_mes_agenda', {
        p_ano: Number(mesMini.slice(0, 4)),
        p_mes: Number(mesMini.slice(5, 7)),
        p_barber_id: barberId,
      })
      .then((r) => exigir(r, 'resumo_mes_agenda')),
  ])

  // Barbeiros exibidos: o filtrado, ou todos que atendem (e quem tiver horário no período)
  const exibidos = barberId
    ? comCor.filter((b) => b.id === barberId)
    : comCor.filter((b) => b.atende || doPeriodo.some((a) => a.barber_id === b.id))

  const base: Omit<ContextoPlanner, 'linkAgendamento'> = {
    barbeiros: exibidos.length ? exibidos : comCor,
    agendamentos: doPeriodo.map((a) => ({
      id: a.id,
      inicio: a.data_hora_inicio,
      fim: a.data_hora_fim,
      status: a.status,
      tipo: a.tipo,
      barber_id: a.barber_id,
      cliente: a.cliente?.nome_completo ?? 'Cliente',
      servico: a.services?.nome ?? 'Serviço',
    })),
    bloqueios,
    expediente,
    livres: livres as LivrePlanner[],
    hoje,
    agoraMs,
    permissao: { admin: perfil.role === 'admin', eu: perfil.id },
    linkLivre: (l) =>
      `/admin/agenda/novo?${new URLSearchParams({ data: dataSP(l.inicio), barbeiro: l.barber_id, hora: formatarHora(l.inicio) })}`,
    linkDia: (d) => url({ data: d, visao: 'dia' }),
  }

  function url(mudancas: { data?: string; visao?: Visao | null; barbeiro?: string; mes?: string }) {
    const q = new URLSearchParams({ data: mudancas.data ?? data, barbeiro: mudancas.barbeiro ?? filtro })
    const v = mudancas.visao === undefined ? visaoPedida : mudancas.visao
    if (v) q.set('visao', v)
    if (mudancas.mes) q.set('mes', mudancas.mes)
    return `/admin/agenda?${q}`
  }

  const miniCalendario = (
    <MiniCalendario
      mes={mesMini}
      dias={resumoMes}
      selecionado={data}
      hoje={hoje}
      linkDia={(d) => url({ data: d })}
      linkMes={(m) => url({ mes: m })}
    />
  )

  // --- Detalhes do dia (cards com ações), só quando a visão "dia" é renderizada -------------
  const temDia = visoes.some((v) => v.visao === 'dia')
  const doDia = temDia ? doPeriodo.filter((a) => dataSP(a.data_hora_inicio) === data) : []
  const avulsosAbertos = doDia.filter((a) => a.tipo === 'avulso' && a.status === 'agendado').map((a) => a.id)
  const [observacoes, pacotes, valores] = doDia.length
    ? await Promise.all([
        // Observação interna não é legível pela API (o cliente leria a dele): vem por RPC só da equipe.
        supabase
          .rpc('observacoes_agendamentos', { p_ids: doDia.map((a) => a.id) })
          .then((r) => exigir(r, 'observacoes_agenda')),
        supabase
          .from('client_packages')
          .select(
            'id, client_id, client_package_credits(service_id, quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
          )
          .in('client_id', [...new Set(doDia.map((a) => a.client_id))])
          .eq('status', 'ativo')
          .then((r) => exigir(r, 'saldos_agenda')),
        // Valor combinado dos avulsos em aberto: pré-preenche a cobrança ao concluir
        avulsosAbertos.length
          ? supabase
              .rpc('valores_agendamentos_abertos', { p_ids: avulsosAbertos })
              .then((r) => exigir(r, 'valores_agenda'))
          : Promise.resolve([]),
      ])
    : [[], [], []]
  const obsPorId = new Map(observacoes.map((o) => [o.id, o.observacao]))
  const valorPorId = new Map(valores.map((v) => [v.id, v.valor_centavos]))

  function saldoDoCliente(clientId: string): SaldoServico[] {
    const porServico = new Map<string, SaldoServico>()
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

  const ativosDia = doDia.filter((a) => a.status !== 'cancelado')
  const canceladosDia = doDia.filter((a) => a.status === 'cancelado')
  const abertos = ativosDia.filter((a) => a.status === 'agendado').length
  const concluidos = ativosDia.filter((a) => a.status === 'concluido').length

  const novoHref = `/admin/agenda/novo?${new URLSearchParams({ data, ...(barberId ? { barbeiro: barberId } : {}) })}`
  const filtros = [
    { valor: 'todos', rotulo: 'Todos', cor: null },
    ...comCor.map((b) => ({ valor: b.id, rotulo: primeiroNome(b.nome) + (b.id === perfil.id ? ' (eu)' : ''), cor: b.cor })),
  ]

  return (
    <ProvedorTransicao>
    <div className="space-y-4">
      {sp.aviso === 'agendado' && <Aviso tipo="sucesso">Cliente agendado.</Aviso>}

      <Link
        href={novoHref}
        className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] md:w-fit md:py-2.5"
      >
        <Plus className="size-5" aria-hidden />
        Agendar cliente manualmente
      </Link>

      {/* Filtro por barbeiro (com a cor de cada um) + legenda */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filtrar por barbeiro" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {filtros.map((f) => {
            const ativo = f.valor === filtro
            return (
              <LinkTransicao
                key={f.valor}
                href={url({ barbeiro: f.valor })}
                ativo={ativo}
                classeAtivo={(f.cor?.chipAtivo ?? 'border-zinc-200 bg-zinc-100 text-zinc-950') + ' font-semibold'}
                classeInativo="border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"
                className="group flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm transition"
              >
                {f.cor && <span className={`size-2.5 rounded-full ${f.cor.ponto} group-aria-[current]:bg-zinc-950/70`} aria-hidden />}
                {f.rotulo}
              </LinkTransicao>
            )
          })}
        </nav>
        <Legenda />
      </div>

      {/* Celular: mini-calendário recolhível no topo */}
      <details className="rounded-2xl border border-zinc-800 bg-zinc-900/60 md:hidden" open={'mes' in sp}>
        <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm text-zinc-300">
          <CalendarRange className="size-4 text-amber-400" aria-hidden />
          <span className="flex-1 first-letter:uppercase">Calendário de {formatarMesAno(`${mesMini}-01`)}</span>
        </summary>
        <div className="border-t border-zinc-800 p-4">{miniCalendario}</div>
      </details>

      <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)] md:items-start md:gap-5">
        {/* Telas médias/grandes: mini-calendário fixo na lateral esquerda */}
        <aside className="hidden rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 md:sticky md:top-20 md:block" aria-label="Calendário do mês">
          {miniCalendario}
        </aside>

        <AreaTransicao className="min-w-0">
        <div className="space-y-4">
          {visoes.map(({ visao, classe }) => {
            const { dias } = periodoDaVisao(visao, data)
            const ctx: ContextoPlanner = {
              ...base,
              linkAgendamento: (a) =>
                visao === 'dia' ? `#ag-${a.id}` : `${url({ data: dataSP(a.inicio), visao: 'dia' })}#ag-${a.id}`,
            }
            const titulo =
              visao === 'dia' ? formatarDataAmigavel(data, hoje) : visao === 'semana' ? tituloDaSemana(data) : tituloDoMes(data)
            const contemHoje = dias.includes(hoje) && (visao !== 'mes' || data.slice(0, 7) === hoje.slice(0, 7))

            return (
              <section key={visao} className={`space-y-4 ${classe}`} aria-label={`Visão: ${ROTULO_VISAO[visao]}`}>
                {/* Navegação do período + troca de visão */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <LinkTransicao
                      href={url({ data: deslocar(visao, data, -1) })}
                      aria-label="Período anterior"
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    >
                      <ChevronLeft className="size-5" aria-hidden />
                    </LinkTransicao>
                    <div className="min-w-0 flex-1 text-center md:flex-none md:px-2 md:text-left">
                      <p className="truncate font-semibold first-letter:uppercase">{titulo}</p>
                      {!contemHoje && (
                        <LinkTransicao href={url({ data: hoje })} className="text-xs text-amber-400">
                          Voltar para hoje
                        </LinkTransicao>
                      )}
                    </div>
                    <LinkTransicao
                      href={url({ data: deslocar(visao, data, 1) })}
                      aria-label="Próximo período"
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    >
                      <ChevronRight className="size-5" aria-hidden />
                    </LinkTransicao>
                    <SeletorData
                      valor={data}
                      base="/admin/agenda"
                      extras={{ barbeiro: filtro, ...(visaoPedida ? { visao: visaoPedida } : {}) }}
                    />
                  </div>
                  <div role="group" aria-label="Visualização" className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1">
                    {(['dia', 'semana', 'mes'] as const).map((v) => (
                      <LinkTransicao
                        key={v}
                        href={url({ visao: v })}
                        ativo={v === visao}
                        classeAtivo="bg-amber-500 font-semibold text-zinc-950"
                        classeInativo="text-zinc-400 hover:text-zinc-100"
                        className="rounded-lg px-3 py-1.5 text-sm transition"
                      >
                        {ROTULO_VISAO[v]}
                      </LinkTransicao>
                    ))}
                  </div>
                </div>

                {visao === 'mes' ? (
                  <VisaoMes ctx={ctx} dias={dias} mes={data.slice(0, 7)} />
                ) : visao === 'semana' ? (
                  <GradeHorarios ctx={ctx} dias={dias} semana />
                ) : (
                  <>
                    <FaixasBloqueio ctx={ctx} dia={data} />
                    <GradeHorarios ctx={ctx} dias={dias} />

                    <p className="text-sm text-zinc-500">
                      {abertos} {abertos === 1 ? 'agendado' : 'agendados'} · {concluidos}{' '}
                      {concluidos === 1 ? 'concluído' : 'concluídos'}
                      {canceladosDia.length > 0 &&
                        ` · ${canceladosDia.length} ${canceladosDia.length === 1 ? 'cancelado' : 'cancelados'}`}
                    </p>

                    {ativosDia.length ? (
                      <ul className="grid gap-3 lg:grid-cols-2">
                        {ativosDia.map((a) => (
                          <CardAgendamento
                            key={a.id}
                            a={{ ...a, observacao: obsPorId.get(a.id) ?? null, valor_centavos: valorPorId.get(a.id) ?? null }}
                            barbeiro={nomeBarbeiro(a.barber_id)}
                            cor={comCor.find((b) => b.id === a.barber_id)?.cor}
                            saldo={saldoDoCliente(a.client_id)}
                            podeFinalizar={podeFinalizar(a.data_hora_inicio, hoje)}
                            hoje={hoje}
                          />
                        ))}
                      </ul>
                    ) : (
                      <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
                        Nenhum atendimento neste dia. Toque num horário livre da grade para agendar.
                      </p>
                    )}

                    {canceladosDia.length > 0 && (
                      <details className="rounded-2xl border border-zinc-800 bg-zinc-900/40">
                        <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-400">
                          Cancelados ({canceladosDia.length})
                        </summary>
                        <ul className="divide-y divide-zinc-800 border-t border-zinc-800">
                          {canceladosDia.map((a) => (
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
                  </>
                )}
              </section>
            )
          })}
        </div>
        </AreaTransicao>
      </div>
    </div>
    </ProvedorTransicao>
  )
}

function Legenda() {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500" aria-label="Legenda">
      <li className="flex items-center gap-1">
        <span className="rounded bg-amber-400 px-1 text-[9px] font-bold text-zinc-950">PACOTE</span>
        <span className="rounded bg-zinc-600 px-1 text-[9px] font-bold text-zinc-50">AVULSO</span>
      </li>
      <li className="flex items-center gap-1">
        <span className="inline-block h-3 w-5 rounded-sm border border-dashed border-zinc-600" aria-hidden />
        Livre (clique para agendar)
      </li>
      <li className="flex items-center gap-1">
        <span
          className="inline-block h-3 w-5 rounded-sm bg-[repeating-linear-gradient(135deg,rgb(244_63_94/0.35)_0_3px,transparent_3px_6px)]"
          aria-hidden
        />
        Bloqueado
      </li>
    </ul>
  )
}
