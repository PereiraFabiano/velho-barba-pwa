'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { excluirDespesaAction, salvarDespesaAction } from '@/lib/actions/despesas'
import { useConsulta } from '@/lib/cache-consultas'
import { useOnline } from '@/lib/conexao'
import { consultaBarbeiros } from '@/lib/consultas-equipe'
import { useEnvio } from '@/lib/envio'
import {
  centavosParaReais,
  formatarData,
  formatarDiaMes,
  formatarDiaSemana,
  formatarMoeda,
  hojeSP,
  primeiroNome,
  reaisParaCentavos,
} from '@/lib/format'
import { CATEGORIAS_DESPESA, FORMAS_DESPESA } from '@/lib/validation/despesas'
import type { CategoriaDespesa, FormaPagamentoDespesa, Tables } from '@/types/database'
import { classeInput } from '@/components/admin/controles'
import { Folha } from '@/components/ui/folha'

export type Despesa = Pick<
  Tables<'expenses'>,
  'id' | 'description' | 'category' | 'amount' | 'expense_date' | 'payment_method' | 'barber_id'
>

const CATEGORIAS = Object.entries(CATEGORIAS_DESPESA) as [CategoriaDespesa, string][]
const FORMAS = Object.entries(FORMAS_DESPESA) as [FormaPagamentoDespesa, string][]

const classeOpcao = (ativo: boolean) =>
  `rounded-xl border px-3 py-3 text-sm transition active:scale-95 ${
    ativo ? 'border-amber-500 bg-amber-500/10 font-semibold text-amber-300' : 'border-zinc-800 bg-zinc-900 text-zinc-300'
  }`

const classeConfirmar =
  'flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition active:scale-[0.99] disabled:opacity-40'

function Erro({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm text-red-400">
      {children}
    </p>
  ) : null
}

/** Botão grande "+ Lançar Despesa": abre o modal e confirma logo abaixo. */
export function BotaoDespesa() {
  const [aberto, setAberto] = useState(false)
  const [feito, setFeito] = useState<string | null>(null)
  const hoje = hojeSP()
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setFeito(null)
          setAberto(true)
        }}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-400/50 bg-rose-500/10 px-4 py-3.5 font-semibold text-rose-200 transition hover:bg-rose-500/15 active:scale-[0.99]"
      >
        <Plus className="size-5" aria-hidden />
        Lançar Despesa
      </button>
      {feito && (
        <p role="status" className="flex items-start gap-2 text-sm text-emerald-300">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          {feito}
        </p>
      )}
      {aberto && (
        <FormDespesa
          aoFechar={() => setAberto(false)}
          aoConcluir={(data) => {
            setAberto(false)
            setFeito(`Despesa lançada no caixa de ${data === hoje ? 'hoje' : formatarData(data)}.`)
          }}
        />
      )}
    </div>
  )
}

