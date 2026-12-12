'use client'

import { useState, useSyncExternalStore } from 'react'
import { Download, Share, SquarePlus, X } from 'lucide-react'

/** Evento do Chrome/Android (não padronizado, por isso sem tipo no DOM). */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const CHAVE_DISPENSADO = 'vb-instalar-dispensado-em'
const DIAS_SILENCIO = 30

// --- Store do beforeinstallprompt ----------------------------------------------------
// Registrado ao carregar o módulo: o evento costuma disparar antes da hidratação.
let eventoInstalacao: BeforeInstallPromptEvent | null = null
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // segura o mini-infobar; mostramos nosso banner discreto
    eventoInstalacao = e as BeforeInstallPromptEvent
    avisar()
  })
  window.addEventListener('appinstalled', () => {
    eventoInstalacao = null
    avisar()
  })
}

function assinar(f: () => void) {
  ouvintes.add(f)
  return () => {
    ouvintes.delete(f)
  }
}

// --- Detecção de plataforma -----------------------------------------------------------
type Plataforma = 'instalado' | 'ios' | 'outro' | 'servidor'

function detectar(): Plataforma {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return 'instalado'
  const ua = navigator.userAgent
  // iPadOS se apresenta como Mac: diferencia pelo toque
  const ios = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  return ios ? 'ios' : 'outro'
}

function dispensadoRecentemente() {
  try {
    const em = Number(localStorage.getItem(CHAVE_DISPENSADO))
    return Number.isFinite(em) && em > 0 && Date.now() - em < DIAS_SILENCIO * 86_400_000
  } catch {
    return false
  }
}

/**
 * Banner discreto para o cliente instalar o app:
 * - Android/Chrome/Edge: botão "Instalar" que abre o prompt nativo (beforeinstallprompt);
 * - iOS/iPadOS: instruções "Compartilhar → Adicionar à Tela de Início" (o Safari não tem prompt).
 * Some se o app já está instalado ou se o cliente dispensou nos últimos 30 dias.
 */
export function InstalarApp() {
  const plataforma = useSyncExternalStore<Plataforma>(
    () => () => {},
    detectar,
    () => 'servidor',
  )
  const silenciado = useSyncExternalStore(
    () => () => {},
    dispensadoRecentemente,
    () => true,
  )
  const evento = useSyncExternalStore(
    assinar,
    () => eventoInstalacao,
    () => null,
  )
  const [fechado, setFechado] = useState(false)

  if (fechado || silenciado || plataforma === 'servidor' || plataforma === 'instalado') return null
  if (plataforma === 'outro' && !evento) return null

  function dispensar() {
    try {
      localStorage.setItem(CHAVE_DISPENSADO, String(Date.now()))
    } catch {
      // modo privado: só fecha nesta visita
    }
    setFechado(true)
  }

  async function instalar() {
    if (!evento) return
    await evento.prompt()
    const { outcome } = await evento.userChoice
    eventoInstalacao = null
    avisar()
    if (outcome === 'dismissed') dispensar()
    else setFechado(true)
  }

  return (
    <aside
      aria-label="Instalar o aplicativo"
      className="fixed inset-x-3 bottom-3 z-30 mx-auto max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/95 p-4 shadow-2xl shadow-black/50 backdrop-blur"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <button
        type="button"
        onClick={dispensar}
        aria-label="Agora não"
        className="absolute top-2 right-2 rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-300"
      >
        <X className="size-4" aria-hidden />
      </button>

      <p className="pr-6 text-sm font-semibold">Tenha a Velho Barba na tela inicial</p>

      {plataforma === 'ios' ? (
        <ol className="mt-2 space-y-1.5 text-sm text-zinc-400">
          <li className="flex items-center gap-2">
            <span className="text-zinc-500">1.</span> Toque em
            <Share className="size-4 text-sky-400" aria-label="Compartilhar" />
            <strong className="font-medium text-zinc-200">Compartilhar</strong>
          </li>
          <li className="flex items-center gap-2">
            <span className="text-zinc-500">2.</span> Escolha
            <SquarePlus className="size-4 text-zinc-200" aria-hidden />
            <strong className="font-medium text-zinc-200">Adicionar à Tela de Início</strong>
          </li>
        </ol>
      ) : (
        <div className="mt-2 flex items-center gap-3">
          <p className="flex-1 text-sm text-zinc-400">Abra mais rápido para agendar e ver seu pacote.</p>
          <button
            type="button"
            onClick={instalar}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
          >
            <Download className="size-4" aria-hidden />
            Instalar
          </button>
        </div>
      )}
    </aside>
  )
}
