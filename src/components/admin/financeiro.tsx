'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import {
  Armchair,
  BookOpen,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  Package,
  Scissors,
  ShoppingBag,
  Scale,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { dataDaUrl } from '@/lib/agenda'
import { precarregar, useConsulta } from '@/lib/cache-consultas'
import {
  consultaAReceber,
  consultaBarbeiros,
  consultaCadeiras,
  consultaCaixa,
  consultaDespesas,
  consultaResumoCaixa,
} from '@/lib/consultas-equipe'
import {
  FORMAS_PAGAMENTO,
  formatarData,
  formatarDataAmigavel,
  formatarDiaMes,
  formatarDiaSemana,
  formatarDuracao,
  formatarHora,
  formatarMesAno,
  formatarMoeda,
  hojeSP,
  primeiroNome,
  somarDias,
} from '@/lib/format'
import { corDoBarbeiro, deslocar, gradeDoMes, inicioDaSemana, somarMeses, type CorBarbeiro } from '@/lib/planner'
import type { EntradaCaixa, FormaPagamento } from '@/types/database'
import { Esqueleto, FalhaConsulta } from '@/components/admin/estado-consulta'
import { usePerfilEquipe } from '@/components/admin/perfil-equipe'
import { BotaoDespesa, ListaDespesas } from '@/components/admin/despesas'
import { MiniCalendarioCaixa } from '@/components/agenda/mini-calendario'
import { LinkLocal, ProvedorNavegacaoLocal, useFiltrosUrl } from '@/components/agenda/navegacao-local'
import { SeletorData } from '@/components/agenda/seletor-data'

type Periodo = 'dia' | 'semana' | 'mes'
type Aba = 'caixa' | 'cadeiras' | 'receber'

const ROTULO_PERIODO: Record<Periodo, string> = { dia: 'Dia', semana: 'Semana', mes: 'Mês' }

function intervalo(periodo: Periodo, data: string) {
  if (periodo === 'dia') return { de: data, ate: data }
  if (periodo === 'semana') {
    const de = inicioDaSemana(data)
    return { de, ate: somarDias(de, 6) }
  }
  const g = gradeDoMes(data)
  return { de: g.primeiro, ate: g.ultimo }
}

function tituloPeriodo(periodo: Periodo, de: string, ate: string, hoje: string) {
  if (periodo === 'dia') return formatarDataAmigavel(de, hoje)
  if (periodo === 'semana') return `${formatarDiaMes(de)} a ${formatarDiaMes(ate)}/${ate.slice(0, 4)}`
  return formatarMesAno(de)
}

/**
 * Financeiro no navegador: aba, período e data mudam na hora (estado local + URL por pushState) e os números
 * vêm das RPCs com cache por período — já visto aparece imediatamente e é conferido em segundo plano.
 */
export function Financeiro() {
  // Faturamento só para o admin: quem barra de verdade são as RPCs (42501); aqui o barbeiro volta ao painel.
  const { admin } = usePerfilEquipe()
  const router = useRouter()
  useEffect(() => {
    if (!admin) router.replace('/admin')
  }, [admin, router])
  return admin ? <FinanceiroAdmin /> : null
}

