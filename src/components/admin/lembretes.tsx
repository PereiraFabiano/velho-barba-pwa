'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { BellRing, CheckCircle2, ChevronRight, Loader2, MessageCircle, PhoneOff } from 'lucide-react'
import { precarregar, useConsulta } from '@/lib/cache-consultas'
import { consultaLembretes } from '@/lib/consultas-equipe'
import { useEnvio } from '@/lib/envio'
import { formatarHora, hojeSP, primeiroNome } from '@/lib/format'
import { linkConfirmacao, statusLembrete, TURNOS, turnoAtual, type StatusLembrete, type TurnoLembrete } from '@/lib/lembretes'
import { linkWhatsApp, mensagemLembrete } from '@/lib/whatsapp'
import { marcarLembreteEnviadoAction } from '@/lib/actions/lembretes'
import type { Database } from '@/types/database'
import { Esqueleto, EsqueletoLista, FalhaConsulta } from '@/components/admin/estado-consulta'
import { usePerfilEquipe } from '@/components/admin/perfil-equipe'

type Lembrete = Database['public']['Functions']['lembretes_turno']['Returns'][number]

const ORDEM: TurnoLembrete[] = ['hoje_tarde', 'amanha_manha']

const pendentes = (lista: Lembrete[] | undefined) => lista?.filter((a) => statusLembrete(a) === 'pendente').length ?? 0

/** Tela Lembretes (só admin): o barbeiro volta ao painel; quem barra de verdade é o banco (42501). */
export function Lembretes() {
  const { admin } = usePerfilEquipe()
  const router = useRouter()
  useEffect(() => {
    if (!admin) router.replace('/admin')
  }, [admin, router])
  return admin ? <LembretesAdmin /> : null
}

