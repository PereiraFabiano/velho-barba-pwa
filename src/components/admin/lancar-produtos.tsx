'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { BookOpen, CheckCircle2, Loader2, Minus, Plus, UserRound, X } from 'lucide-react'
import { lancarProdutosAction } from '@/lib/actions/caderneta'
import { venderProdutosAction } from '@/lib/actions/produtos'
import { useConsulta } from '@/lib/cache-consultas'
import { useOnline } from '@/lib/conexao'
import { consultaClientes, consultaProdutos, filtrarClientes } from '@/lib/consultas-equipe'
import { useEnvio } from '@/lib/envio'
import {
  centavosParaReais,
  FORMAS_PAGAMENTO,
  formatarMoeda,
  formatarTelefone,
  primeiroNome,
  reaisParaCentavos,
} from '@/lib/format'
import type { FormaPagamento } from '@/types/database'
import { EsqueletoLista, FalhaConsulta } from '@/components/admin/estado-consulta'
import { FORMAS, type FormaOuCaderneta } from '@/components/admin/forma-pagamento'
import { CampoBuscaCliente } from '@/components/admin/lista-clientes'
import { usePerfilEquipe } from '@/components/admin/perfil-equipe'
import { Folha } from '@/components/ui/folha'

export type ClienteVenda = { id: string; nome: string }

/** Categorias nas telas (bebidas primeiro: é o que mais sai no balcão). */
export const CATEGORIAS = [
  { valor: 'bebida', titulo: 'Bebidas' },
  { valor: 'produto', titulo: 'Produtos' },
] as const

/** Botão que abre a venda de produtos/bebidas e confirma o resultado logo abaixo. */
export function BotaoProdutos({
  cliente,
  appointmentId,
  className,
  children,
}: {
  cliente?: ClienteVenda
  appointmentId?: string
  className: string
  children: ReactNode
}) {
  const [aberto, setAberto] = useState(false)
  const [feito, setFeito] = useState<string | null>(null)
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setFeito(null)
          setAberto(true)
        }}
        className={className}
      >
        {children}
      </button>
      {feito && (
        <p role="status" className="flex items-start gap-2 text-sm text-emerald-300">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          {feito}
        </p>
      )}
      {aberto && (
        <LancarProdutos
          cliente={cliente}
          appointmentId={appointmentId}
          aoFechar={() => setAberto(false)}
          aoConcluir={(mensagem) => {
            setFeito(mensagem)
            setAberto(false)
          }}
        />
      )}
    </div>
  )
}

/**
 * Venda rápida em 2 toques: o item e a forma de pagamento (entra no caixa) ou "Lançar na caderneta"
 * (vai para o saldo do cliente, fora do caixa). Valor unitário editável; desconto só na venda paga na hora.
 */
