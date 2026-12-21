'use client'

import Link from 'next/link'
import { useState } from 'react'
import { AlertTriangle, CalendarDays, CalendarPlus, Loader2, Lock, LockOpen } from 'lucide-react'
import { bloquearRapidoAction, desbloquearDiaAction } from '@/lib/actions/agenda'
import { useOnline } from '@/lib/conexao'
import { useEnvio } from '@/lib/envio'
import { dataSP, formatarData, formatarDiaMes, formatarDiaSemana, formatarHora, primeiroNome } from '@/lib/format'
import { inicioDoDiaMs } from '@/lib/planner'
import { Folha } from '@/components/ui/folha'
import { useNavegacaoLocal } from '@/components/agenda/navegacao-local'
import type { BarbeiroPlanner, BloqueioPlanner, ContextoPlanner, ToqueGrade } from '@/components/agenda/planner'

/** Agendamento ativo de qualquer barbeiro (o aviso de "bloquear dia" ignora o filtro da tela). */
export type AgendamentoAtivo = { id: string; inicio: string; barber_id: string; cliente: string; servico: string }

type Props = {
  toque: ToqueGrade
  ctx: ContextoPlanner
  /** todos os barbeiros que atendem (o filtro da agenda só pré-seleciona) */
  barbeiros: BarbeiroPlanner[]
  /** status "agendado", de todos os barbeiros */
  agendamentos: AgendamentoAtivo[]
  /** visão Dia: o cabeçalho não oferece "Ver o dia" */
  naVisaoDia: boolean
  aoFechar: () => void
}

const classePrincipal =
  'flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50'
const classeSecundaria =
  'flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3.5 font-semibold text-zinc-100 transition hover:border-zinc-600 active:scale-[0.99] disabled:opacity-50'
const classeLiberar =
  'flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/10 px-4 py-3.5 font-semibold text-emerald-200 transition hover:bg-emerald-500/15 active:scale-[0.99] disabled:opacity-50'

/** Modal de ações rápidas da grade: agendar/bloquear um horário livre, bloquear o dia, liberar um bloqueio. */
export function AcoesGrade(props: Props) {
  const { toque } = props
  if (toque.tipo === 'livre') return <AcoesLivre {...props} toque={toque} />
  if (toque.tipo === 'dia') return <AcoesDia {...props} toque={toque} />
  return <AcoesBloqueio {...props} toque={toque} />
}

function nomeDe(barbeiros: BarbeiroPlanner[], id: string) {
  return barbeiros.find((b) => b.id === id)?.nome ?? 'Barbeiro'
}

function tituloDia(dia: string) {
  const semana = formatarDiaSemana(dia, 'longo')
  return `${semana.charAt(0).toUpperCase()}${semana.slice(1)}, ${formatarDiaMes(dia)}`
}

function Erro({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm text-red-400">
      {children}
    </p>
  ) : null
}

function CampoMotivo({ valor, aoMudar, padrao }: { valor: string; aoMudar: (v: string) => void; padrao: string }) {
  return (
    <label className="block space-y-1.5 text-sm text-zinc-400">
      <span>Motivo (opcional)</span>
      <input
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        maxLength={120}
        autoComplete="off"
        placeholder={padrao}
        className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-base text-zinc-100 outline-none focus:border-amber-500"
      />
    </label>
  )
}

// --- Horário livre -----------------------------------------------------------------------

