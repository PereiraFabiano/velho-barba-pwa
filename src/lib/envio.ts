'use client'

import { useRef, useState, useTransition } from 'react'
import { recarregarAtivas } from '@/lib/cache-consultas'
import { MENSAGEM_OFFLINE } from '@/lib/conexao'
import { gerarUuid } from '@/lib/uuid'

type Resultado = { ok: true } | { ok: false; mensagem: string }

/**
 * Gravação de vendas/caderneta pelo navegador, sem lançamento em dobro:
 *   1. trava síncrona: o 2º toque é ignorado antes mesmo do re-render;
 *   2. request_id: se a rede cair no meio, repetir o MESMO envio reaproveita o id e o banco não grava de novo.
 * Depois de gravar, espera as consultas da tela atualizarem antes de chamar `aoConcluir`.
 */
export function useEnvio() {
  const [pendente, startTransition] = useTransition()
  const [erro, setErro] = useState<string | null>(null)
  const travado = useRef(false)
  const tentativa = useRef<{ conteudo: string; requestId: string } | null>(null)

  function enviar<T extends object, R extends Resultado>(
    dados: T,
    acao: (dados: T & { request_id: string }) => Promise<R>,
    aoConcluir?: (resultado: Extract<R, { ok: true }>) => void,
  ) {
    if (travado.current) return
    if (!navigator.onLine) return setErro(MENSAGEM_OFFLINE)
    travado.current = true
    setErro(null)
    const conteudo = JSON.stringify(dados)
    const requestId = tentativa.current?.conteudo === conteudo ? tentativa.current.requestId : gerarUuid()
    tentativa.current = { conteudo, requestId }

    startTransition(async () => {
      try {
        const r = await acao({ ...dados, request_id: requestId })
        tentativa.current = null
        if (!r.ok) {
          setErro(r.mensagem)
          return
        }
        navigator.vibrate?.(40)
        await recarregarAtivas()
        aoConcluir?.(r as Extract<R, { ok: true }>)
      } catch {
        // Mantém o request_id: tentar de novo não duplica
        setErro('Sem conexão. Tente de novo — não haverá lançamento duplicado.')
      } finally {
        travado.current = false
      }
    })
  }

  return { enviar, pendente, erro }
}