function LancarProdutos({
  cliente: clienteFixo,
  appointmentId,
  aoFechar,
  aoConcluir,
}: {
  cliente?: ClienteVenda
  appointmentId?: string
  aoFechar: () => void
  aoConcluir: (mensagem: string) => void
}) {
  const { admin } = usePerfilEquipe()
  const consulta = useConsulta(consultaProdutos)
  const [escolhidos, setEscolhidos] = useState<Record<string, { quantidade: number; valor: string }>>({})
  const [desconto, setDesconto] = useState<string | null>(null)
  const [clienteEscolhido, setClienteEscolhido] = useState<ClienteVenda | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [destino, setDestino] = useState<FormaOuCaderneta | null>(null)
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()
  const cliente = clienteFixo ?? clienteEscolhido

  const ativos = (consulta.dados ?? []).filter((p) => p.ativo)
  const linhas = ativos
    .filter((p) => (escolhidos[p.id]?.quantidade ?? 0) > 0)
    .map((p) => ({ produto: p, ...escolhidos[p.id], unitario: reaisParaCentavos(escolhidos[p.id].valor) }))
  const subtotal = linhas.reduce((s, l) => s + l.quantidade * (l.unitario ?? 0), 0)
  const descontoCentavos = desconto?.trim() ? reaisParaCentavos(desconto) : 0
  const total = subtotal - (descontoCentavos ?? 0)
  const valido = linhas.length > 0 && linhas.every((l) => l.unitario !== null) && descontoCentavos !== null && total > 0
  const bloqueado = !valido || pendente || !online

  function mudarQuantidade(id: string, precoCentavos: number, delta: number) {
    setEscolhidos((e) => {
      const atual = e[id] ?? { quantidade: 0, valor: centavosParaReais(precoCentavos) }
      const quantidade = Math.min(Math.max(atual.quantidade + delta, 0), 99)
      // Voltou a zero: esquece o valor editado
      const valor = quantidade ? atual.valor : centavosParaReais(precoCentavos)
      return { ...e, [id]: { quantidade, valor } }
    })
  }

  const itens = linhas.map((l) => ({ product_id: l.produto.id, quantidade: l.quantidade, valor: l.valor }))

  function receber(forma: FormaPagamento) {
    if (bloqueado) return
    setDestino(forma)
    enviar(
      {
        itens,
        desconto: centavosParaReais(descontoCentavos ?? 0),
        forma_pagamento: forma,
        client_id: cliente?.id ?? null,
      },
      venderProdutosAction,
      () => aoConcluir(`${formatarMoeda(total)} em ${FORMAS_PAGAMENTO[forma]} — entrou no caixa de hoje.`),
    )
  }

  function lancar() {
    if (bloqueado || !cliente) return
    setDestino('caderneta')
    enviar({ client_id: cliente.id, itens, appointment_id: appointmentId ?? null }, lancarProdutosAction, () =>
      aoConcluir(`${formatarMoeda(total)} na caderneta de ${primeiroNome(cliente.nome)} — não entra no caixa hoje.`),
    )
  }

  const rodape = (
    <>
      <p className="flex items-baseline justify-between">
        <span className="text-sm text-zinc-400">Total</span>
        <span className="text-xl font-semibold tabular-nums">{formatarMoeda(Math.max(total, 0))}</span>
      </p>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Receber agora">
        {FORMAS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => receber(f)}
            disabled={bloqueado}
            aria-label={`Receber em ${FORMAS_PAGAMENTO[f]}`}
            className="flex items-center justify-center rounded-xl bg-amber-500 px-1 py-3 text-sm font-semibold text-zinc-950 transition active:scale-95 disabled:opacity-40"
          >
            {pendente && destino === f ? <Loader2 className="size-5 animate-spin" aria-hidden /> : FORMAS_PAGAMENTO[f]}
          </button>
        ))}
      </div>
      {cliente ? (
        <button
          type="button"
          onClick={lancar}
          disabled={bloqueado || Boolean(descontoCentavos)}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/50 px-3 py-3 text-sm font-semibold text-amber-300 transition active:scale-[0.99] disabled:opacity-40"
        >
          {pendente && destino === 'caderneta' ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <BookOpen className="size-4" aria-hidden />
          )}
          Lançar na caderneta (pagar depois)
        </button>
      ) : (
        <p className="text-center text-xs text-zinc-500">Vincule um cliente para lançar na caderneta.</p>
      )}
      {cliente && Boolean(descontoCentavos) && (
        <p className="text-center text-xs text-zinc-500">
          Na caderneta, ajuste o valor do item ou dê o desconto ao receber a fatura.
        </p>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-400">
          {erro}
        </p>
      )}
    </>
  )

  return (
    <Folha
      titulo="Produto / Bebida"
      subtitulo={clienteFixo ? clienteFixo.nome : 'Venda no balcão'}
      aoFechar={aoFechar}
      travado={pendente}
      rodape={rodape}
    >
      {!clienteFixo &&
        (clienteEscolhido ? (
          <p className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm">
            <UserRound className="size-4 shrink-0 text-amber-400" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{clienteEscolhido.nome}</span>
            <button
              type="button"
              onClick={() => setClienteEscolhido(null)}
              disabled={pendente}
              aria-label="Desvincular cliente"
              className="rounded p-1 text-zinc-500 hover:text-zinc-200"
            >
              <X className="size-4" aria-hidden />
            </button>
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setBuscando((b) => !b)}
            aria-expanded={buscando}
            className="flex w-full items-center gap-2 rounded-xl border border-dashed border-zinc-700 px-3 py-2.5 text-sm text-zinc-400"
          >
            <UserRound className="size-4" aria-hidden />
            Vincular a um cliente (opcional)
          </button>
        ))}
      {buscando && (
        <EscolherCliente
          aoEscolher={(c) => {
            setClienteEscolhido(c)
            setBuscando(false)
          }}
        />
      )}

      {consulta.erro && <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />}
      {!consulta.dados ? (
        !consulta.erro && <EsqueletoLista linhas={4} texto="Carregando produtos" />
      ) : !ativos.length ? (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhum produto ativo.{' '}
          {admin ? (
            <Link href="/admin/produtos" className="text-amber-400 underline">
              Cadastrar produtos
            </Link>
          ) : (
            'Peça ao administrador para cadastrar.'
          )}
        </p>
      ) : (
        CATEGORIAS.map(({ valor: categoria, titulo }) => {
          const lista = ativos.filter((p) => p.categoria === categoria)
          if (!lista.length) return null
          return (
            <section key={categoria} className="space-y-2">
              <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{titulo}</h3>
              <ul className="space-y-2">
                {lista.map((p) => {
                  const n = escolhidos[p.id]?.quantidade ?? 0
                  return (
                    <li
                      key={p.id}
                      className={`rounded-xl border px-3 py-2 transition ${
                        n ? 'border-amber-500/60 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {/* A linha inteira adiciona (alvo grande no celular) */}
                        <button
                          type="button"
                          onClick={() => mudarQuantidade(p.id, p.preco_centavos, 1)}
                          disabled={pendente || n >= 99}
                          aria-label={`Adicionar 1 ${p.nome}`}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{p.nome}</span>
                            <span className="block text-xs text-zinc-500">{formatarMoeda(p.preco_centavos)}</span>
                          </span>
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950">
                            <Plus className="size-5" aria-hidden />
                          </span>
                        </button>
                        {n > 0 && (
                          <>
                            <span className="w-6 text-center text-lg font-semibold tabular-nums" aria-live="polite">
                              {n}
                            </span>
                            <button
                              type="button"
                              onClick={() => mudarQuantidade(p.id, p.preco_centavos, -1)}
                              disabled={pendente}
                              aria-label={`Remover 1 ${p.nome}`}
                              className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-200 transition active:scale-95"
                            >
                              <Minus className="size-5" aria-hidden />
                            </button>
                          </>
                        )}
                      </div>
                      {n > 0 && (
                        <label className="mt-2 flex items-center gap-2 border-t border-zinc-800 pt-2 text-xs text-zinc-400">
                          Valor unitário (R$)
                          <input
                            inputMode="decimal"
                            autoComplete="off"
                            value={escolhidos[p.id].valor}
                            disabled={pendente}
                            onChange={(e) => {
                              const valor = e.target.value
                              setEscolhidos((atual) => ({ ...atual, [p.id]: { ...atual[p.id], valor } }))
                            }}
                            className="ml-auto w-28 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-right text-zinc-100 tabular-nums outline-none focus:border-amber-500"
                          />
                        </label>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })
      )}

      {linhas.length > 0 &&
        (desconto === null ? (
          <button type="button" onClick={() => setDesconto('')} className="text-sm text-amber-400">
            + Dar desconto
          </button>
        ) : (
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            Desconto (R$)
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={desconto}
              disabled={pendente}
              onChange={(e) => setDesconto(e.target.value)}
              className="ml-auto w-28 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-right tabular-nums outline-none focus:border-amber-500"
            />
          </label>
        ))}
    </Folha>
  )
}

const MAX_CLIENTES = 30

function EscolherCliente({ aoEscolher }: { aoEscolher: (c: ClienteVenda) => void }) {
  const [q, setQ] = useState('')
  const consulta = useConsulta(consultaClientes)
  const clientes = filtrarClientes(consulta.dados ?? [], q)
  return (
    <div className="space-y-2">
      <CampoBuscaCliente valor={q} aoMudar={setQ} />
      {consulta.erro && <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />}
      {!consulta.dados ? (
        !consulta.erro && <EsqueletoLista linhas={3} texto="Carregando clientes" />
      ) : clientes.length ? (
        <ul className="max-h-56 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/60">
          {clientes.slice(0, MAX_CLIENTES).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => aoEscolher({ id: c.id, nome: c.nome_completo })}
                className="w-full px-4 py-2.5 text-left transition hover:bg-zinc-800/50"
              >
                <span className="block truncate font-medium">{c.nome_completo}</span>
                <span className="block text-xs text-zinc-500">{formatarTelefone(c.telefone) || 'Sem telefone'}</span>
              </button>
            </li>
          ))}
          {clientes.length > MAX_CLIENTES && (
            <li className="px-4 py-2 text-center text-xs text-zinc-500">Digite o nome para ver os demais.</li>
          )}
        </ul>
      ) : (
        <p className="text-center text-sm text-zinc-500">Nenhum cliente encontrado.</p>
      )}
    </div>
  )
}
