'use client'

import { useSyncExternalStore } from 'react'

/**
 * Estado da conexão para operações críticas (agendar, vender/pagar, dar baixa, estornar, cancelar).
 *
 * Elas NUNCA rodam offline: não há fila/replay no Service Worker (que ignora tudo que não é GET),
 * então o saldo só muda com o servidor confirmando — sem conflito de crédito entre aparelhos.
 * Este hook é a camada de UX: desabilita os botões e explica o motivo.
 * `navigator.onLine` pode dar falso positivo (Wi-Fi sem internet): por isso cada ação também
 * trata a falha de rede, e as RPCs de baixa são idempotentes (request_id).
 */
function assinar(callback: () => void) {
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)
  return () => {
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

export function useOnline() {
  return useSyncExternalStore(
    assinar,
    () => navigator.onLine,
    () => true, // no servidor, assume online (evita piscar o aviso na hidratação)
  )
}

export const MENSAGEM_OFFLINE = 'Sem conexão. Conecte-se à internet para concluir esta operação.'