function LembretesAdmin() {
  const hoje = hojeSP()
  const [turno, setTurno] = useState<TurnoLembrete>(() => turnoAtual())
  const consultas = {
    hoje_tarde: useConsulta(consultaLembretes('hoje_tarde', hoje)),
    amanha_manha: useConsulta(consultaLembretes('amanha_manha', hoje)),
  }
  const atual = consultas[turno]

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Turno" className="grid grid-cols-2 gap-2">
        {ORDEM.map((t) => {
          const n = pendentes(consultas[t].dados)
          const ativo = t === turno
          return (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={ativo}
              onClick={() => setTurno(t)}
              className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3.5 font-semibold transition active:scale-[0.98] ${
                ativo ? 'border-amber-500 bg-amber-500 text-zinc-950' : 'border-zinc-800 bg-zinc-900/60 text-zinc-300'
              }`}
            >
              {TURNOS[t].rotulo}
              {n > 0 && (
                <span
                  className={`min-w-6 rounded-full px-1.5 text-xs tabular-nums ${ativo ? 'bg-zinc-950 text-amber-300' : 'bg-amber-500 text-zinc-950'}`}
                  aria-label={`${n} pendente${n === 1 ? '' : 's'}`}
                >
                  {n}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <p className="text-sm text-zinc-500">{TURNOS[turno].detalhe}</p>

      {atual.erro && <FalhaConsulta desatualizado={Boolean(atual.dados)} aoTentar={atual.tentarDeNovo} />}
      {!atual.dados ? (
        !atual.erro && <EsqueletoLista linhas={3} texto="Carregando lembretes" />
      ) : atual.dados.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhum horário neste turno.
        </div>
      ) : (
        <ul className="space-y-3">
          {atual.dados.map((a) => (
            <ItemLembrete key={a.id} a={a} hoje={hoje} />
          ))}
        </ul>
      )}
    </div>
  )
}

const ETIQUETA: Record<StatusLembrete, { rotulo: string; classe: string }> = {
  pendente: { rotulo: 'Pendente', classe: 'bg-amber-500/15 text-amber-300' },
  enviado: { rotulo: 'Enviado', classe: 'bg-sky-500/15 text-sky-300' },
  confirmado: { rotulo: 'Confirmado', classe: 'bg-emerald-500/15 text-emerald-300' },
}

function ItemLembrete({ a, hoje }: { a: Lembrete; hoje: string }) {
  const { enviar, pendente, erro } = useEnvio()
  const [enviadoAgora, setEnviadoAgora] = useState(false)
  const status: StatusLembrete = a.confirmed_at ? 'confirmado' : enviadoAgora || a.reminder_sent_at ? 'enviado' : 'pendente'
  const etiqueta = ETIQUETA[status]
  const href = linkWhatsApp(
    a.telefone,
    mensagemLembrete({
      cliente: a.cliente_nome,
      inicio: a.data_hora_inicio,
      servico: a.servico,
      barbeiro: a.barbeiro_nome,
      link: linkConfirmacao(a.confirmation_token),
      hoje,
    }),
  )

  // O WhatsApp abre pelo próprio link (no mesmo toque, sem bloqueio de pop-up); o registro vai em paralelo.
  function registrar() {
    setEnviadoAgora(true)
    enviar({ id: a.id }, marcarLembreteEnviadoAction)
  }

  return (
    <li className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
      <div className="flex items-start gap-3">
        <span className="w-14 shrink-0 text-lg font-semibold tabular-nums">{formatarHora(a.data_hora_inicio)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{a.cliente_nome}</p>
          <p className="truncate text-sm text-zinc-400">
            {a.servico} · com {primeiroNome(a.barbeiro_nome)}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${etiqueta.classe}`}>
          {status === 'confirmado' && <CheckCircle2 className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />}
          {etiqueta.rotulo}
        </span>
      </div>

      {status === 'confirmado' ? null : href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={registrar}
          className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 font-semibold transition active:scale-[0.98] ${
            status === 'pendente'
              ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
              : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {pendente ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <MessageCircle className="size-5" aria-hidden />}
          {status === 'pendente' ? 'Enviar WhatsApp' : 'Reenviar WhatsApp'}
        </a>
      ) : (
        <p className="flex items-center gap-2 rounded-xl bg-zinc-800/60 px-3 py-2.5 text-sm text-zinc-400">
          <PhoneOff className="size-4" aria-hidden />
          Cliente sem celular cadastrado.
        </p>
      )}
      {erro && (
        <p role="alert" className="text-sm text-red-400">
          {erro}
        </p>
      )}
    </li>
  )
}

/** Cartão do Painel (admin): pendentes do turno da vez, com atalho para a tela Lembretes. */
export function CartaoLembretes() {
  const hoje = hojeSP()
  const turno = turnoAtual()
  const consulta = useConsulta(consultaLembretes(turno, hoje))
  useEffect(() => {
    // O outro turno costuma ser a próxima aba tocada
    precarregar(consultaLembretes(turno === 'hoje_tarde' ? 'amanha_manha' : 'hoje_tarde', hoje))
  }, [turno, hoje])
  if (!consulta.dados) return consulta.erro ? null : <Esqueleto className="h-[4.5rem]" />
  const n = pendentes(consulta.dados)
  const confirmados = consulta.dados.filter((a) => a.confirmed_at).length
  return (
    <Link
      href="/admin/lembretes"
      className={`flex items-center gap-3 rounded-2xl border p-4 transition active:scale-[0.99] ${
        n ? 'border-amber-500/40 bg-amber-500/10' : 'border-zinc-800 bg-zinc-900/60'
      }`}
    >
      <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${n ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>
        <BellRing className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Lembretes · {TURNOS[turno].rotulo}</span>
        <span className="block text-sm text-zinc-400">
          {consulta.dados.length === 0
            ? 'Nenhum horário neste turno'
            : n
              ? `${n} pendente${n === 1 ? '' : 's'}${confirmados ? ` · ${confirmados} confirmado${confirmados === 1 ? '' : 's'}` : ''}`
              : `Tudo enviado${confirmados ? ` · ${confirmados} confirmado${confirmados === 1 ? '' : 's'}` : ''}`}
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-zinc-500" aria-hidden />
    </Link>
  )
}