/** Lançar (sem `despesa`) ou editar uma despesa. */
function FormDespesa({
  despesa,
  aoFechar,
  aoConcluir,
}: {
  despesa?: Despesa
  aoFechar: () => void
  aoConcluir: (data: string) => void
}) {
  const hoje = hojeSP()
  const barbeiros = useConsulta(consultaBarbeiros)
  const [valor, setValor] = useState(despesa ? centavosParaReais(despesa.amount) : '')
  const [categoria, setCategoria] = useState<CategoriaDespesa | null>(despesa?.category ?? null)
  // Descrição igual ao nome da categoria (preenchida sozinha) aparece vazia na edição
  const [descricao, setDescricao] = useState(
    despesa && despesa.description !== CATEGORIAS_DESPESA[despesa.category] ? despesa.description : '',
  )
  const [data, setData] = useState(despesa?.expense_date ?? hoje)
  const [forma, setForma] = useState<FormaPagamentoDespesa | null>(despesa?.payment_method ?? null)
  const [barbeiroId, setBarbeiroId] = useState(despesa?.barber_id ?? '')
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()

  const centavos = reaisParaCentavos(valor)
  const dataValida = Boolean(data) && data <= hoje
  const pronto = Boolean(centavos) && categoria !== null && forma !== null && dataValida

  function salvar() {
    if (!pronto) return
    enviar(
      {
        ...(despesa ? { id: despesa.id } : {}),
        valor,
        categoria: categoria!,
        descricao,
        data,
        forma_pagamento: forma!,
        barber_id: barbeiroId || null,
      },
      salvarDespesaAction,
      () => aoConcluir(data),
    )
  }

  const falta = !centavos
    ? 'Informe o valor.'
    : !categoria
      ? 'Escolha a categoria.'
      : !forma
        ? 'Escolha a forma de pagamento.'
        : !dataValida
          ? 'A data não pode ser no futuro.'
          : null

  return (
    <Folha
      titulo={despesa ? 'Editar despesa' : 'Lançar despesa'}
      aoFechar={aoFechar}
      travado={pendente}
      rodape={
        <>
          <button type="button" onClick={salvar} disabled={pendente || !online || !pronto} className={classeConfirmar}>
            {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {despesa ? 'Salvar' : 'Lançar'} {centavos ? `- ${formatarMoeda(centavos)}` : 'despesa'}
          </button>
          {falta && !erro && <p className="text-center text-xs text-zinc-500">{falta}</p>}
          <Erro>{erro}</Erro>
        </>
      }
    >
      <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
        <span>Valor (R$)</span>
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          autoFocus={!despesa}
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          className={`${classeInput} text-2xl font-semibold tabular-nums`}
        />
      </label>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-zinc-300">Categoria</legend>
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          {CATEGORIAS.map(([codigo, rotulo]) => (
            <button
              key={codigo}
              type="button"
              role="radio"
              aria-checked={categoria === codigo}
              onClick={() => setCategoria(codigo)}
              className={`${classeOpcao(categoria === codigo)} ${codigo === 'outros' ? 'col-span-2' : ''}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </fieldset>

      {categoria === 'pagamento_barbeiros' && (
        <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
          <span>Barbeiro (opcional)</span>
          <select value={barbeiroId} onChange={(e) => setBarbeiroId(e.target.value)} className={classeInput}>
            <option value="">Não informar</option>
            {(barbeiros.dados ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.nome_completo}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
        <span>Descrição</span>
        <input
          autoComplete="off"
          maxLength={120}
          placeholder={categoria ? CATEGORIAS_DESPESA[categoria] : 'Ex.: Conta de luz de dezembro'}
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          className={classeInput}
        />
      </label>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-zinc-300">Forma de pagamento</legend>
        <div role="radiogroup" className="grid grid-cols-3 gap-2">
          {FORMAS.map(([codigo, rotulo]) => (
            <button
              key={codigo}
              type="button"
              role="radio"
              aria-checked={forma === codigo}
              onClick={() => setForma(codigo)}
              className={classeOpcao(forma === codigo)}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
        <span>Data</span>
        <input
          type="date"
          value={data}
          max={hoje}
          onChange={(e) => setData(e.target.value)}
          className={`${classeInput} [color-scheme:dark]`}
        />
        <span className="block text-xs font-normal text-zinc-500">
          Sai do caixa de {data === hoje ? 'hoje' : data ? formatarData(data) : '—'}.
        </span>
      </label>
    </Folha>
  )
}

/** Descritivo das saídas do período, com editar e excluir (com confirmação). */
export function ListaDespesas({ despesas, varioDias }: { despesas: Despesa[]; varioDias: boolean }) {
  const barbeiros = useConsulta(consultaBarbeiros)
  const [editando, setEditando] = useState<Despesa | null>(null)
  const [excluindo, setExcluindo] = useState<Despesa | null>(null)
  const nomeBarbeiro = (id: string | null) =>
    id ? primeiroNome(barbeiros.dados?.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro') : null
  const dias = [...new Set(despesas.map((d) => d.expense_date))]

  return (
    <div className="space-y-4">
      {dias.map((dia) => {
        const doDia = despesas.filter((d) => d.expense_date === dia)
        return (
          <div key={dia} className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            {varioDias && (
              <p className="flex justify-between border-b border-zinc-800 px-4 py-2 text-xs text-zinc-400">
                <span className="capitalize">
                  {formatarDiaSemana(dia, 'longo')}, {formatarDiaMes(dia)}
                </span>
                <span className="tabular-nums">- {formatarMoeda(doDia.reduce((n, d) => n + d.amount, 0))}</span>
              </p>
            )}
            <ul className="divide-y divide-zinc-800">
              {doDia.map((d) => (
                <li key={d.id} className="flex items-center gap-2 py-2.5 pr-2 pl-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded bg-rose-400 px-1.5 py-0.5 text-[10px] font-bold tracking-wide whitespace-nowrap text-zinc-950 uppercase">
                        {CATEGORIAS_DESPESA[d.category] ?? d.category}
                      </span>
                      <span className="truncate font-medium">{d.description}</span>
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {[nomeBarbeiro(d.barber_id), FORMAS_DESPESA[d.payment_method] ?? d.payment_method]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold text-rose-300 tabular-nums">- {formatarMoeda(d.amount)}</span>
                  <button
                    type="button"
                    onClick={() => setEditando(d)}
                    aria-label={`Editar despesa: ${d.description}`}
                    className="flex size-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcluindo(d)}
                    aria-label={`Excluir despesa: ${d.description}`}
                    className="-ml-1 flex size-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-800 hover:text-red-300"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      })}

      {editando && (
        <FormDespesa despesa={editando} aoFechar={() => setEditando(null)} aoConcluir={() => setEditando(null)} />
      )}
      {excluindo && <ExcluirDespesa despesa={excluindo} aoFechar={() => setExcluindo(null)} />}
    </div>
  )
}

function ExcluirDespesa({ despesa, aoFechar }: { despesa: Despesa; aoFechar: () => void }) {
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()
  return (
    <Folha
      titulo="Excluir despesa?"
      subtitulo={`${despesa.description} · ${formatarMoeda(despesa.amount)}`}
      aoFechar={aoFechar}
      travado={pendente}
    >
      <p className="text-sm text-zinc-300">
        A despesa de {formatarData(despesa.expense_date)} sai das saídas e o resultado do período é recalculado. Não dá
        para desfazer.
      </p>
      <button
        type="button"
        onClick={() => enviar({ id: despesa.id }, excluirDespesaAction, aoFechar)}
        disabled={pendente || !online}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-3.5 font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
      >
        {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
        Excluir despesa
      </button>
      <Erro>{erro}</Erro>
    </Folha>
  )
}
