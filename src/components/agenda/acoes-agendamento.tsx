'use client'

import { useRef, useState, useTransition } from 'react'
import { Beer, CheckCircle2, Loader2, UserX, X } from 'lucide-react'
import { cancelarAgendamentoAction, concluirAvulsoAction, finalizarAgendamentoAction } from '@/lib/actions/agenda'
import { recarregarAtivas } from '@/lib/cache-consultas'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'
import { centavosParaReais, formatarMoeda, reaisParaCentavos } from '@/lib/format'
import type { TipoAgendamento } from '@/types/database'
import { EscolhaForma, type FormaOuCaderneta } from '@/components/admin/forma-pagamento'
import { BotaoProdutos, type ClienteVenda } from '@/components/admin/lancar-produtos'

type Acao = 'concluido' | 'nao_compareceu' | 'cancelado'

const CONFIRMACAO: Record<Exclude<Acao, 'concluido'>, string> = {
  nao_compareceu: 'Marcar falta? O crédito reservado volta para o cliente.',
  cancelado: 'Cancelar este agendamento? O horário fica livre e o crédito volta.',
}

/**
 * Ações rápidas da equipe no card da agenda.
 * Concluir pacote: 1 toque (consome o crédito reservado; dá para estornar no perfil do cliente).
 * Concluir avulso: confirma o valor cobrado (desconto na hora) e a forma de pagamento — ou lança na caderneta.
 * "+ Produto / Bebida": o que o cliente consumiu durante o atendimento (pago na hora ou na caderneta).
 * Falta/Cancelar: pedem confirmação. Trava síncrona contra toque duplo.
 */
