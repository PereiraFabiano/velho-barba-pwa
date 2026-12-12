import { MessageCircle } from 'lucide-react'
import { linkWhatsApp } from '@/lib/whatsapp'

/**
 * Abre o WhatsApp com a mensagem pronta (o envio é manual, pelo celular da barbearia).
 * Some quando o cliente não tem celular válido.
 */
export function BotaoWhatsApp({
  telefone,
  mensagem,
  rotulo = 'WhatsApp',
  compacto = false,
}: {
  telefone: string | null | undefined
  mensagem: string
  rotulo?: string
  compacto?: boolean
}) {
  const href = linkWhatsApp(telefone, mensagem)
  if (!href) return null
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={compacto ? rotulo : undefined}
      title={rotulo}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 font-medium text-emerald-300 transition hover:border-emerald-400/60 hover:bg-emerald-500/15 active:scale-95 ${
        compacto ? 'size-10' : 'px-3 py-2 text-sm'
      }`}
    >
      <MessageCircle className="size-4" aria-hidden />
      {!compacto && rotulo}
    </a>
  )
}
