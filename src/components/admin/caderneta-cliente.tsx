'use client'

import { useState } from 'react'
import { Beer, BookOpen, HandCoins, Loader2, Scissors, Trash2 } from 'lucide-react'
import { excluirLancamentoAction, lancarServicoAction, receberCadernetaAction } from '@/lib/actions/caderneta'
import { useConsulta } from '@/lib/cache-consultas'
import { totalDaCaderneta, type ItemCaderneta } from '@/lib/caderneta'
import { useOnline } from '@/lib/conexao'
import { consultaBarbeiros, consultaCaderneta, consultaServicos } from '@/lib/consultas-equipe'
import { useEnvio } from '@/lib/envio'
import {
  centavosParaReais,
  formatarData,
  formatarFormaPagamento,
  formatarMoeda,
  hojeSP,
  primeiroNome,
  reaisParaCentavos,
} from '@/lib/format'
import { mensagemCaderneta } from '@/lib/whatsapp'
import type { FormaPagamento } from '@/types/database'
import { classeInput } from '@/components/admin/controles'
import { Esqueleto, FalhaConsulta } from '@/components/admin/estado-consulta'
import { EscolhaForma } from '@/components/admin/forma-pagamento'
import { BotaoProdutos } from '@/components/admin/lancar-produtos'
import { usePerfilEquipe } from '@/components/admin/perfil-equipe'
import { Folha } from '@/components/ui/folha'
import { ItensCaderneta } from '@/components/ui/itens-caderneta'
import { BotaoWhatsApp } from '@/components/ui/whatsapp'

type Cliente = { id: string; nome: string; telefone: string | null }

const classeAtalho =
  'flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 px-3 py-3 text-sm font-medium text-zinc-200 transition hover:border-zinc-600 active:scale-[0.99]'
const classeConfirmar =
  'flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition active:scale-[0.99] disabled:opacity-40'

function Erro({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm text-red-400">
      {children}
    </p>
  ) : null
}