function AcoesLivre({ toque, ctx, barbeiros, aoFechar }: Props & { toque: Extract<ToqueGrade, { tipo: 'livre' }> }) {
  const l = toque.livre
  const dia = dataSP(l.inicio)
  const { admin, eu } = ctx.permissao
  const podeBloquear = admin || l.barber_id === eu
  const [motivo, setMotivo] = useState('')
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()

  return (
    <Folha
      titulo={`${formatarHora(l.inicio)} – ${formatarHora(l.fim)} · Livre`}
      subtitulo={`${tituloDia(dia)} · ${nomeDe(barbeiros, l.barber_id)}`}
      aoFechar={aoFechar}
      travado={pendente}
    >
      <Link href={ctx.linkLivre(l)} className={classePrincipal}>
        <CalendarPlus className="size-5" aria-hidden />
        Novo Agendamento
      </Link>

      {podeBloquear ? (
        <div className="space-y-3 border-t border-zinc-800 pt-4">
          <CampoMotivo valor={motivo} aoMudar={setMotivo} padrao="Horário bloqueado" />
          <button
            type="button"
            disabled={pendente || !online}
            onClick={() =>
              enviar(
                {
                  barber_id: l.barber_id,
                  data: dia,
                  hora_inicio: formatarHora(l.inicio),
                  hora_fim: formatarHora(l.fim),
                  motivo,
                },
                bloquearRapidoAction,
                aoFechar,
              )
            }
            className={classeSecundaria}
          >
            {pendente ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Lock className="size-5" aria-hidden />}
            Bloquear Horário
          </button>
          <p className="text-xs text-zinc-500">O horário some do agendamento online. Para liberar, toque nele na grade.</p>
        </div>
      ) : (
        <p className="text-xs text-zinc-500">Só o administrador bloqueia a agenda de outro barbeiro.</p>
      )}
      <Erro>{erro}</Erro>
    </Folha>
  )
}

// --- Liberar bloqueio --------------------------------------------------------------------

type OpcaoLiberar = { rotulo: string; barberId: string | null; principal: boolean }

/** O que o usuário pode liberar de um bloqueio num dia (mesmas regras da RPC desbloquear_dia). */
function opcoesLiberar(
  b: BloqueioPlanner,
  coluna: string | null,
  ctx: ContextoPlanner,
  barbeiros: BarbeiroPlanner[],
  verbo: string,
): OpcaoLiberar[] {
  const { admin, eu } = ctx.permissao
  if (b.barber_id === null) {
    if (admin) {
      const opcoes: OpcaoLiberar[] = [{ rotulo: `${verbo} para todos`, barberId: null, principal: true }]
      if (coluna) {
        opcoes.push({ rotulo: `${verbo} só para ${primeiroNome(nomeDe(barbeiros, coluna))}`, barberId: coluna, principal: false })
      }
      return opcoes
    }
    return [{ rotulo: `${verbo} a minha agenda`, barberId: eu, principal: true }]
  }
  return admin || b.barber_id === eu ? [{ rotulo: verbo, barberId: null, principal: true }] : []
}

function diaInteiro(b: BloqueioPlanner, dia: string) {
  const ini = inicioDoDiaMs(dia)
  return Date.parse(b.inicio) <= ini && Date.parse(b.fim) >= ini + 86_400_000
}

function BotoesLiberar({
  bloqueio,
  dia,
  opcoes,
  aoConcluir,
}: {
  bloqueio: BloqueioPlanner
  dia: string
  opcoes: OpcaoLiberar[]
  aoConcluir: () => void
}) {
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()
  const [escolhido, setEscolhido] = useState<string | null>(null)
  return (
    <div className="space-y-2">
      {opcoes.map((o) => (
        <button
          key={o.barberId ?? 'todos'}
          type="button"
          disabled={pendente || !online}
          onClick={() => {
            setEscolhido(o.barberId ?? 'todos')
            enviar({ id: bloqueio.id, data: dia, barber_id: o.barberId }, desbloquearDiaAction, aoConcluir)
          }}
          className={o.principal ? classeLiberar : classeSecundaria}
        >
          {pendente && escolhido === (o.barberId ?? 'todos') ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <LockOpen className="size-5" aria-hidden />
          )}
          {o.rotulo}
        </button>
      ))}
      <Erro>{erro}</Erro>
    </div>
  )
}

