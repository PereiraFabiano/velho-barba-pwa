'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { CalendarRange, ChevronLeft, ChevronRight, CircleCheck, Loader2, Plus } from 'lucide-react'
import { dataDaUrl, podeFinalizar } from '@/lib/agenda'
import { precarregar, useConsulta } from '@/lib/cache-consultas'
import { consultaAgenda, consultaBarbeiros, consultaResumoMes } from '@/lib/consultas-equipe'
import { dataSP, formatarDataAmigavel, formatarHora, formatarMesAno, hojeSP, primeiroNome } from '@/lib/format'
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
import { Aviso } from '@/components/ui/form'
import { Esqueleto, FalhaConsulta } from '@/components/admin/estado-consulta'
import { usePerfilEquipe } from '@/components/admin/perfil-equipe'
import { SeletorData } from '@/components/agenda/seletor-data'
import { MiniCalendario } from '@/components/agenda/mini-calendario'
import { LinkLocal, ProvedorNavegacaoLocal, useFiltrosUrl } from '@/components/agenda/navegacao-local'
import { CardAgendamento, type SaldoServico } from '@/components/agenda/card-agendamento'
import { AcoesGrade } from '@/components/agenda/acoes-grade'
import {
  FaixasBloqueio,
  GradeHorarios,
  VisaoMes,
  type BarbeiroPlanner,
  type ContextoPlanner,
  type ToqueGrade,
} from '@/components/agenda/planner'

const ROTULO_VISAO: Record<Visao, string> = { dia: 'Dia', semana: 'Semana', mes: 'Mês' }

/**
 * Agenda da equipe no navegador. Filtro, data e visão mudam na hora (estado local + URL por pushState); os dados
 * vêm do cache e são conferidos em segundo plano. A semana da data é buscada inteira, com todos os barbeiros:
 * trocar de barbeiro, de dia na semana ou entre Dia e Semana não espera a rede.
 */
