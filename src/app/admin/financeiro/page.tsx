import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { Armchair, ChevronLeft, ChevronRight, Package, Receipt, Scissors, TrendingUp, Wallet } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { exigir, listarBarbeiros } from '@/lib/dados'
import { dataDaUrl } from '@/lib/agenda'
import {
  FORMAS_PAGAMENTO,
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
import { corDoBarbeiro, deslocar, gradeDoMes, inicioDaSemana, type CorBarbeiro } from '@/lib/planner'
import type { EntradaCaixa, FormaPagamento } from '@/types/database'
import { VoltarEquipe } from '@/components/ui/voltar'
import { Carregando } from '@/components/ui/carregando'
import { SeletorData } from '@/components/agenda/seletor-data'

export const metadata: Metadata = { title: 'Financeiro' }

type Periodo = 'dia' | 'semana' | 'mes'
type Aba = 'caixa' | 'cadeiras'

const ROTULO_PERIODO: Record<Periodo, string> = { dia: 'Dia', semana: 'Semana', mes: 'Mês' }

export default function FinanceiroPage({ searchParams }: PageProps<'/admin/financeiro'>) {
  return (
    <div className="space-y-5">
      <VoltarEquipe />
      <h1 className="text-lg font-semibold">Financeiro</h1>
      <Suspense fallback={<Carregando />}>
        <Financeiro searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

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

async function Financeiro({ searchParams }: Pick<PageProps<'/admin/financeiro'>, 'searchParams'>) {
  // Faturamento só para o admin: a página redireciona o barbeiro e as RPCs também recusam.
  const [, sp] = await Promise.all([requireRole(['admin']), searchParams])
  const hoje = hojeSP()
  const periodo: Periodo = sp.periodo === 'semana' || sp.periodo === 'mes' ? sp.periodo : 'dia'
  const aba: Aba = sp.aba === 'cadeiras' ? 'cadeiras' : 'caixa'
  const data = dataDaUrl(sp.data, hoje)
  const { de, ate } = intervalo(periodo, data)
  const contemHoje = de <= hoje && hoje <= ate

  const url = (m: { periodo?: Periodo; data?: string; aba?: Aba }) =>
    `/admin/financeiro?${new URLSearchParams({ periodo: m.periodo ?? periodo, data: m.data ?? data, aba: m.aba ?? aba })}`

  return (
    <div className="space-y-5">
      {/* Abas */}
      <div role="tablist" aria-label="Seções" className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
        {(
          [
            { valor: 'caixa', rotulo: 'Caixa', Icone: Wallet },
            { valor: 'cadeiras', rotulo: 'Desempenho por cadeira', Icone: Armchair },
          ] as const
        ).map(({ valor, rotulo, Icone }) => (
          <Link
            key={valor}
            role="tab"
            aria-selected={aba === valor}
            href={url({ aba: valor })}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm transition ${
              aba === valor ? 'bg-amber-500 font-semibold text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Icone className="size-4" aria-hidden />
            {rotulo}
          </Link>
        ))}
      </div>

      {/* Período: Dia (hoje, padrão) / Semana / Mês + setas + data específica */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Período" className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1">
          {(['dia', 'semana', 'mes'] as const).map((p) => (
            <Link
              key={p}
              href={url({ periodo: p })}
              aria-current={p === periodo ? 'page' : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm transition ${
                p === periodo ? 'bg-zinc-100 font-semibold text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {p === 'dia' && data === hoje ? 'Hoje' : ROTULO_PERIODO[p]}
            </Link>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Link
            href={url({ data: deslocar(periodo, data, -1) })}
            aria-label="Período anterior"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </Link>
          <div className="min-w-0 flex-1 text-center">
            <p className="truncate font-semibold first-letter:uppercase">{tituloPeriodo(periodo, de, ate, hoje)}</p>
            {!contemHoje && (
              <Link href={url({ data: hoje, periodo: 'dia' })} className="text-xs text-amber-400">
                Voltar para hoje
              </Link>
            )}
          </div>
          <Link
            href={url({ data: deslocar(periodo, data, 1) })}
            aria-label="Próximo período"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
          >
            <ChevronRight className="size-5" aria-hidden />
          </Link>
        </div>
        <SeletorData valor={data} base="/admin/financeiro" extras={{ periodo: 'dia', aba }} rotulo="Data específica" />
      </div>

      <Suspense key={`${aba}-${de}-${ate}`} fallback={<Carregando />}>
        {aba === 'caixa' ? <Caixa de={de} ate={ate} varioDias={de !== ate} /> : <Cadeiras de={de} ate={ate} />}
      </Suspense>
    </div>
  )
}

// --- Caixa -----------------------------------------------------------------------------

const ROTULO_FORMA = (f: FormaPagamento | null) => (f ? FORMAS_PAGAMENTO[f] : 'Não informada')

async function Caixa({ de, ate, varioDias }: { de: string; ate: string; varioDias: boolean }) {
  const supabase = await createClient()
  const [resumo, extrato] = await Promise.all([
    supabase.rpc('caixa_resumo', { p_inicio: de, p_fim: ate }).then((r) => exigir(r, 'caixa_resumo')),
    supabase.rpc('caixa_extrato', { p_inicio: de, p_fim: ate }).then((r) => exigir(r, 'caixa_extrato')),
  ])

  const soma = (filtro: (r: (typeof resumo)[number]) => boolean, campo: 'total_centavos' | 'quantidade') =>
    resumo.filter(filtro).reduce((n, r) => n + Number(r[campo]), 0)
  const total = soma(() => true, 'total_centavos')
  const entradas = soma(() => true, 'quantidade')
  const avulsos = soma((r) => r.origem === 'avulso', 'total_centavos')
  const qtdAvulsos = soma((r) => r.origem === 'avulso', 'quantidade')
  const pacotes = soma((r) => r.origem === 'pacote', 'total_centavos')
  const qtdPacotes = soma((r) => r.origem === 'pacote', 'quantidade')
  const descontos = resumo
    .filter((r) => r.origem === 'avulso')
    .reduce((n, r) => n + Math.max(Number(r.total_tabela_centavos) - Number(r.total_centavos), 0), 0)
  const ticket = entradas ? Math.round(total / entradas) : 0

  // Por forma de pagamento (pacotes + avulsos), maior primeiro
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
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi Icone={TrendingUp} rotulo="Total de entradas" valor={formatarMoeda(total)} detalhe={`${entradas} ${entradas === 1 ? 'entrada' : 'entradas'}`} destaque />
        <Kpi
          Icone={Scissors}
          rotulo="Avulsos"
          valor={formatarMoeda(avulsos)}
          detalhe={`${qtdAvulsos} ${qtdAvulsos === 1 ? 'atendimento' : 'atendimentos'}${descontos > 0 ? ` · ${formatarMoeda(descontos)} em descontos` : ''}`}
        />
        <Kpi Icone={Package} rotulo="Pacotes pagos" valor={formatarMoeda(pacotes)} detalhe={`${qtdPacotes} ${qtdPacotes === 1 ? 'venda' : 'vendas'}`} />
        <Kpi Icone={Receipt} rotulo="Ticket médio" valor={formatarMoeda(ticket)} detalhe="por entrada" />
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
          Regime de caixa: entram os avulsos concluídos (pelo valor efetivamente cobrado, na data do atendimento) e os
          pacotes pagos (pela data de pagamento, incluindo renovações e cadernetas migradas). Atendimentos que usam
          crédito de pacote não são entrada — o dinheiro entrou na venda do pacote.
        </p>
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
                return (
                  <li key={`${e.origem}-${e.id}`} className="flex items-center gap-3 px-4 py-3">
                    <span className="w-11 shrink-0 text-sm text-zinc-400 tabular-nums">{formatarHora(e.momento)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
                            e.origem === 'pacote' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-700 text-zinc-100'
                          }`}
                        >
                          {e.origem === 'pacote' ? 'VENDA DE PACOTE' : 'AVULSO'}
                        </span>
                        <span className="truncate font-medium">{e.cliente}</span>
                      </p>
                      <p className="truncate text-xs text-zinc-500">
                        {e.descricao}
                        {e.profissional && ` · ${e.origem === 'pacote' ? 'vendido por' : 'com'} ${primeiroNome(e.profissional)}`}
                        {' · '}
                        {ROTULO_FORMA(e.forma_pagamento)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold tabular-nums">{formatarMoeda(e.valor_centavos)}</p>
                      {desconto && (
                        <p className="text-[11px] text-zinc-500 tabular-nums">
                          tabela <span className="line-through">{formatarMoeda(e.valor_tabela_centavos!)}</span>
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
}: {
  Icone: typeof Wallet
  rotulo: string
  valor: string
  detalhe: string
  destaque?: boolean
}) {
  return (
    <div className={`rounded-2xl border p-4 ${destaque ? 'border-amber-500/40 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900/60'}`}>
      <dt className="flex items-center gap-1.5 text-xs text-zinc-400">
        <Icone className="size-3.5 text-amber-400" aria-hidden />
        {rotulo}
      </dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{valor}</dd>
      <dd className="text-xs text-zinc-500">{detalhe}</dd>
    </div>
  )
}

// --- Desempenho por cadeira ---------------------------------------------------------------

async function Cadeiras({ de, ate }: { de: string; ate: string }) {
  const supabase = await createClient()
  const [dados, barbeiros] = await Promise.all([
    supabase.rpc('desempenho_cadeiras', { p_inicio: de, p_fim: ate }).then((r) => exigir(r, 'desempenho_cadeiras')),
    listarBarbeiros(supabase),
  ])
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
      <ul className="grid gap-4 md:grid-cols-2">
        {visiveis.map((d) => (
          <CartaoCadeira key={d.barber_id} d={d} cor={corPorId.get(d.barber_id)} />
        ))}
      </ul>
      <p className="text-[11px] leading-relaxed text-zinc-600">
        Tempo de uso: duração dos atendimentos concluídos (pacote e avulso) e das baixas rápidas de pacote. Capacidade:
        expediente cadastrado de cada dia do período, sem o almoço e descontando folgas, bloqueios e feriados.
      </p>
    </div>
  )
}

function CartaoCadeira({
  d,
  cor,
}: {
  d: { nome: string; minutos_trabalhados: number; minutos_capacidade: number; atendimentos: number; pacote: number; avulso: number; por_servico: { servico: string; quantidade: number }[] }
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
            {d.pacote > 0 && <div className="bg-amber-400" style={{ width: `${(d.pacote / d.atendimentos) * 100}%` }} />}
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