function escopo(b: BloqueioPlanner, barbeiros: BarbeiroPlanner[]) {
  return b.barber_id === null ? 'Barbearia inteira' : `Agenda de ${primeiroNome(nomeDe(barbeiros, b.barber_id))}`
}

function AcoesBloqueio({ toque, ctx, barbeiros, aoFechar }: Props & { toque: Extract<ToqueGrade, { tipo: 'bloqueio' }> }) {
  const { bloqueio: b, dia, barberId } = toque
  const inteiro = diaInteiro(b, dia)
  const opcoes = opcoesLiberar(b, barberId, ctx, barbeiros, inteiro ? 'Liberar Dia' : 'Desbloquear Horário')
  const variosDias = dataSP(b.inicio) !== dataSP(new Date(Date.parse(b.fim) - 1))
  const periodo = inteiro
    ? 'Dia inteiro'
    : `${formatarHora(b.inicio)} – ${formatarHora(b.fim)}`

  return (
    <Folha titulo={b.motivo} subtitulo={`${tituloDia(dia)} · ${periodo}`} aoFechar={aoFechar}>
      <p className="flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
        <Lock className="size-4 shrink-0 text-rose-300" aria-hidden />
        {escopo(b, barbeiros)} bloqueada{variosDias && ` de ${formatarData(b.inicio)} a ${formatarData(new Date(Date.parse(b.fim) - 1))}`}.
      </p>
      {opcoes.length ? (
        <>
          <BotoesLiberar bloqueio={b} dia={dia} opcoes={opcoes} aoConcluir={aoFechar} />
          {variosDias && <p className="text-xs text-zinc-500">Libera só {formatarDiaMes(dia)}; os outros dias continuam bloqueados.</p>}
        </>
      ) : (
        <p className="text-sm text-zinc-500">Só o administrador pode liberar este bloqueio.</p>
      )}
    </Folha>
  )
}

// --- Dia inteiro -------------------------------------------------------------------------