export function AgendaEquipe() {
  const perfil = usePerfilEquipe()
  const { filtros: sp, busca, navegar: navegarUrl } = useFiltrosUrl()
  const hoje = hojeSP()
  const agoraMs = instanteAtualMs()
  const data = dataDaUrl(sp.get('data'), hoje)
  const visaoPedida = visaoDaUrl(sp.get('visao'))

  // Agendamento tocado na grade (#ag-<id>): rola até o card e destaca. Objeto novo a cada toque.
  const [foco, setFoco] = useState<{ id: string } | null>(null)
  const navegar = useCallback(
    (href: string) => {
      const ag = href.split('#ag-')[1]
      setFoco(ag ? { id: ag } : null)
      if (href.startsWith('#')) return
      navegarUrl(href)
      // Outra visão é outra tela (ex.: tocar num dia no fim do mês): começa do topo
      if (!ag && new URLSearchParams(href.split('?')[1]).get('visao') !== visaoPedida) window.scrollTo({ top: 0 })
    },
    [navegarUrl, visaoPedida],
  )
  // Toque na grade (horário livre, cabeçalho do dia, bloqueio): abre o modal de ações rápidas
  const [toque, setToque] = useState<{ toque: ToqueGrade; visao: Visao } | null>(null)

  useEffect(() => {
    if (foco) document.getElementById(`ag-${foco.id}`)?.scrollIntoView({ block: 'start' })
  }, [foco])

  // Mini-calendário: mês navegável à parte (?mes=AAAA-MM); padrão = mês da data do planner
  const mesUrl = sp.get('mes')
  const mesMini = mesUrl && /^\d{4}-(0[1-9]|1[0-2])$/.test(mesUrl) ? mesUrl : data.slice(0, 7)

  // Filtro: 'todos' (padrão) ou um barbeiro. 'meu' (links antigos) = o próprio usuário.
  const barbeiros = useConsulta(consultaBarbeiros)
  const pedido = sp.get('barbeiro') === 'meu' ? perfil.id : (sp.get('barbeiro') ?? 'todos')
  const filtro = !barbeiros.dados || barbeiros.dados.some((b) => b.id === pedido) ? pedido : 'todos'
  const barberId = filtro === 'todos' ? null : filtro

  const base = visaoPedida === 'mes' ? 'mes' : 'semana'
  const agenda = useConsulta(consultaAgenda(base, data), busca)
  const resumo = useConsulta(consultaResumoMes(mesMini, barberId), busca)

  // Vizinhos em segundo plano: semanas ao lado e as cores do mini-calendário dos outros filtros
  const carregou = agenda.dados !== undefined
  useEffect(() => {
    if (!carregou || !barbeiros.dados) return
    const espera = window.setTimeout(() => {
      precarregar(consultaAgenda(base, deslocar(base, data, 1)))
      precarregar(consultaAgenda(base, deslocar(base, data, -1)))
      for (const id of [null, ...barbeiros.dados!.filter((b) => b.atende).map((b) => b.id)]) {
        precarregar(consultaResumoMes(mesMini, id))
      }
    }, 500)
    return () => window.clearTimeout(espera)
  }, [carregou, barbeiros.dados, base, data, mesMini])

  // Cor fixa por barbeiro (ordem de listar_barbeiros, por nome)
  const comCor: (BarbeiroPlanner & { atende: boolean })[] = (barbeiros.dados ?? []).map((b, i) => ({
    id: b.id,
    nome: b.nome_completo,
    atende: b.atende,
    cor: corDoBarbeiro(i),
  }))
  const nomeBarbeiro = (id: string) => comCor.find((b) => b.id === id)?.nome ?? 'Barbeiro'

  // Sem ?visao: celular vê o dia, telas médias/grandes veem a semana (troca só por CSS).
  const visoes: { visao: Visao; classe: string }[] = visaoPedida
    ? [{ visao: visaoPedida, classe: '' }]
    : [
        { visao: 'dia', classe: 'md:hidden' },
        { visao: 'semana', classe: 'hidden md:block' },
      ]

  const doFiltro = (agenda.dados?.agendamentos ?? []).filter((a) => !barberId || a.barber_id === barberId)
  const doDia = doFiltro.filter((a) => dataSP(a.data_hora_inicio) === data)
  const detalhes = agenda.dados?.detalhes ?? null
  const obsPorId = new Map(detalhes?.observacoes.map((o) => [o.id, o.observacao]))
  const valorPorId = new Map(detalhes?.valores.map((v) => [v.id, v.valor_centavos]))

  function contexto(visao: Visao, dias: string[]): ContextoPlanner {
    // Barbeiros exibidos: o filtrado, ou todos que atendem (e quem tiver horário no período)
    const exibidos = barberId
      ? comCor.filter((b) => b.id === barberId)
      : comCor.filter(
          (b) => b.atende || doFiltro.some((a) => a.barber_id === b.id && dias.includes(dataSP(a.data_hora_inicio))),
        )
    return {
      barbeiros: exibidos.length ? exibidos : comCor,
      agendamentos: doFiltro.map((a) => ({
        id: a.id,
        inicio: a.data_hora_inicio,
        fim: a.data_hora_fim,
        status: a.status,
        tipo: a.tipo,
        barber_id: a.barber_id,
        cliente: a.cliente?.nome_completo ?? 'Cliente',
        servico: a.services?.nome ?? 'Serviço',
        confirmado: Boolean(a.confirmed_at),
      })),
      bloqueios: agenda.dados?.bloqueios ?? [],
      expediente: agenda.dados?.expediente ?? [],
      livres: (agenda.dados?.livres ?? []).filter((l) => !barberId || l.barber_id === barberId),
      hoje,
      agoraMs,
      permissao: { admin: perfil.admin, eu: perfil.id },
      linkLivre: (l) =>
        `/admin/agenda/novo?${new URLSearchParams({ data: dataSP(l.inicio), barbeiro: l.barber_id, hora: formatarHora(l.inicio) })}`,
      linkDia: (d) => url({ data: d, visao: 'dia' }),
      linkAgendamento: (a) =>
        visao === 'dia' ? `#ag-${a.id}` : `${url({ data: dataSP(a.inicio), visao: 'dia' })}#ag-${a.id}`,
      aoTocar: (t) => setToque({ toque: t, visao }),
    }
  }

  function url(mudancas: { data?: string; visao?: Visao; barbeiro?: string; mes?: string }) {
    const q = new URLSearchParams({ data: mudancas.data ?? data, barbeiro: mudancas.barbeiro ?? filtro })
    const v = mudancas.visao ?? visaoPedida
    if (v) q.set('visao', v)
    if (mudancas.mes) q.set('mes', mudancas.mes)
    return `/admin/agenda?${q}`
  }

  const miniCalendario = (
    <MiniCalendario
      mes={mesMini}
      dias={resumo.dados}
      selecionado={data}
      hoje={hoje}
      linkDia={(d) => url({ data: d })}
      linkMes={(m) => url({ mes: m })}
    />
  )

  function saldoDoCliente(clientId: string): SaldoServico[] | null {
    if (!detalhes) return null
    const porServico = new Map<string, SaldoServico>()
    for (const p of detalhes.pacotes.filter((p) => p.client_id === clientId)) {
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
    ...comCor.map((b) => ({
      valor: b.id,
      rotulo: primeiroNome(b.nome) + (b.id === perfil.id ? ' (eu)' : ''),
      cor: b.cor,
    })),
  ]
  const pronta = carregou && barbeiros.dados !== undefined
  const falhou = agenda.erro || barbeiros.erro || resumo.erro
  const tentarDeNovo = () => [agenda, barbeiros, resumo].filter((c) => c.erro).forEach((c) => c.tentarDeNovo())

  return (
    <ProvedorNavegacaoLocal navegar={navegar}>
      <div className="space-y-4">
        {sp.get('aviso') === 'agendado' && <Aviso tipo="sucesso">Cliente agendado.</Aviso>}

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
                <LinkLocal
                  key={f.valor}
                  href={url({ barbeiro: f.valor })}
                  ativo={ativo}
                  classeAtivo={(f.cor?.chipAtivo ?? 'border-zinc-200 bg-zinc-100 text-zinc-950') + ' font-semibold'}
                  classeInativo="border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"
                  className="group flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm transition"
                >
                  {f.cor && (
                    <span
                      className={`size-2.5 rounded-full ${f.cor.ponto} group-aria-[current]:bg-zinc-950/70`}
                      aria-hidden
                    />
                  )}
                  {f.rotulo}
                </LinkLocal>
              )
            })}
          </nav>
          <Legenda />
        </div>

        {/* Celular: mini-calendário recolhível no topo */}
        <details className="rounded-2xl border border-zinc-800 bg-zinc-900/60 md:hidden">
          <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm text-zinc-300">
            <CalendarRange className="size-4 text-amber-400" aria-hidden />
            <span className="flex-1 first-letter:uppercase">Calendário de {formatarMesAno(`${mesMini}-01`)}</span>
          </summary>
          <div className="border-t border-zinc-800 p-4">{miniCalendario}</div>
        </details>

        <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)] md:items-start md:gap-5">
          {/* Telas médias/grandes: mini-calendário fixo na lateral esquerda */}
          <aside
            className="hidden rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 md:sticky md:top-20 md:block"
            aria-label="Calendário do mês"
          >
            {miniCalendario}
          </aside>

          <div className="min-w-0 space-y-4">
            {falhou && <FalhaConsulta aoTentar={tentarDeNovo} desatualizado={pronta} />}
            {visoes.map(({ visao, classe }) => {
              const { dias } = periodoDaVisao(visao, data)
              const ctx = contexto(visao, dias)
              const titulo =
                visao === 'dia'
                  ? formatarDataAmigavel(data, hoje)
                  : visao === 'semana'
                    ? tituloDaSemana(data)
                    : tituloDoMes(data)
              const contemHoje = dias.includes(hoje) && (visao !== 'mes' || data.slice(0, 7) === hoje.slice(0, 7))

              return (
                <section key={visao} className={`space-y-4 ${classe}`} aria-label={`Visão: ${ROTULO_VISAO[visao]}`}>
                  {/* Navegação do período + troca de visão */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex min-w-0 basis-full md:basis-auto items-center gap-2">
                      <LinkLocal
                        href={url({ data: deslocar(visao, data, -1) })}
                        aria-label="Período anterior"
                        className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
                      >
                        <ChevronLeft className="size-5" aria-hidden />
                      </LinkLocal>
                      <div className="min-w-0 flex-1 text-center md:flex-none md:px-2 md:text-left">
                        <p className="relative mx-auto w-fit max-w-full truncate px-5 font-semibold first-letter:uppercase md:mx-0 md:pl-0">
                          {titulo}
                          {agenda.buscando && (
                            <Loader2
                              className="absolute top-1.5 right-0 size-3.5 animate-spin text-amber-400"
                              aria-label="Atualizando"
                            />
                          )}
                        </p>
                        {!contemHoje && (
                          <LinkLocal href={url({ data: hoje })} className="text-xs text-amber-400">
                            Voltar para hoje
                          </LinkLocal>
                        )}
                      </div>
                      <LinkLocal
                        href={url({ data: deslocar(visao, data, 1) })}
                        aria-label="Próximo período"
                        className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
                      >
                        <ChevronRight className="size-5" aria-hidden />
                      </LinkLocal>
                    </div>
                    <SeletorData
                      valor={data}
                      base="/admin/agenda"
                      extras={{ barbeiro: filtro, ...(visaoPedida ? { visao: visaoPedida } : {}) }}
                    />
                    <div
                      role="group"
                      aria-label="Visualização"
                      className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1 md:ml-auto"
                    >
                      {(['dia', 'semana', 'mes'] as const).map((v) => (
                        <LinkLocal
                          key={v}
                          href={url({ visao: v })}
                          ativo={v === visao}
                          classeAtivo="bg-amber-500 font-semibold text-zinc-950"
                          classeInativo="text-zinc-400 hover:text-zinc-100"
                          className="rounded-lg px-3 py-1.5 text-sm transition"
                        >
                          {ROTULO_VISAO[v]}
                        </LinkLocal>
                      ))}
                    </div>
                  </div>

                  {!pronta ? (
                    !falhou && <Esqueleto className="h-[60vh]" />
                  ) : visao === 'mes' ? (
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
                              a={{
                                ...a,
                                observacao: obsPorId.get(a.id) ?? null,
                                valor_centavos: valorPorId.get(a.id) ?? null,
                              }}
                              barbeiro={nomeBarbeiro(a.barber_id)}
                              cor={comCor.find((b) => b.id === a.barber_id)?.cor}
                              saldo={saldoDoCliente(a.client_id)}
                              podeFinalizar={podeFinalizar(a.data_hora_inicio, hoje)}
                              hoje={hoje}
                              destaque={foco?.id === a.id}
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
        </div>
      </div>

      {toque && pronta && (
        <AcoesGrade
          toque={toque.toque}
          ctx={contexto(toque.visao, periodoDaVisao(toque.visao, data).dias)}
          barbeiros={comCor.filter((b) => b.atende)}
          agendamentos={(agenda.dados?.agendamentos ?? [])
            .filter((a) => a.status === 'agendado')
            .map((a) => ({
              id: a.id,
              inicio: a.data_hora_inicio,
              barber_id: a.barber_id,
              cliente: a.cliente?.nome_completo ?? 'Cliente',
              servico: a.services?.nome ?? 'Serviço',
            }))}
          naVisaoDia={toque.visao === 'dia'}
          aoFechar={() => setToque(null)}
        />
      )}
    </ProvedorNavegacaoLocal>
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
        <CircleCheck className="size-3.5 text-emerald-400" aria-hidden />
        Confirmado pelo cliente
      </li>
      <li className="flex items-center gap-1">
        <span className="inline-block h-3 w-5 rounded-sm border border-dashed border-zinc-600" aria-hidden />
        Livre (toque para agendar ou bloquear)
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
