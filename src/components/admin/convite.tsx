'use client'

import { useState } from 'react'
import { Check, Copy, MessageCircle } from 'lucide-react'

function mensagemConvite(primeiroNome: string, link: string) {
  return (
    `Olá, ${primeiroNome}! Aqui é da Velho Barba 💈\n` +
    `Seu pacote já está no nosso app. Crie sua senha neste link para acompanhar seus créditos e agendar pelo celular:\n${link}`
  )
}

async function copiar(texto: string) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(texto)
    return
  }
  // Fallback para HTTP (ex.: dev server acessado pela rede local)
  const area = document.createElement('textarea')
  area.value = texto
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  area.remove()
}

/** Convite do cliente da caderneta: copiar mensagem com link ou abrir direto no WhatsApp. */
export function ConviteCliente({
  link,
  primeiroNome,
  telefone,
}: {
  link: string
  primeiroNome: string
  telefone: string | null
}) {
  const [copiado, setCopiado] = useState(false)
  const [falhou, setFalhou] = useState(false)
  const texto = mensagemConvite(primeiroNome, link)

  async function aoCopiar() {
    try {
      await copiar(texto)
      setFalhou(false)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2500)
    } catch {
      setFalhou(true)
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={aoCopiar}
          className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 font-medium text-amber-300 transition active:scale-[0.98]"
        >
          {copiado ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          {copiado ? 'Copiado! Cole no WhatsApp' : 'Copiar link de convite (WhatsApp)'}
        </button>
        {telefone && (
          <a
            href={`https://wa.me/${telefone}?text=${encodeURIComponent(texto)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-medium text-white transition hover:bg-emerald-500 active:scale-[0.98]"
          >
            <MessageCircle className="size-4" aria-hidden />
            Enviar no WhatsApp
          </a>
        )}
      </div>
      {falhou && (
        <p className="break-all rounded-lg bg-zinc-900 p-3 text-xs text-zinc-400">
          Não foi possível copiar automaticamente. Copie o link: {link}
        </p>
      )}
    </div>
  )
}