function AcoesDia({
  toque,
  ctx,
  barbeiros,
  agendamentos,
  naVisaoDia,
  aoFechar,
}: Props & { toque: Extract<ToqueGrade, { tipo: 'dia' }> }) {
  const { dia } = toque
  const { admin, eu } = ctx.permissao
  const passado = dia < ctx.hoje
  // Quem pode ser bloqueado: admin escolhe qualquer um ou todos; barbeiro, só a própria agenda
  const alvos = admin ? barbeiros : barbeiros.filter((b) => b.id === eu)
  const filtroUnico = ctx.barbeiros.length === 1 ? ctx.barbeiros[0].id : null
  const inicial = toque.barberId ?? filtroUnico ?? (admin ? 'todos' : eu)
  const [alvo, setAlvo] = useState<string>(alvos.some((b) => b.id === inicial) || inicial === 'todos' ? inicial : eu)
  const [motivo, setMotivo] = useState('')
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()
  const navegar = useNavegacaoLocal()

  // Bloqueios do dia inteiro já existentes (de qualquer barbeiro)
  const ini = inicioDoDiaMs(dia)
  const doDia = ctx.bloqueios.filter((b) => Date.parse(b.inicio) <= ini && Date.parse(b.fim) >= ini + 86_400_000)
  const jaBloqueado = doDia.some((b) => b.barber_id === null || (alvo !== 'todos' && b.barber_id === alvo))

  const ativos = agendamentos.filter(
    (a) => dataSP(a.inicio) === dia && (alvo === 'todos' || a.barber_id === alvo),
  )
  const opcoesAlvo = [...(admin ? [{ id: 'todos', nome: 'Todos' }] : []), ...alvos.map((b) => ({ id: b.id, nome: primeiroNome(b.nome) }))]

  return (
    <Folha titulo={tituloDia(dia)} subtitulo={passado ? 'Dia que já passou' : undefined} aoFechar={aoFechar} travado={pendente}>
      {!naVisaoDia && (
        <button
          type="button"
          onClick={() => {
            aoFechar()
            navegar?.(ctx.linkDia(dia))
          }}
          className={classeSecundaria}
        >
          <CalendarDays className="size-5" aria-hidden />
          Ver o dia
        </button>
      )}

      {doDia.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-medium text-zinc-300">Bloqueado neste dia</h3>
          {doDia.map((b) => {
            const opcoes = opcoesLiberar(b, toque.barberId, ctx, barbeiros, 'Liberar Dia')
            return (
              <div key={b.id} className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3">
                <p className="text-sm">
                  <span className="font-medium">{b.motivo}</span>
                  <span className="text-zinc-400"> · {escopo(b, barbeiros)}</span>
                </p>
                {opcoes.length ? (
                  <BotoesLiberar bloqueio={b} dia={dia} opcoes={opcoes} aoConcluir={aoFechar} />
                ) : (
                  <p className="text-xs text-zinc-500">Só o administrador pode liberar.</p>
                )}
              </div>
            )
          })}
        </section>
      )}

      {!passado && opcoesAlvo.length > 0 && (
        <section className={`space-y-3 ${doDia.length ? 'border-t border-zinc-800 pt-4' : ''}`}>
          {opcoesAlvo.length === 1 && (
            <p className="text-sm font-medium text-zinc-300">Bloquear a agenda de {opcoesAlvo[0].nome}</p>
          )}
          {opcoesAlvo.length > 1 && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-zinc-300">Bloquear a agenda de</legend>
              <div role="radiogroup" className="flex flex-wrap gap-2">
                {opcoesAlvo.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={alvo === o.id}
                    onClick={() => setAlvo(o.id)}
                    className={`rounded-full border px-4 py-2.5 text-sm transition active:scale-95 ${
                      alvo === o.id
                        ? 'border-amber-500 bg-amber-500/10 font-semibold text-amber-300'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    {o.nome}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {jaBloqueado ? (
            <p className="text-sm text-zinc-500">
              {alvo === 'todos' ? 'A barbearia já está fechada' : 'Esta agenda já está bloqueada'} o dia todo.
            </p>
          ) : (
            <>
              <CampoMotivo valor={motivo} aoMudar={setMotivo} padrao={alvo === 'todos' ? 'Barbearia fechada' : 'Folga'} />

              {ativos.length > 0 && (
                <div role="alert" className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                  <p className="flex items-start gap-2 font-medium text-amber-200">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {ativos.length === 1 ? 'Há 1 agendamento ativo' : `Há ${ativos.length} agendamentos ativos`} neste dia.
                  </p>
                  <ul className="space-y-0.5 pl-6 text-xs text-zinc-300">
                    {ativos.slice(0, 6).map((a) => (
                      <li key={a.id}>
                        {formatarHora(a.inicio)} · {a.cliente} · {a.servico}
                        {alvo === 'todos' && ` · ${primeiroNome(nomeDe(barbeiros, a.barber_id))}`}
                      </li>
                    ))}
                    {ativos.length > 6 && <li>e mais {ativos.length - 6}...</li>}
                  </ul>
                  <p className="text-xs text-zinc-400">
                    O bloqueio não cancela esses horários: avise os clientes ou cancele-os na agenda.
                  </p>
                </div>
              )}

              <button
                type="button"
                disabled={pendente || !online}
                onClick={() =>
                  enviar(
                    { barber_id: alvo === 'todos' ? null : alvo, data: dia, motivo },
                    bloquearRapidoAction,
                    aoFechar,
                  )
                }
                className={
                  ativos.length
                    ? 'flex w-full items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-3.5 font-semibold text-white transition active:scale-[0.99] disabled:opacity-50'
                    : classePrincipal
                }
              >
                {pendente ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Lock className="size-5" aria-hidden />}
                {ativos.length ? 'Bloquear mesmo assim' : 'Bloquear Dia Inteiro'}
              </button>
            </>
          )}
          <Erro>{erro}</Erro>
        </section>
      )}
    </Folha>
  )
}