function FinanceiroAdmin() {
  const { filtros: sp, busca, navegar } = useFiltrosUrl()
  const hoje = hojeSP()
  const pedido = sp.get('periodo')
  const periodo: Periodo = pedido === 'semana' || pedido === 'mes' ? pedido : 'dia'
  const abaUrl = sp.get('aba')
  const aba: Aba = abaUrl === 'cadeiras' || abaUrl === 'receber' ? abaUrl : 'caixa'
  const data = dataDaUrl(sp.get('data'), hoje)
  const { de, ate } = intervalo(periodo, data)

  // Mini-calendário: mês navegável à parte (?mes=AAAA-MM); padrão = mês da data exibida
  const mesUrl = sp.get('mes')
  const mesMini = mesUrl && /^\d{4}-(0[1-9]|1[0-2])$/.test(mesUrl) ? mesUrl : data.slice(0, 7)
  const resumoMes = useConsulta(consultaResumoCaixa(mesMini), busca)

  // Próximos toques prováveis: a outra aba e os outros períodos da mesma data
  useEffect(() => {
    const espera = window.setTimeout(() => {
      precarregar(consultaAReceber)
      for (const n of [-1, 1]) precarregar(consultaResumoCaixa(somarMeses(`${mesMini}-01`, n).slice(0, 7)))
      precarregar(aba === 'caixa' ? consultaCadeiras(de, ate) : consultaCaixa(de, ate))
      for (const p of ['dia', 'semana', 'mes'] as const) {
        const i = intervalo(p, data)
        precarregar(aba === 'caixa' ? consultaCaixa(i.de, i.ate) : consultaCadeiras(i.de, i.ate))
        if (aba === 'caixa') precarregar(consultaDespesas(i.de, i.ate))
      }
    }, 800)
    return () => window.clearTimeout(espera)
  }, [aba, data, de, ate, mesMini])
  const contemHoje = de <= hoje && hoje <= ate

  const url = (m: { periodo?: Periodo; data?: string; aba?: Aba; mes?: string }) =>
    `/admin/financeiro?${new URLSearchParams({
      periodo: m.periodo ?? periodo,
      data: m.data ?? data,
      aba: m.aba ?? aba,
      ...(m.mes ? { mes: m.mes } : {}),
    })}`

  const miniCalendario = (
    <MiniCalendarioCaixa
      mes={mesMini}
      dias={resumoMes.dados}
      falhou={resumoMes.erro && !resumoMes.dados}
      de={de}
      ate={ate}
      hoje={hoje}
      linkDia={(d) => url({ data: d, periodo: 'dia' })}
      linkMes={(m) => url({ mes: m })}
    />
  )

  return (
    <ProvedorNavegacaoLocal navegar={navegar}>
      <div className="space-y-5">
        {/* Abas */}
        <div
          role="tablist"
          aria-label="Seções"
          className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1"
        >
          {(
            [
              { valor: 'caixa', curto: 'Caixa', rotulo: 'Caixa', Icone: Wallet },
              { valor: 'cadeiras', curto: 'Cadeiras', rotulo: 'Desempenho por cadeira', Icone: Armchair },
              { valor: 'receber', curto: 'A receber', rotulo: 'A receber (Caderneta)', Icone: HandCoins },
            ] as const
          ).map(({ valor, curto, rotulo, Icone }) => (
            <LinkLocal
              key={valor}
              role="tab"
              aria-selected={aba === valor}
              aria-label={rotulo}
              href={url({ aba: valor })}
              ativo={aba === valor}
              classeAtivo="bg-amber-500 font-semibold text-zinc-950"
              classeInativo="text-zinc-400 hover:text-zinc-100"
              className="flex items-center justify-center gap-2 rounded-lg px-2 py-2 text-sm transition"
            >
              <Icone className="size-4 shrink-0" aria-hidden />
              <span className="md:hidden">{curto}</span>
              <span className="hidden md:inline">{rotulo}</span>
            </LinkLocal>
          ))}
        </div>

        {aba === 'receber' ? (
          <AReceber gatilho={busca} />
        ) : (
          <>
            {/* Celular: mini-calendário recolhível no topo */}
            <details className="rounded-2xl border border-zinc-800 bg-zinc-900/60 md:hidden">
              <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm text-zinc-300">
                <CalendarRange className="size-4 text-amber-400" aria-hidden />
                <span className="flex-1 first-letter:uppercase">Calendário de {formatarMesAno(`${mesMini}-01`)}</span>
              </summary>
              <div className="border-t border-zinc-800 p-4">{miniCalendario}</div>
            </details>

            <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)] md:items-start md:gap-5">
              <aside
                className="hidden rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 md:sticky md:top-20 md:block"
                aria-label="Calendário do mês"
              >
                {miniCalendario}
              </aside>

              <div className="min-w-0 space-y-5">
                {/* Período: Dia (hoje, padrão) / Semana / Mês + setas + data específica */}
                <div className="flex flex-wrap items-center gap-2">
                  <div role="group" aria-label="Período" className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1">
                    {(['dia', 'semana', 'mes'] as const).map((p) => (
                      <LinkLocal
                        key={p}
                        href={url({ periodo: p })}
                        ativo={p === periodo}
                        classeAtivo="bg-zinc-100 font-semibold text-zinc-950"
                        classeInativo="text-zinc-400 hover:text-zinc-100"
                        className="rounded-lg px-3 py-1.5 text-sm transition"
                      >
                        {p === 'dia' && data === hoje ? 'Hoje' : ROTULO_PERIODO[p]}
                      </LinkLocal>
                    ))}
                  </div>
                  <div className="order-first flex min-w-0 basis-full items-center gap-2 md:order-none md:flex-1 md:basis-0">
                    <LinkLocal
                      href={url({ data: deslocar(periodo, data, -1) })}
                      aria-label="Período anterior"
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    >
                      <ChevronLeft className="size-5" aria-hidden />
                    </LinkLocal>
                    <div className="min-w-0 flex-1 text-center">
                      <p className="truncate font-semibold first-letter:uppercase">{tituloPeriodo(periodo, de, ate, hoje)}</p>
                      {!contemHoje && (
                        <LinkLocal href={url({ data: hoje, periodo: 'dia' })} className="text-xs text-amber-400">
                          Voltar para hoje
                        </LinkLocal>
                      )}
                    </div>
                    <LinkLocal
                      href={url({ data: deslocar(periodo, data, 1) })}
                      aria-label="Próximo período"
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    >
                      <ChevronRight className="size-5" aria-hidden />
                    </LinkLocal>
                  </div>
                  <SeletorData
                    valor={data}
                    base="/admin/financeiro"
                    extras={{ periodo: 'dia', aba }}
                    rotulo="Data específica"
                  />
                </div>

                {aba === 'caixa' ? (
                  <Caixa de={de} ate={ate} varioDias={de !== ate} gatilho={busca} />
                ) : (
                  <Cadeiras de={de} ate={ate} gatilho={busca} />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </ProvedorNavegacaoLocal>
  )
}

// --- Caixa -----------------------------------------------------------------------------

/** Como cada origem aparece no extrato. */
const ORIGEM: Record<EntradaCaixa['origem'], { selo: string; classe: string; quem: string }> = {
  avulso: { selo: 'AVULSO', classe: 'bg-zinc-700 text-zinc-100', quem: 'com' },
  produto: { selo: 'PRODUTO/BEBIDA', classe: 'bg-sky-400 text-zinc-950', quem: 'vendido por' },
  pacote: { selo: 'VENDA DE PACOTE', classe: 'bg-amber-400 text-zinc-950', quem: 'vendido por' },
  caderneta: { selo: 'CADERNETA', classe: 'bg-emerald-400 text-zinc-950', quem: 'recebido por' },
}

const ROTULO_FORMA = (f: FormaPagamento | null) => (f ? FORMAS_PAGAMENTO[f] : 'Não informada')

function EsqueletoCaixa() {
  return (
    <div role="status" aria-label="Carregando caixa" className="space-y-5">
      <Esqueleto className="h-12" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {['Entradas', 'Saídas', 'Resultado'].map((r) => (
          <div key={r} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 last:col-span-2 lg:last:col-span-1">
            <p className="text-xs text-zinc-400">{r}</p>
            <div className="mt-2 h-6 w-24 animate-pulse rounded bg-zinc-800" />
            <div className="mt-2 h-3 w-16 animate-pulse rounded bg-zinc-800" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {['Avulsos', 'Produtos e bebidas', 'Pacotes pagos', 'Cadernetas recebidas'].map((r) => (
          <div key={r} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">{r}</p>
            <div className="mt-2 h-6 w-24 animate-pulse rounded bg-zinc-800" />
            <div className="mt-2 h-3 w-16 animate-pulse rounded bg-zinc-800" />
          </div>
        ))}
      </div>
      <Esqueleto className="h-40" />
      <Esqueleto className="h-56" />
    </div>
  )
}

function Caixa({ de, ate, varioDias, gatilho }: { de: string; ate: string; varioDias: boolean; gatilho: string }) {
  const consulta = useConsulta(consultaCaixa(de, ate), gatilho)
  // Despesas à parte: se falharem (ex.: banco sem o patch de 21/12), as entradas continuam aparecendo
  const despesas = useConsulta(consultaDespesas(de, ate), gatilho)
  const falha = consulta.erro && (
    <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />
  )
  if (!consulta.dados) return falha || <EsqueletoCaixa />
  const { resumo, extrato } = consulta.dados
  const saidas = despesas.dados?.reduce((n, d) => n + d.amount, 0) ?? null
  const qtdSaidas = despesas.dados?.length ?? 0

  const soma = (filtro: (r: (typeof resumo)[number]) => boolean, campo: 'total_centavos' | 'quantidade') =>
    resumo.filter(filtro).reduce((n, r) => n + Number(r[campo]), 0)
  const total = soma(() => true, 'total_centavos')
  const entradas = soma(() => true, 'quantidade')
  const avulsos = soma((r) => r.origem === 'avulso', 'total_centavos')
  const qtdAvulsos = soma((r) => r.origem === 'avulso', 'quantidade')
  const pacotes = soma((r) => r.origem === 'pacote', 'total_centavos')
  const qtdPacotes = soma((r) => r.origem === 'pacote', 'quantidade')
  const produtos = soma((r) => r.origem === 'produto', 'total_centavos')
  const qtdProdutos = soma((r) => r.origem === 'produto', 'quantidade')
  const cadernetas = soma((r) => r.origem === 'caderneta', 'total_centavos')
  const qtdCadernetas = soma((r) => r.origem === 'caderneta', 'quantidade')
  const descontos = resumo
    .filter((r) => r.origem === 'avulso')
    .reduce((n, r) => n + Math.max(Number(r.total_tabela_centavos) - Number(r.total_centavos), 0), 0)
  const ticket = entradas ? Math.round(total / entradas) : 0

  // Por forma de pagamento (todas as origens), maior primeiro
  const porForma = new Map<FormaPagamento | null, { total: number; qtd: number }>()
  for (const r of resumo) {
    const atual = porForma.get(r.forma_pagamento) ?? { total: 0, qtd: 0 }
    atual.total += Number(r.total_centavos)
    atual.qtd += r.quantidade
    porForma.set(r.forma_pagamento, atual)
  }
  const formas = [...porForma.entries()].sort((a, b) => b[1].total - a[1].total)
  const maiorForma = formas[0]?.[1].total ?? 0

  return (
    <div className="space-y-5">
      {falha}
      <BotaoDespesa />

      {/* Resultado do período: entradas − saídas */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi
          Icone={TrendingUp}
          rotulo="Entradas"
          valor={formatarMoeda(total)}
          detalhe={`${entradas} ${entradas === 1 ? 'entrada' : 'entradas'}${entradas ? ` · ticket ${formatarMoeda(ticket)}` : ''}`}
        />
        <Kpi
          Icone={TrendingDown}
          rotulo="Saídas (despesas)"
          valor={saidas === null ? '—' : `- ${formatarMoeda(saidas)}`}
          detalhe={
            saidas === null
              ? despesas.erro
                ? 'Não foi possível carregar'
                : 'Carregando...'
              : `${qtdSaidas} ${qtdSaidas === 1 ? 'despesa' : 'despesas'}`
          }
          classeValor={saidas ? 'text-rose-300' : undefined}
        />
        <Kpi
          Icone={Scale}
          rotulo="Resultado"
          valor={saidas === null ? '—' : `${total - saidas < 0 ? '- ' : ''}${formatarMoeda(Math.abs(total - saidas))}`}
          detalhe={saidas === null ? 'Entradas − saídas' : total - saidas < 0 ? 'Prejuízo no período' : 'Entradas − saídas'}
          classeValor={saidas !== null && total - saidas < 0 ? 'text-rose-300' : saidas !== null ? 'text-emerald-300' : undefined}
          className="col-span-2 lg:col-span-1"
          destaque
        />
      </dl>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          Icone={Scissors}
          rotulo="Avulsos"
          valor={formatarMoeda(avulsos)}
          detalhe={`${qtdAvulsos} ${qtdAvulsos === 1 ? 'atendimento' : 'atendimentos'}${descontos > 0 ? ` · ${formatarMoeda(descontos)} em descontos` : ''}`}
        />
        <Kpi
          Icone={ShoppingBag}
          rotulo="Produtos e bebidas"
          valor={formatarMoeda(produtos)}
          detalhe={`${qtdProdutos} ${qtdProdutos === 1 ? 'venda' : 'vendas'} no balcão`}
        />
        <Kpi
          Icone={Package}
          rotulo="Pacotes pagos"
          valor={formatarMoeda(pacotes)}
          detalhe={`${qtdPacotes} ${qtdPacotes === 1 ? 'venda' : 'vendas'}`}
        />
        <Kpi
          Icone={BookOpen}
          rotulo="Cadernetas recebidas"
          valor={formatarMoeda(cadernetas)}
          detalhe={`${qtdCadernetas} ${qtdCadernetas === 1 ? 'pagamento' : 'pagamentos'}`}
        />
      </dl>

      <section className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
        <h2 className="text-sm font-medium text-zinc-300">Por forma de pagamento</h2>
        {formas.length ? (
          <ul className="space-y-3">
            {formas.map(([forma, f]) => {
              const pct = total ? Math.round((f.total / total) * 100) : 0
              return (
                <li key={forma ?? 'nenhuma'} title={`${ROTULO_FORMA(forma)}: ${formatarMoeda(f.total)} (${pct}%)`}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-zinc-200">
                      {ROTULO_FORMA(forma)} <span className="text-xs text-zinc-500">· {f.qtd}</span>
                    </span>
                    <span className="font-semibold tabular-nums text-zinc-100">
                      {formatarMoeda(f.total)} <span className="text-xs font-normal text-zinc-500">{pct}%</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-800">
                    <div
                      className="h-2 rounded-full bg-amber-400"
                      style={{ width: `${maiorForma ? Math.max((f.total / maiorForma) * 100, 2) : 0}%` }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">Nenhuma entrada no período.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-zinc-300">Extrato de entradas</h2>
        {extrato.length ? (
          <ExtratoLista extrato={extrato} varioDias={varioDias} />
        ) : (
          <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
            Nenhuma entrada no período.
          </p>
        )}
        <p className="text-[11px] leading-relaxed text-zinc-600">
          Regime de caixa: entram os avulsos pagos na hora (pelo valor efetivamente cobrado, na data do atendimento), as
          vendas de produtos e bebidas, os pacotes pagos (pela data de pagamento) e os pagamentos de caderneta (pela data
          em que o cliente pagou). O que foi lançado na caderneta não entra no dia do consumo, e atendimento que usa
          crédito de pacote não é entrada — o dinheiro entrou na venda do pacote.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="flex items-baseline justify-between text-sm font-medium text-zinc-300">
          Saídas (despesas)
          {saidas !== null && saidas > 0 && <span className="text-rose-300 tabular-nums">- {formatarMoeda(saidas)}</span>}
        </h2>
        {despesas.erro && (
          <FalhaConsulta desatualizado={Boolean(despesas.dados)} aoTentar={despesas.tentarDeNovo} />
        )}
        {!despesas.dados ? (
          !despesas.erro && <Esqueleto className="h-20" />
        ) : despesas.dados.length ? (
          <ListaDespesas despesas={despesas.dados} varioDias={varioDias} />
        ) : (
          <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
            Nenhuma despesa no período.
          </p>
        )}
      </section>
    </div>
  )
}

function ExtratoLista({ extrato, varioDias }: { extrato: EntradaCaixa[]; varioDias: boolean }) {
  const dias = [...new Set(extrato.map((e) => e.data))]
  return (
    <div className="space-y-4">
      {dias.map((d) => {
        const doDia = extrato.filter((e) => e.data === d)
        const totalDia = doDia.reduce((n, e) => n + e.valor_centavos, 0)
        return (
          <div key={d} className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            {varioDias && (
              <p className="flex justify-between border-b border-zinc-800 px-4 py-2 text-xs text-zinc-400">
                <span className="capitalize">
                  {formatarDiaSemana(d, 'longo')}, {formatarDiaMes(d)}
                </span>
                <span className="tabular-nums">{formatarMoeda(totalDia)}</span>
              </p>
            )}
            <ul className="divide-y divide-zinc-800">
              {doDia.map((e) => {
                const desconto = e.valor_tabela_centavos !== null && e.valor_tabela_centavos > e.valor_centavos
                const origem = ORIGEM[e.origem]
                const caderneta = e.origem === 'caderneta'
                return (
                  <li key={`${e.origem}-${e.id}`} className="flex items-center gap-3 px-4 py-3">
                    <span className="w-11 shrink-0 text-sm text-zinc-400 tabular-nums">{formatarHora(e.momento)}</span>
                    <div className="min-w-0 flex-1">
                      <p className={caderneta ? '' : 'flex items-center gap-1.5'}>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide whitespace-nowrap ${origem.classe}`}
                        >
                          {origem.selo}
                        </span>
                        {/* "Pagamento de Caderneta — Nome" já traz o cliente: aparece inteiro */}
                        <span className={caderneta ? 'mt-1 block font-medium' : 'truncate font-medium'}>
                          {caderneta ? e.descricao : e.cliente}
                        </span>
                      </p>
                      <p className="truncate text-xs text-zinc-500">
                        {[
                          caderneta ? null : e.descricao,
                          e.profissional && `${origem.quem} ${primeiroNome(e.profissional)}`,
                          ROTULO_FORMA(e.forma_pagamento),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold tabular-nums">{formatarMoeda(e.valor_centavos)}</p>
                      {desconto && (
                        <p className="text-[11px] text-zinc-500 tabular-nums">
                          {caderneta ? 'fatura' : 'tabela'} <span className="line-through">{formatarMoeda(e.valor_tabela_centavos!)}</span>
                        </p>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

function Kpi({
  Icone,
  rotulo,
  valor,
  detalhe,
  destaque,
  classeValor = '',
  className = '',
}: {
  Icone: typeof Wallet
  rotulo: string
  valor: string
  detalhe: string
  destaque?: boolean
  classeValor?: string
  className?: string
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${destaque ? 'border-amber-500/40 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900/60'} ${className}`}
    >
      <dt className="flex items-center gap-1.5 text-xs text-zinc-400">
        <Icone className="size-3.5 text-amber-400" aria-hidden />
        {rotulo}
      </dt>
      <dd className={`mt-1 text-xl font-semibold tabular-nums ${classeValor}`}>{valor}</dd>
      <dd className="text-xs text-zinc-500">{detalhe}</dd>
    </div>
  )
}

// --- A receber (caderneta) ------------------------------------------------------------------

function AReceber({ gatilho }: { gatilho: string }) {
  const consulta = useConsulta(consultaAReceber, gatilho)
  const falha = consulta.erro && (
    <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />
  )
  if (!consulta.dados) {
    return (
      falha || (
        <div role="status" aria-label="Carregando cadernetas" className="space-y-4">
          <Esqueleto className="h-24" />
          <Esqueleto className="h-56" />
        </div>
      )
    )
  }
  const clientes = consulta.dados
  const total = clientes.reduce((s, c) => s + c.saldo_centavos, 0)

  return (
    <div className="space-y-4">
      {falha}
      <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
        <p className="flex items-center gap-1.5 text-xs text-zinc-400">
          <HandCoins className="size-3.5 text-amber-400" aria-hidden />
          Total a receber em aberto
        </p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatarMoeda(total)}</p>
        <p className="text-xs text-zinc-500">
          {clientes.length} {clientes.length === 1 ? 'cliente' : 'clientes'} com caderneta em aberto
        </p>
      </div>

      {clientes.length ? (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {clientes.map((c) => (
            <li key={c.client_id} className="flex items-center gap-3 pr-4 transition hover:bg-zinc-900">
              <Link href={`/admin/clientes/${c.client_id}`} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.nome}</span>
                  <span className="block text-xs text-zinc-500">
                    {c.itens} {c.itens === 1 ? 'item' : 'itens'} · desde {formatarData(c.desde)}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-red-400 tabular-nums">- {formatarMoeda(c.saldo_centavos)}</span>
                <ChevronRight className="size-4 shrink-0 text-zinc-600" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhuma caderneta em aberto.
        </p>
      )}
      <p className="text-[11px] leading-relaxed text-zinc-600">
        Toque no cliente para ver o extrato, enviar pelo WhatsApp ou receber. O valor só entra no caixa na data do
        pagamento.
      </p>
    </div>
  )
}

// --- Desempenho por cadeira ---------------------------------------------------------------

function Cadeiras({ de, ate, gatilho }: { de: string; ate: string; gatilho: string }) {
  const consulta = useConsulta(consultaCadeiras(de, ate), gatilho)
  const equipe = useConsulta(consultaBarbeiros)
  const falha = (consulta.erro || equipe.erro) && (
    <FalhaConsulta
      desatualizado={Boolean(consulta.dados && equipe.dados)}
      aoTentar={() => [consulta, equipe].filter((c) => c.erro).forEach((c) => c.tentarDeNovo())}
    />
  )
  if (!consulta.dados || !equipe.dados) {
    return (
      falha || (
        <div role="status" aria-label="Carregando desempenho" className="grid gap-4 md:grid-cols-2">
          <Esqueleto className="h-72" />
          <Esqueleto className="h-72" />
        </div>
      )
    )
  }
  const dados = consulta.dados
  const barbeiros = equipe.dados
  // Mesma cor fixa da agenda (ordem de listar_barbeiros)
  const corPorId = new Map(barbeiros.map((b, i) => [b.id, corDoBarbeiro(i)]))
  const visiveis = dados.filter((d) => d.minutos_capacidade > 0 || d.atendimentos > 0)

  if (!visiveis.length) {
    return (
      <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
        Nenhum expediente nem atendimento no período.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      {falha}
      <ul className="grid gap-4 md:grid-cols-2">
        {visiveis.map((d) => (
          <CartaoCadeira key={d.barber_id} d={d} cor={corPorId.get(d.barber_id)} />
        ))}
      </ul>
      <p className="text-[11px] leading-relaxed text-zinc-600">
        Tempo de uso: duração dos atendimentos concluídos (pacote e avulso, inclusive os lançados na caderneta) e das
        baixas rápidas de pacote. Capacidade:
        expediente cadastrado de cada dia do período, sem o almoço e descontando folgas, bloqueios e feriados.
      </p>
    </div>
  )
}

function CartaoCadeira({
  d,
  cor,
}: {
  d: {
    nome: string
    minutos_trabalhados: number
    minutos_capacidade: number
    atendimentos: number
    pacote: number
    avulso: number
    por_servico: { servico: string; quantidade: number }[]
  }
  cor?: CorBarbeiro
}) {
  const ocupacao = d.minutos_capacidade ? Math.round((d.minutos_trabalhados / d.minutos_capacidade) * 100) : 0
  const largura = Math.min(ocupacao, 100)
  return (
    <li className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <span className={`size-3 rounded-full ${cor?.ponto ?? 'bg-zinc-500'}`} aria-hidden />
        {d.nome}
      </h3>

      <div className="space-y-1.5">
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <span className="text-zinc-400">Tempo de cadeira</span>
          <span className="font-semibold tabular-nums">{ocupacao}% de ocupação</span>
        </p>
        <div
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={largura}
          aria-label={`Ocupação de ${d.nome}`}
          className="h-3 rounded-full bg-zinc-800"
          title={`${formatarDuracao(d.minutos_trabalhados)} de ${formatarDuracao(d.minutos_capacidade)}`}
        >
          <div className={`h-3 rounded-full ${cor?.ponto ?? 'bg-zinc-400'}`} style={{ width: `${largura}%` }} />
        </div>
        <p className="text-xs text-zinc-500 tabular-nums">
          {formatarDuracao(d.minutos_trabalhados)} / {formatarDuracao(d.minutos_capacidade)}
          {d.minutos_capacidade === 0 && ' (sem expediente no período)'}
        </p>
      </div>

      <dl className="grid grid-cols-3 gap-2 text-center">
        <Numero rotulo="Atendimentos" valor={d.atendimentos} />
        <Numero rotulo="Pacote" valor={d.pacote} />
        <Numero rotulo="Avulso" valor={d.avulso} />
      </dl>

      {d.atendimentos > 0 && (
        <div className="space-y-1" aria-label="Pacote x avulso">
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
            {d.pacote > 0 && (
              <div className="bg-amber-400" style={{ width: `${(d.pacote / d.atendimentos) * 100}%` }} />
            )}
            {d.avulso > 0 && <div className="bg-zinc-500" style={{ width: `${(d.avulso / d.atendimentos) * 100}%` }} />}
          </div>
          <p className="flex justify-between text-[11px] text-zinc-500">
            <span>
              <span className="mr-1 inline-block size-2 rounded-full bg-amber-400" aria-hidden />
              Pacote {Math.round((d.pacote / d.atendimentos) * 100)}%
            </span>
            <span>
              <span className="mr-1 inline-block size-2 rounded-full bg-zinc-500" aria-hidden />
              Avulso {Math.round((d.avulso / d.atendimentos) * 100)}%
            </span>
          </p>
        </div>
      )}

      {d.por_servico.length > 0 && (
        <ul className="space-y-1 border-t border-zinc-800 pt-3 text-sm">
          {d.por_servico.map((s) => (
            <li key={s.servico} className="flex justify-between gap-3">
              <span className="text-zinc-300">{s.servico}</span>
              <span className="font-semibold tabular-nums">{s.quantidade}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function Numero({ rotulo, valor }: { rotulo: string; valor: number }): ReactNode {
  return (
    <div className="rounded-xl bg-zinc-950/60 px-2 py-2">
      <dt className="text-[11px] text-zinc-500">{rotulo}</dt>
      <dd className="text-lg font-semibold tabular-nums">{valor}</dd>
    </div>
  )
}
