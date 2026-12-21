// Estado da instalação do app (PWA), compartilhado por todas as telas.
// Este módulo é carregado no layout raiz (registrar-sw.tsx): o Chrome dispara o beforeinstallprompt uma vez,
// no carregamento da página — quem abre direto o /cadastro ou o /convite e depois cai no /app (sem recarregar)
// perderia o evento se só a área do cliente escutasse.

/** Evento do Chrome/Android (não padronizado, por isso sem tipo no DOM). */
export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const CHAVE_DISPENSADO = 'vb-instalar-dispensado-em'
/** "Agora não" esconde por 7 dias: quem tem pouca afinidade com o celular costuma precisar de outra lembrança. */
const DIAS_SILENCIO = 7
/** Android sem o evento depois disso: mostra o passo a passo pelo menu do navegador. */
export const ESPERA_EVENTO_MS = 2500

let eventoInstalacao: BeforeInstallPromptEvent | null = null
let instalado = false
let dispensadoEm: number | null = null
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // segura o mini-infobar: mostramos o nosso botão
    eventoInstalacao = e as BeforeInstallPromptEvent
    avisar()
  })
  window.addEventListener('appinstalled', () => {
    eventoInstalacao = null
    instalado = true
    avisar()
  })
  try {
    const em = Number(localStorage.getItem(CHAVE_DISPENSADO))
    dispensadoEm = Number.isFinite(em) && em > 0 ? em : null
  } catch {
    // modo privado: sem memória entre visitas
  }
}

export function assinar(f: () => void) {
  ouvintes.add(f)
  return () => {
    ouvintes.delete(f)
  }
}

export function dispensar() {
  dispensadoEm = Date.now()
  try {
    localStorage.setItem(CHAVE_DISPENSADO, String(dispensadoEm))
  } catch {
    // modo privado: some só nesta visita
  }
  avisar()
}

const silenciado = () => dispensadoEm !== null && Date.now() - dispensadoEm < DIAS_SILENCIO * 86_400_000

export const lerEvento = () => eventoInstalacao
export const escondido = () => instalado || silenciado()

/** Abre o pedido nativo de instalação (Android/Chrome). "Agora não" no pedido conta como dispensa. */
export async function abrirPromptNativo() {
  const evento = eventoInstalacao
  if (!evento) return
  await evento.prompt()
  const { outcome } = await evento.userChoice
  eventoInstalacao = null // o Chrome não deixa reaproveitar o mesmo evento
  if (outcome === 'accepted') instalado = true
  avisar()
  if (outcome === 'dismissed') dispensar()
}
