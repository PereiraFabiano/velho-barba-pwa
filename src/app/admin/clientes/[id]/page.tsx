import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { z } from 'zod'
import { Phone, PackagePlus, Smartphone, UserRoundX } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { mensagemContato, mensagemRenovacao } from '@/lib/whatsapp'
import { BotaoWhatsApp } from '@/components/ui/whatsapp'
import { getSiteUrl } from '@/lib/supabase/env'
import { exigir, historicoDoCliente, pacotesDoCliente, type PacoteCliente } from '@/lib/dados'
import { formatarData, formatarFormaPagamento, formatarMoeda, formatarTelefone, primeiroNome } from '@/lib/format'
import { Carregando } from '@/components/ui/carregando'
import { Aviso } from '@/components/ui/form'
import { VoltarEquipe } from '@/components/ui/voltar'
import { BarraCreditos, DataPagamento, Validade, disponivel } from '@/components/ui/creditos'
import { ListaHistorico } from '@/components/ui/historico'
import { BaixaRapida } from '@/components/admin/baixa-rapida'
import { CadernetaCliente } from '@/components/admin/caderneta-cliente'
import { ConviteCliente } from '@/components/admin/convite'
import { Estornar } from '@/components/admin/estornar'

export const metadata: Metadata = { title: 'Cliente' }

const AVISOS: Record<string, { tipo: 'sucesso' | 'erro'; texto: string }> = {
  pacote: { tipo: 'sucesso', texto: 'Pacote ativado.' },
  cadastro: { tipo: 'sucesso', texto: 'Cliente cadastrado. Envie o convite pelo WhatsApp.' },
  'cadastro-pacote': { tipo: 'sucesso', texto: 'Cliente cadastrado e pacote ativado. Envie o convite pelo WhatsApp.' },
  'venda-falhou': {
    tipo: 'erro',
    texto: 'Cliente cadastrado, mas o pacote não foi ativado. Toque em "Ativar / renovar pacote" para tentar de novo.',
  },
}

export default function ClientePage(props: PageProps<'/admin/clientes/[id]'>) {
  return (
    <div className="space-y-5">
      <VoltarEquipe href="/admin/clientes">Clientes</VoltarEquipe>
      <Suspense fallback={<Carregando />}>
        <Perfil {...props} />
      </Suspense>
    </div>
  )
}

