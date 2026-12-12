'use client'

import { Loader2, Minus, Plus } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'

export type ServicoOpcao = { id: string; nome: string; preco_avulso_centavos?: number }

/** Mapa service_id -> quantidade */
export type Quantidades = Record<string, number>

export function paraItens(q: Quantidades) {
  return Object.entries(q)
    .filter(([, n]) => n > 0)
    .map(([service_id, quantidade]) => ({ service_id, quantidade }))
}

export function deItens(itens: { service_id: string; quantidade: number }[]): Quantidades {
  return Object.fromEntries(itens.map((i) => [i.service_id, i.quantidade]))
}

/** "3x Barba + 1x Cabelo e Barba" */
export function resumoItens(q: Quantidades, servicos: ServicoOpcao[]) {
  return servicos
    .filter((s) => (q[s.id] ?? 0) > 0)
    .map((s) => `${q[s.id]}x ${s.nome}`)
    .join(' + ')
}

/**
 * Uma linha por serviço com botões − / + grandes (rápido no celular).
 * Quantidade 0 = serviço fora do pacote.
 */
export function QuantidadesServicos({
  servicos,
  valores,
  onChange,
  maximos,
  erro,
  rotuloVazio = 'Toque em + para incluir',
}: {
  servicos: ServicoOpcao[]
  valores: Quantidades
  onChange: (q: Quantidades) => void
  /** Limite por serviço (ex.: créditos contratados, na migração). */
  maximos?: Quantidades
  erro?: string
  rotuloVazio?: string
}) {
  const alterar = (id: string, delta: number) => {
    const max = maximos?.[id] ?? 99
    const novo = Math.min(Math.max((valores[id] ?? 0) + delta, 0), max)
    onChange({ ...valores, [id]: novo })
  }

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {servicos.map((s) => {
          const n = valores[s.id] ?? 0
          const max = maximos?.[s.id] ?? 99
          return (
            <li
              key={s.id}
              className={`flex items-center gap-3 rounded-xl border px-3 py-2 transition ${
                n > 0 ? 'border-amber-500/60 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{s.nome}</p>
                <p className="text-xs text-zinc-500">
                  {n > 0 ? (maximos ? `de ${max}` : `${n}x no pacote`) : rotuloVazio}
                </p>
              </div>
              <button
                type="button"
                onClick={() => alterar(s.id, -1)}
                disabled={n === 0}
                aria-label={`Remover 1 ${s.nome}`}
                className="flex size-11 items-center justify-center rounded-xl bg-zinc-800 text-zinc-200 transition active:scale-95 disabled:opacity-30"
              >
                <Minus className="size-5" aria-hidden />
              </button>
              <span className="w-8 text-center text-xl font-semibold tabular-nums" aria-live="polite">
                {n}
              </span>
              <button
                type="button"
                onClick={() => alterar(s.id, 1)}
                disabled={n >= max}
                aria-label={`Adicionar 1 ${s.nome}`}
                className="flex size-11 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 transition active:scale-95 disabled:opacity-30"
              >
                <Plus className="size-5" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
      {erro && <p className="text-sm text-red-400">{erro}</p>}
    </div>
  )
}

/** Escolha entre 2+ opções em cartões grandes. */
export function Segmentado<T extends string>({
  valor,
  onChange,
  opcoes,
  rotulo,
}: {
  valor: T
  onChange: (v: T) => void
  opcoes: { valor: T; titulo: string; descricao?: string; icone?: ReactNode }[]
  rotulo: string
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="grid grid-cols-2 gap-2">
      {opcoes.map((o) => {
        const ativo = o.valor === valor
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            onClick={() => onChange(o.valor)}
            className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-3 text-left transition active:scale-[0.98] ${
              ativo ? 'border-amber-500 bg-amber-500/10 text-zinc-100' : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              {o.icone}
              {o.titulo}
            </span>
            {o.descricao && <span className="text-xs text-zinc-500">{o.descricao}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function Rotulo({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-medium text-zinc-300">
      {children}
    </label>
  )
}

export function ErroCampo({ erro }: { erro?: string[] | string }) {
  const msg = Array.isArray(erro) ? erro[0] : erro
  return msg ? <p className="text-sm text-red-400">{msg}</p> : null
}

export const classeInput =
  'block w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-zinc-100 placeholder:text-zinc-600 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30'

/**
 * Envio de formulários com estado rico no client: evita o reset automático do
 * <form action> do React 19 (que apagaria listas e escolhas em caso de erro).
 */
export function enviarSemReset(acao: (fd: FormData) => void, iniciar: (cb: () => void) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    iniciar(() => acao(fd))
  }
}

export function BotaoPrincipal({
  pendente,
  children,
  textoCarregando = 'Salvando...',
}: {
  pendente: boolean
  children: ReactNode
  textoCarregando?: string
}) {
  return (
    <button
      type="submit"
      disabled={pendente}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
    >
      {pendente && <Loader2 className="size-5 animate-spin" aria-hidden />}
      {pendente ? textoCarregando : children}
    </button>
  )
}
