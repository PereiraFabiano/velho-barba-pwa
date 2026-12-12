'use client'

import { useEffect } from 'react'

/** Registra o Service Worker apenas em produção (em dev ele atrapalha o hot reload). */
export function RegistrarServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // Falha no registro não deve quebrar o app
    })
  }, [])

  return null
}