/** Caderneta (conta mensal) na ficha do cliente: saldo, extrato em aberto, lançamentos e recebimento. */
export function CadernetaCliente({ cliente }: { cliente: Cliente }) {
  const { admin } = usePerfilEquipe()
  const consulta = useConsulta(consultaCaderneta(cliente.id))
  const [folha, setFolha] = useState<'servico' | 'receber' | null>(null)
  const itens = consulta.dados?.itens ?? []
  const pagamentos = consulta.dados?.pagamentos ?? []
  const saldo = totalDaCaderneta(itens)

  return (
    <section
      aria-labelledby="titulo-caderneta"
      className={`space-y-4 rounded-2xl border p-4 ${
        saldo > 0 ? 'border-amber-500/40 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900/60'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="titulo-caderneta" className="flex items-center gap-2 font-semibold">
          <BookOpen className="size-4 shrink-0 text-amber-400" aria-hidden />
          Caderneta (Conta mensal)
        </h2>
        {consulta.dados && (
          <div className="shrink-0 text-right">
            <p className={`text-xl font-semibold tabular-nums ${saldo > 0 ? 'text-red-400' : 'text-zinc-400'}`}>
              {saldo > 0 ? `- ${formatarMoeda(saldo)}` : formatarMoeda(0)}
            </p>
            <p className="text-xs text-zinc-500">{saldo > 0 ? 'saldo em aberto' : 'nada em aberto'}</p>
          </div>
        )}
      </div>

      {consulta.erro && <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />}
      {!consulta.dados && !consulta.erro && <Esqueleto className="h-24" />}

      {itens.length > 0 && (
        <ItensCaderneta
          itens={itens}
          acao={(item) => admin && item.valor_abatido_centavos === 0 && <ExcluirLancamento item={item} />}
        />
      )}

      {saldo > 0 && (
        <div className="grid gap-2">
          <button type="button" onClick={() => setFolha('receber')} className={classeConfirmar}>
            <HandCoins className="size-5" aria-hidden />
            Fechar fatura / Receber pagamento
          </button>
          <BotaoWhatsApp
            telefone={cliente.telefone}
            rotulo="Enviar extrato no WhatsApp"
            mensagem={mensagemCaderneta({ cliente: cliente.nome, itens, total: saldo })}
          />
        </div>
      )}

      <div className="grid items-start gap-2 sm:grid-cols-2">
        <BotaoProdutos cliente={{ id: cliente.id, nome: cliente.nome }} className={classeAtalho}>
          <Beer className="size-4 text-amber-400" aria-hidden />+ Produto / Bebida
        </BotaoProdutos>
        <button type="button" onClick={() => setFolha('servico')} className={classeAtalho}>
          <Scissors className="size-4 text-amber-400" aria-hidden />+ Serviço na caderneta
        </button>
      </div>

      {pagamentos.length > 0 && (
        <details className="border-t border-zinc-800 pt-3 text-sm">
          <summary className="cursor-pointer text-zinc-400">Últimos recebimentos</summary>
          <ul className="mt-2 space-y-1">
            {pagamentos.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 text-zinc-400">
                <span>
                  {formatarData(p.data_pagamento)} · {formatarFormaPagamento(p.forma_pagamento)}
                  {p.desconto_centavos > 0 && ` · desconto ${formatarMoeda(p.desconto_centavos)}`}
                </span>
                <span className="font-medium text-zinc-200 tabular-nums">{formatarMoeda(p.valor_pago_centavos)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {folha === 'servico' && <LancarServico cliente={cliente} aoFechar={() => setFolha(null)} />}
      {folha === 'receber' && saldo > 0 && (
        <ReceberCaderneta cliente={cliente} saldo={saldo} aoFechar={() => setFolha(null)} />
      )}
    </section>
  )
}

/** Lançamento feito por engano (só admin; o banco recusa se algo dele já foi pago). */
function ExcluirLancamento({ item }: { item: ItemCaderneta }) {
  const [confirmando, setConfirmando] = useState(false)
  const { enviar, pendente, erro } = useEnvio()
  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        aria-label={`Excluir lançamento: ${item.descricao}`}
        className="-mr-1 shrink-0 rounded-lg p-2 text-zinc-500 transition hover:text-red-300"
      >
        <Trash2 className="size-4" aria-hidden />
      </button>
      {confirmando && (
        <Folha
          titulo="Excluir lançamento?"
          subtitulo={`${item.descricao} · ${formatarMoeda(item.valor_total_centavos)}`}
          aoFechar={() => setConfirmando(false)}
          travado={pendente}
        >
          <p className="text-sm text-zinc-300">
            O item sai da caderneta e do saldo do cliente.
            {item.tipo === 'servico' &&
              (item.appointment_id
                ? ' O atendimento continua concluído na agenda, mas fica sem cobrança.'
                : ' Ele também deixa de contar na cadeira do profissional.')}
          </p>
          <button
            type="button"
            onClick={() => enviar({ id: item.id }, excluirLancamentoAction, () => setConfirmando(false))}
            disabled={pendente}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-3 font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
          >
            {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Excluir lançamento
          </button>
          <Erro>{erro}</Erro>
        </Folha>
      )}
    </>
  )
}

function LancarServico({ cliente, aoFechar }: { cliente: Cliente; aoFechar: () => void }) {
  const perfil = usePerfilEquipe()
  const servicos = useConsulta(consultaServicos)
  const barbeiros = useConsulta(consultaBarbeiros)
  const [servicoId, setServicoId] = useState<string | null>(null)
  const [valor, setValor] = useState('')
  const [barbeiroId, setBarbeiroId] = useState(perfil.id)
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()
  const centavos = reaisParaCentavos(valor)

  function lancar() {
    if (!servicoId) return
    enviar(
      { client_id: cliente.id, service_id: servicoId, valor, barber_id: barbeiroId || null },
      lancarServicoAction,
      aoFechar,
    )
  }

  return (
    <Folha
      titulo="Serviço na caderneta"
      subtitulo={cliente.nome}
      aoFechar={aoFechar}
      travado={pendente}
      rodape={
        <>
          <button
            type="button"
            onClick={lancar}
            disabled={pendente || !online || !servicoId || !centavos}
            className={classeConfirmar}
          >
            {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Lançar {centavos ? formatarMoeda(centavos) : ''} na caderneta
          </button>
          <Erro>{erro}</Erro>
        </>
      }
    >
      <p className="text-xs text-zinc-500">
        Para atendimento sem agendamento. Se ele foi agendado, conclua pela Agenda e escolha “Lançar na caderneta”.
      </p>
      {(servicos.erro || barbeiros.erro) && (
        <FalhaConsulta
          desatualizado={Boolean(servicos.dados && barbeiros.dados)}
          aoTentar={() => [servicos, barbeiros].filter((c) => c.erro).forEach((c) => c.tentarDeNovo())}
        />
      )}
      <div role="radiogroup" aria-label="Serviço" className="space-y-2">
        {(servicos.dados ?? []).map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={servicoId === s.id}
            onClick={() => {
              setServicoId(s.id)
              setValor(centavosParaReais(s.preco_avulso_centavos))
            }}
            className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition ${
              servicoId === s.id ? 'border-amber-500 bg-amber-500/10' : 'border-zinc-800 bg-zinc-900'
            }`}
          >
            <span className="font-medium">{s.nome}</span>
            <span className="text-sm text-zinc-400 tabular-nums">{formatarMoeda(s.preco_avulso_centavos)}</span>
          </button>
        ))}
      </div>
      <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
        <span>Valor (R$)</span>
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          className={classeInput}
        />
      </label>
      <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
        <span>Quem atendeu</span>
        <select value={barbeiroId} onChange={(e) => setBarbeiroId(e.target.value)} className={classeInput}>
          {(barbeiros.dados ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.nome_completo}
            </option>
          ))}
          <option value="">Não informar (não conta na cadeira)</option>
        </select>
      </label>
    </Folha>
  )
}