async function Perfil({ params, searchParams }: PageProps<'/admin/clientes/[id]'>) {
  const [{ id }, { aviso, abatidos }] = await Promise.all([params, searchParams])
  if (!z.guid().safeParse(id).success) notFound()

  const [supabase, eu] = await Promise.all([createClient(), exigirPerfil()])
  const [cliente, pacotes, historico] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, nome_completo, telefone, email, auth_user_id, invite_token, role, ativo')
      .eq('id', id)
      .maybeSingle()
      .then((r) => exigir(r, 'cliente')),
    // Valor pago só para o admin (barbeiro não vê faturamento; o banco também não entrega a ele)
    pacotesDoCliente(supabase, id, { comValores: eu.role === 'admin' }),
    historicoDoCliente(supabase, id),
  ])
  if (!cliente || cliente.role !== 'client') notFound()

  const ativos = pacotes.filter((p) => p.status === 'ativo')
  const anteriores = pacotes.filter((p) => p.status !== 'ativo')
  const avisoAtual = typeof aviso === 'string' ? AVISOS[aviso] : undefined
  const qtdAbatidos = aviso === 'pacote' && typeof abatidos === 'string' ? Number.parseInt(abatidos, 10) || 0 : 0

  // Restante = contratado − realizado (reservas contam: são atendimentos ainda por vir)
  const restantes = ativos.flatMap((p) => p.creditos.map((c) => ({ servico: c.nome, quantidade: c.total - c.usada })))
  const totalRestante = restantes.reduce((s, r) => s + r.quantidade, 0)
  const pedirRenovacao = ativos.length > 0 && totalRestante <= 1

  return (
    <div className="space-y-6">
      {avisoAtual && (
        <Aviso tipo={avisoAtual.tipo}>
          {avisoAtual.texto}
          {qtdAbatidos > 0 &&
            ` ${qtdAbatidos === 1 ? '1 horário já marcado como avulso passou' : `${qtdAbatidos} horários já marcados como avulso passaram`} a usar o pacote (crédito reservado).`}
        </Aviso>
      )}

      {/* Cabeçalho do cliente */}
      <section className="space-y-3">
        <div>
          <h1 className="text-xl font-semibold">{cliente.nome_completo}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-400">
            {cliente.telefone ? (
              <a href={`tel:+${cliente.telefone}`} className="flex items-center gap-1.5 hover:text-zinc-200">
                <Phone className="size-3.5" aria-hidden />
                {formatarTelefone(cliente.telefone)}
              </a>
            ) : (
              <span>Sem telefone</span>
            )}
            {cliente.auth_user_id ? (
              <span className="flex items-center gap-1.5 text-emerald-400">
                <Smartphone className="size-3.5" aria-hidden />
                Usa o app
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-zinc-500">
                <UserRoundX className="size-3.5" aria-hidden />
                Ainda não baixou o app
              </span>
            )}
            {!cliente.ativo && <span className="text-red-400">Cadastro inativo</span>}
          </div>
        </div>

        <BotaoWhatsApp
          telefone={cliente.telefone}
          rotulo={pedirRenovacao ? 'Oferecer renovação no WhatsApp' : 'Mensagem no WhatsApp'}
          mensagem={
            pedirRenovacao
              ? mensagemRenovacao({ cliente: cliente.nome_completo, pacote: ativos[0].nome, restantes })
              : mensagemContato(cliente.nome_completo)
          }
        />

        {!cliente.auth_user_id && cliente.invite_token && (
          <ConviteCliente
            link={`${getSiteUrl()}/convite/${cliente.invite_token}`}
            primeiroNome={primeiroNome(cliente.nome_completo)}
            telefone={cliente.telefone}
          />
        )}
      </section>

      {/* Pacotes ativos + baixa rápida */}
      {ativos.length ? (
        ativos.map((p) => <PacoteAtivo key={p.id} pacote={p} />)
      ) : (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-5 text-center text-sm text-zinc-500">
          Nenhum pacote ativo.
        </p>
      )}

      <Link
        href={`/admin/clientes/${cliente.id}/pacote`}
        className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/50 px-4 py-3.5 font-semibold text-amber-300 transition hover:bg-amber-500/10 active:scale-[0.99]"
      >
        <PackagePlus className="size-5" aria-hidden />
        {ativos.length ? 'Renovar / novo pacote' : 'Ativar pacote'}
      </Link>

      <CadernetaCliente
        cliente={{ id: cliente.id, nome: cliente.nome_completo, telefone: cliente.telefone }}
      />

      {/* Histórico */}
      <section className="space-y-3">
        <h2 className="font-semibold">Histórico de serviços</h2>
        <ListaHistorico
          itens={historico}
          acao={(item) =>
            (item.tipo === 'consumo' || item.tipo === 'migracao_inicial') && !item.estornado ? (
              <Estornar
                logId={item.id}
                descricao={`${item.servico}${item.quantidade > 1 ? ` ×${item.quantidade}` : ''} de ${formatarData(item.data_hora)}`}
              />
            ) : null
          }
        />
      </section>

      {anteriores.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Pacotes anteriores</h2>
          <ul className="space-y-2">
            {anteriores.map((p) => (
              <li key={p.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-medium text-zinc-300">{p.nome}</p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                      p.status === 'concluido' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'
                    }`}
                  >
                    {p.status === 'concluido' ? 'Concluído' : 'Expirado'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  Pago em {formatarData(p.data_pagamento)}
                  {p.valor_pago_centavos !== null && ` · ${formatarMoeda(p.valor_pago_centavos)}`} ·{' '}
                  {p.creditos.map((c) => `${c.usada}/${c.total} ${c.nome}`).join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function PacoteAtivo({ pacote }: { pacote: PacoteCliente }) {
  return (
    <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-semibold">{pacote.nome}</h2>
          <span className="shrink-0 rounded-full bg-amber-400/10 px-2 py-0.5 text-xs font-medium text-amber-400">Ativo</span>
        </div>
        <DataPagamento
          data={pacote.data_pagamento}
          extra={[
            pacote.valor_pago_centavos !== null ? formatarMoeda(pacote.valor_pago_centavos) : null,
            formatarFormaPagamento(pacote.forma_pagamento),
          ]
            .filter(Boolean)
            .join(' · ')}
        />
        <Validade vencimento={pacote.data_vencimento} />
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Atendimento agora (baixa rápida)</p>
        <BaixaRapida
          pacoteId={pacote.id}
          servicos={pacote.creditos.map((c) => ({
            service_id: c.service_id,
            nome: c.nome,
            disponivel: disponivel(c),
            reservada: c.reservada,
          }))}
        />
      </div>

      <div className="space-y-4 border-t border-zinc-800 pt-4">
        {pacote.creditos.map((c) => (
          <BarraCreditos key={c.service_id} credito={c} />
        ))}
      </div>
    </section>
  )
}