export function AcoesAgendamento({
  id,
  podeFinalizar,
  tipo,
  valorCentavos,
  cliente,
}: {
  id: string
  podeFinalizar: boolean
  tipo: TipoAgendamento
  /** Valor combinado do avulso (pré-preenche a cobrança). */
  valorCentavos: number | null
  cliente: ClienteVenda
}) {
  const [pendente, startTransition] = useTransition()
  const [emAndamento, setEmAndamento] = useState<Acao | null>(null)
  const [confirmando, setConfirmando] = useState<Exclude<Acao, 'concluido'> | null>(null)
  const [cobrando, setCobrando] = useState(false)
  const [valor, setValor] = useState(centavosParaReais(valorCentavos ?? 0))
  const [forma, setForma] = useState<FormaOuCaderneta | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)
  const online = useOnline()
  const avulso = tipo === 'avulso'
  const valorDigitado = reaisParaCentavos(valor)

  const botaoProdutos = podeFinalizar && (
    <BotaoProdutos
      cliente={cliente}
      appointmentId={id}
      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-600 active:scale-[0.99]"
    >
      <Beer className="size-4 text-amber-400" aria-hidden />+ Produto / Bebida
    </BotaoProdutos>
  )

  function concluirAvulso() {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    if (valorDigitado === null) return setErro('Informe o valor cobrado.')
    if (!forma) return setErro('Escolha a forma de pagamento.')
    travado.current = true
    setErro(null)
    setEmAndamento('concluido')
    startTransition(async () => {
      try {
        const r = await concluirAvulsoAction({ id, valor, forma_pagamento: forma })
        if (r.ok) {
          navigator.vibrate?.(40)
          await recarregarAtivas()
          setCobrando(false)
        } else setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
        setEmAndamento(null)
      }
    })
  }

  function executar(acao: Acao) {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    setEmAndamento(acao)
    startTransition(async () => {
      try {
        const r =
          acao === 'cancelado'
            ? await cancelarAgendamentoAction({ id })
            : await finalizarAgendamentoAction({ id, status: acao })
        if (r.ok) {
          navigator.vibrate?.(40)
          await recarregarAtivas()
        } else setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente de novo.')
      } finally {
        travado.current = false
        setEmAndamento(null)
        setConfirmando(null)
      }
    })
  }

  if (confirmando) {
    return (
      <div className="space-y-2 rounded-xl border border-zinc-700 bg-zinc-950/60 p-3">
        <p className="text-sm text-zinc-300">{CONFIRMACAO[confirmando]}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => executar(confirmando)}
            disabled={pendente || !online}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2.5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60"
          >
            {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Confirmar
          </button>
          <button
            type="button"
            onClick={() => setConfirmando(null)}
            disabled={pendente}
            className="flex-1 rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition active:scale-95"
          >
            Voltar
          </button>
        </div>
      </div>
    )
  }

  if (cobrando) {
    const desconto = valorCentavos !== null && valorDigitado !== null ? valorCentavos - valorDigitado : 0
    return (
      <div className="space-y-3 rounded-xl border border-amber-500/40 bg-zinc-950/60 p-3">
        <div className="space-y-1.5">
          <label htmlFor={`valor-${id}`} className="block text-sm font-medium text-zinc-300">
            Valor cobrado (R$)
          </label>
          <input
            id={`valor-${id}`}
            inputMode="decimal"
            autoComplete="off"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            className="block w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-lg font-semibold text-zinc-100 tabular-nums outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30"
          />
          <p className="text-xs text-zinc-500">
            {valorCentavos !== null && `Combinado: ${formatarMoeda(valorCentavos)}`}
            {desconto > 0 && <span className="text-amber-300"> · desconto de {formatarMoeda(desconto)}</span>}
          </p>
        </div>
        {botaoProdutos}
        <EscolhaForma valor={forma} aoMudar={setForma} aoEscolherCaderneta={() => setForma('caderneta')} />
        {forma === 'caderneta' && (
          <p className="text-xs text-zinc-500">Vai para o saldo do cliente e só entra no caixa quando ele pagar.</p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={concluirAvulso}
            disabled={pendente || !online || !forma || valorDigitado === null}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-3 font-semibold text-zinc-950 transition active:scale-95 disabled:opacity-60"
          >
            {pendente ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />}
            {forma === 'caderneta' ? 'Lançar' : 'Confirmar'} {valorDigitado !== null ? formatarMoeda(valorDigitado) : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setCobrando(false)
              setErro(null)
            }}
            disabled={pendente}
            className="rounded-lg border border-zinc-700 px-4 py-3 text-sm text-zinc-300 transition active:scale-95"
          >
            Voltar
          </button>
        </div>
        {erro && (
          <p role="alert" className="text-sm text-red-400">
            {erro}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {podeFinalizar && (
        <button
          type="button"
          onClick={() => (avulso ? setCobrando(true) : executar('concluido'))}
          disabled={pendente || !online}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60"
        >
          {emAndamento === 'concluido' ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 className="size-5" aria-hidden />
          )}
          {emAndamento === 'concluido' ? 'Concluindo...' : 'Concluir atendimento'}
        </button>
      )}
      {botaoProdutos}
      <div className="grid grid-cols-2 gap-2">
        {podeFinalizar ? (
          <button
            type="button"
            onClick={() => setConfirmando('nao_compareceu')}
            disabled={pendente}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-600 active:scale-95 disabled:opacity-60"
          >
            <UserX className="size-4" aria-hidden />
            Não compareceu
          </button>
        ) : (
          <p className="flex items-center justify-center rounded-xl border border-dashed border-zinc-800 px-2 text-center text-xs text-zinc-500">
            Concluir a partir do dia
          </p>
        )}
        <button
          type="button"
          onClick={() => setConfirmando('cancelado')}
          disabled={pendente}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 transition hover:border-red-500/50 hover:text-red-300 active:scale-95 disabled:opacity-60"
        >
          <X className="size-4" aria-hidden />
          Cancelar
        </button>
      </div>
      {erro && (
        <p role="alert" className="text-sm text-red-400">
          {erro}
        </p>
      )}
    </div>
  )
}
