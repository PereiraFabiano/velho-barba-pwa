'use client'

import { useRef, useState, useTransition } from 'react'
import { CheckCircle2, Loader2, Scissors, Undo2 } from 'lucide-react'
import { estornarAction, registrarAtendimentoAction } from '@/lib/actions/pacotes'
import { gerarUuid } from '@/lib/uuid'
import { Aviso } from '@/components/ui/form'
import { MENSAGEM_OFFLINE, useOnline } from '@/lib/conexao'

type ServicoBaixa = { service_id: string; nome: string; disponivel: number; reservada: number }

/**
 * Botões grandes de "atendimento sem agendamento": 1 toque = 1 crédito consumido.
 * Proteções contra clique duplo:
 *   1. trava síncrona (ref) — o 2º toque é ignorado antes mesmo do re-render;
 *   2. request_id de idempotência — se a rede falhar e o barbeiro tocar de novo,
 *      o mesmo id é reenviado e o banco não consome outra vez.
 */
export function BaixaRapida({ pacoteId, servicos }: { pacoteId: string; servicos: ServicoBaixa[] }) {
  const [pendente, startTransition] = useTransition()
  const [emAndamento, setEmAndamento] = useState<string | null>(null)
  const [ultimo, setUltimo] = useState<{ logId: string; nome: string } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)
  const online = useOnline()
  /** request_id ainda não confirmado pelo servidor, por serviço (reutilizado em nova tentativa). */
  const tentativa = useRef<{ serviceId: string; requestId: string } | null>(null)

  function registrar(s: ServicoBaixa) {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    setEmAndamento(s.service_id)

    const requestId =
      tentativa.current?.serviceId === s.service_id ? tentativa.current.requestId : gerarUuid()
    tentativa.current = { serviceId: s.service_id, requestId }

    startTransition(async () => {
      try {
        const r = await registrarAtendimentoAction({
          client_package_id: pacoteId,
          service_id: s.service_id,
          request_id: requestId,
        })
        tentativa.current = null
        if (r.ok) {
          setUltimo({ logId: r.id, nome: s.nome })
          navigator.vibrate?.(40)
        } else {
          setErro(r.mensagem)
        }
      } catch {
        // Falha de rede: mantém o request_id para a próxima tentativa não duplicar
        setErro('Sem conexão. Toque de novo para tentar — não haverá lançamento duplicado.')
      } finally {
        travado.current = false
        setEmAndamento(null)
      }
    })
  }

  function desfazer() {
    if (!ultimo || travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    const alvo = ultimo
    startTransition(async () => {
      try {
        const r = await estornarAction({ log_id: alvo.logId, motivo: 'Registrado por engano (desfeito na hora)' })
        if (r.ok) setUltimo(null)
        else setErro(r.mensagem)
      } catch {
        setErro('Sem conexão. Tente desfazer novamente.')
      } finally {
        travado.current = false
      }
    })
  }

  const comSaldo = servicos.filter((s) => s.disponivel > 0)

  return (
    <div className="space-y-3">
      {ultimo && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
        >
          <CheckCircle2 className="size-5 shrink-0" aria-hidden />
          <span className="flex-1">
            <strong className="font-semibold">{ultimo.nome}</strong> registrado.
          </span>
          <button
            type="button"
            onClick={desfazer}
            disabled={pendente || !online}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 px-3 py-2 font-medium text-emerald-200 transition active:scale-95 disabled:opacity-50"
          >
            <Undo2 className="size-4" aria-hidden />
            Desfazer
          </button>
        </div>
      )}
      {erro && <Aviso>{erro}</Aviso>}

      {comSaldo.length ? (
        <div className={`grid gap-2 ${comSaldo.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {comSaldo.map((s) => {
            const carregando = emAndamento === s.service_id
            return (
              <button
                key={s.service_id}
                type="button"
                onClick={() => registrar(s)}
                disabled={pendente || !online}
                className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl bg-amber-500 px-3 py-3 text-zinc-950 shadow-lg shadow-amber-500/10 transition active:scale-[0.97] disabled:opacity-60"
              >
                <span className="flex items-center gap-2 text-base font-semibold leading-tight">
                  {carregando ? (
                    <Loader2 className="size-5 animate-spin" aria-hidden />
                  ) : (
                    <Scissors className="size-5" aria-hidden />
                  )}
                  {s.nome}
                </span>
                <span className="text-xs font-medium text-zinc-900/70">
                  {carregando ? 'Registrando...' : `${s.disponivel} ${s.disponivel === 1 ? 'restante' : 'restantes'}`}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-sm text-zinc-500">
          {servicos.some((s) => s.reservada > 0)
            ? 'Os créditos restantes estão reservados para agendamentos.'
            : 'Sem saldo disponível neste pacote.'}
        </p>
      )}
    </div>
  )
}
