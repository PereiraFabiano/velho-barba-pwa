'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Download, EllipsisVertical, ExternalLink, Share, SquarePlus, X } from 'lucide-react'
import {
  abrirPromptNativo,
  assinar,
  dispensar,
  ESPERA_EVENTO_MS,
  escondido as estaEscondido,
  lerEvento,
} from '@/lib/instalacao'

// --- Detecção de plataforma -----------------------------------------------------------
/**
 * - instalado: já roda como app (tela inicial)
 * - ios / ios-interno: Safari / navegador dentro de outro app (Instagram, Facebook, WhatsApp...)
 * - android / android-interno: Chrome & cia. / navegador do WhatsApp e outros apps (WebView)
 * - outro: computador (só aparece se o navegador oferecer a instalação)
 */
type Plataforma = 'instalado' | 'ios' | 'ios-interno' | 'android' | 'android-interno' | 'outro' | 'servidor'

const APP_INTERNO = /WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Line\/|Telegram/i

function detectar(): Plataforma {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return 'instalado'
  const ua = navigator.userAgent
  // iPadOS se apresenta como Mac: diferencia pelo toque
  const ios = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (ios) return APP_INTERNO.test(ua) ? 'ios-interno' : 'ios'
  if (/Android/i.test(ua)) return APP_INTERNO.test(ua) || /; wv\)/.test(ua) ? 'android-interno' : 'android'
  return 'outro'
}

/** O que mostrar: botão nativo, um passo a passo ou nada. */
function useInstalacao() {
  const plataforma = useSyncExternalStore<Plataforma>(() => () => {}, detectar, () => 'servidor')
  const evento = useSyncExternalStore(assinar, lerEvento, () => null)
  const escondido = useSyncExternalStore(assinar, estaEscondido, () => true)
  // Android: espera um pouco pelo evento antes de cair no passo a passo (evita trocar o conteúdo na cara do cliente)
  const [esperou, setEsperou] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setEsperou(true), ESPERA_EVENTO_MS)
    return () => window.clearTimeout(t)
  }, [])

  if (escondido || plataforma === 'servidor' || plataforma === 'instalado') return null
  if (evento) return 'botao' as const
  if (plataforma === 'ios') return 'guia-ios' as const
  if (plataforma === 'ios-interno') return 'guia-ios-interno' as const
  if (plataforma === 'android-interno') return 'guia-android-interno' as const
  if (plataforma === 'android' && esperou) return 'guia-android' as const
  return null
}

// --- Peças visuais ------------------------------------------------------------------------

function Passo({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-xl bg-zinc-950/60 px-3 py-2.5 text-[15px] text-zinc-200">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-500 text-sm font-bold text-zinc-950">
        {n}
      </span>
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">{children}</span>
    </li>
  )
}

function Icone({ children, rotulo }: { children: ReactNode; rotulo: string }) {
  return (
    <span
      role="img"
      aria-label={rotulo}
      className="inline-flex size-8 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800"
    >
      {children}
    </span>
  )
}

function Conteudo({ modo }: { modo: NonNullable<ReturnType<typeof useInstalacao>> }) {
  switch (modo) {
    case 'botao':
      return (
        <button
          type="button"
          onClick={abrirPromptNativo}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99]"
        >
          <Download className="size-5" aria-hidden />
          Instalar App na Tela Inicial
        </button>
      )
    case 'guia-ios':
      return (
        <ol className="space-y-2">
          <Passo n={1}>
            Toque em
            <Icone rotulo="Compartilhar">
              <Share className="size-4 text-sky-400" aria-hidden />
            </Icone>
            <strong>Compartilhar</strong>
          </Passo>
          <Passo n={2}>
            Escolha
            <Icone rotulo="Adicionar">
              <SquarePlus className="size-4" aria-hidden />
            </Icone>
            <strong>Adicionar à Tela de Início</strong>
          </Passo>
        </ol>
      )
    case 'guia-ios-interno':
      return (
        <ol className="space-y-2">
          <Passo n={1}>
            Toque em <strong>•••</strong> e em <strong>Abrir no Safari</strong>
          </Passo>
          <Passo n={2}>
            No Safari:
            <Icone rotulo="Compartilhar">
              <Share className="size-4 text-sky-400" aria-hidden />
            </Icone>
            <strong>Adicionar à Tela de Início</strong>
          </Passo>
        </ol>
      )
    case 'guia-android-interno':
      return (
        <ol className="space-y-2">
          <Passo n={1}>
            Toque em
            <Icone rotulo="Menu">
              <EllipsisVertical className="size-4" aria-hidden />
            </Icone>
            e em
            <strong className="inline-flex items-center gap-1">
              Abrir no Chrome
              <ExternalLink className="size-3.5" aria-hidden />
            </strong>
          </Passo>
          <Passo n={2}>
            No Chrome, use o botão <strong>Instalar</strong> que vai aparecer aqui
          </Passo>
        </ol>
      )
    case 'guia-android':
      return (
        <ol className="space-y-2">
          <Passo n={1}>
            Toque em
            <Icone rotulo="Menu">
              <EllipsisVertical className="size-4" aria-hidden />
            </Icone>
            no canto da tela
          </Passo>
          <Passo n={2}>
            Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>
          </Passo>
        </ol>
      )
  }
}

/**
 * Convite para instalar o app (PWA). Nunca aparece com o app já instalado; "Agora não" esconde por 7 dias.
 * - `cartao`: bloco grande na tela inicial do cliente (onde ele cai logo depois do cadastro/convite);
 * - `flutuante`: aviso no rodapé das outras telas do cliente (na tela inicial quem aparece é o cartão).
 * Android/Chrome: botão que abre o pedido nativo em 1 toque. iPhone/iPad: 2 passos (Compartilhar → Tela de Início).
 * Sem o pedido nativo (Samsung Internet, navegador do WhatsApp...): passo a passo pelo menu do navegador.
 */
export function InstalarApp({ variante }: { variante: 'cartao' | 'flutuante' }) {
  const modo = useInstalacao()
  const pathname = usePathname()
  if (!modo || (variante === 'flutuante' && pathname === '/app')) return null

  const fechar = (
    <button
      type="button"
      onClick={dispensar}
      className="w-full rounded-xl px-3 py-2.5 text-sm text-zinc-400 transition hover:text-zinc-200"
    >
      Agora não
    </button>
  )

  if (variante === 'cartao') {
    return (
      <section
        aria-labelledby="titulo-instalar"
        className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4"
      >
        <div>
          <h2 id="titulo-instalar" className="text-base font-semibold">
            Coloque a Velho Barba na tela inicial
          </h2>
          <p className="text-sm text-zinc-400">Abre em 1 toque, como um aplicativo, para agendar e ver seu pacote.</p>
        </div>
        <Conteudo modo={modo} />
        {fechar}
      </section>
    )
  }

  return (
    <aside
      aria-label="Instalar o aplicativo"
      className="fixed inset-x-3 bottom-3 z-30 mx-auto max-w-md space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/95 p-4 shadow-2xl shadow-black/50 backdrop-blur"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <button
        type="button"
        onClick={dispensar}
        aria-label="Agora não"
        className="absolute top-2 right-2 rounded-lg p-2 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-300"
      >
        <X className="size-5" aria-hidden />
      </button>
      <p className="pr-8 font-semibold">Coloque a Velho Barba na tela inicial</p>
      <Conteudo modo={modo} />
    </aside>
  )
}