function ReceberCaderneta({ cliente, saldo, aoFechar }: { cliente: Cliente; saldo: number; aoFechar: () => void }) {
  const hoje = hojeSP()
  // null = acompanha "saldo − desconto" até alguém digitar outro valor
  const [valorDigitado, setValorDigitado] = useState<string | null>(null)
  const [desconto, setDesconto] = useState('')
  const [forma, setForma] = useState<FormaPagamento | null>(null)
  const [data, setData] = useState(hoje)
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()

  const descontoCentavos = desconto.trim() ? reaisParaCentavos(desconto) : 0
  const valor = valorDigitado ?? centavosParaReais(Math.max(saldo - (descontoCentavos ?? 0), 0))
  const centavos = reaisParaCentavos(valor)
  const resta = saldo - (centavos ?? 0) - (descontoCentavos ?? 0)
  const valido = Boolean(centavos) && descontoCentavos !== null && resta >= 0 && Boolean(data) && data <= hoje

  function receber() {
    if (!forma) return
    enviar(
      {
        client_id: cliente.id,
        valor,
        desconto: centavosParaReais(descontoCentavos ?? 0),
        forma_pagamento: forma,
        data_pagamento: data,
      },
      receberCadernetaAction,
      aoFechar,
    )
  }

  return (
    <Folha
      titulo="Fechar fatura / Receber"
      subtitulo={cliente.nome}
      aoFechar={aoFechar}
      travado={pendente}
      rodape={
        <>
          <button
            type="button"
            onClick={receber}
            disabled={pendente || !online || !valido || !forma}
            className={classeConfirmar}
          >
            {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {resta > 0 ? 'Receber parcial de' : 'Quitar com'} {formatarMoeda(centavos ?? 0)}
          </button>
          <Erro>{erro}</Erro>
        </>
      }
    >
      <p className="flex items-baseline justify-between rounded-xl bg-zinc-900 px-4 py-3">
        <span className="text-sm text-zinc-400">Total em aberto</span>
        <span className="text-xl font-semibold text-red-400 tabular-nums">{formatarMoeda(saldo)}</span>
      </p>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
          <span>Valor recebido (R$)</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={valor}
            onChange={(e) => setValorDigitado(e.target.value)}
            className={classeInput}
          />
        </label>
        <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
          <span>Desconto (R$)</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={desconto}
            onChange={(e) => setDesconto(e.target.value)}
            className={classeInput}
          />
        </label>
      </div>
      <p aria-live="polite" className={`text-sm ${resta < 0 ? 'text-red-400' : 'text-zinc-400'}`}>
        {resta < 0
          ? 'Valor + desconto passa do total em aberto.'
          : resta > 0
            ? `Pagamento parcial: continuam ${formatarMoeda(resta)} em aberto.`
            : `Quita toda a caderneta de ${primeiroNome(cliente.nome)}.`}
      </p>
      <EscolhaForma valor={forma} aoMudar={setForma} />
      <label className="block space-y-1.5 text-sm font-medium text-zinc-300">
        <span>Data do pagamento</span>
        <input
          type="date"
          value={data}
          max={hoje}
          onChange={(e) => setData(e.target.value)}
          className={`${classeInput} [color-scheme:dark]`}
        />
        {data && (
          <span className="block text-xs font-normal text-zinc-500">
            O valor entra no caixa de {data === hoje ? 'hoje' : formatarData(data)}.
          </span>
        )}
      </label>
    </Folha>
  )
}
