'use client'

import { useFormStatus } from 'react-dom'
import { AlertCircle, CheckCircle2, Loader2, WifiOff } from 'lucide-react'
import { useOnline } from '@/lib/conexao'
import type { ComponentProps, ReactNode } from 'react'

type CampoProps = ComponentProps<'input'> & {
  label: string
  name: string
  erro?: string[]
  dica?: string
}

export function Campo({ label, name, erro, dica, className, ...props }: CampoProps) {
  const id = props.id ?? name
  const descricao = erro?.length ? `${id}-erro` : dica ? `${id}-dica` : undefined
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-zinc-300">
        {label}
      </label>
      <input
        id={id}
        name={name}
        aria-invalid={erro?.length ? true : undefined}
        aria-describedby={descricao}
        className={`block w-full rounded-xl border bg-zinc-900 px-4 py-3 text-zinc-100 placeholder:text-zinc-600 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30 ${
          erro?.length ? 'border-red-500/70' : 'border-zinc-800'
        } ${className ?? ''}`}
        {...props}
      />
      {erro?.length ? (
        <p id={`${id}-erro`} className="text-sm text-red-400">
          {erro[0]}
        </p>
      ) : dica ? (
        <p id={`${id}-dica`} className="text-xs text-zinc-500">
          {dica}
        </p>
      ) : null}
    </div>
  )
}

export function BotaoEnviar({ children, textoCarregando }: { children: ReactNode; textoCarregando?: string }) {
  const { pending } = useFormStatus()
  // Operações críticas exigem conexão (sem fila offline): o botão trava enquanto estiver offline.
  const online = useOnline()
  return (
    <button
      type="submit"
      disabled={pending || !online}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {!online && !pending && <WifiOff className="size-4" aria-hidden />}
      {pending ? (textoCarregando ?? 'Aguarde...') : online ? children : 'Sem conexão'}
    </button>
  )
}

export function Aviso({ tipo = 'erro', children }: { tipo?: 'erro' | 'sucesso'; children: ReactNode }) {
  const Icone = tipo === 'erro' ? AlertCircle : CheckCircle2
  return (
    <div
      role={tipo === 'erro' ? 'alert' : 'status'}
      className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${
        tipo === 'erro'
          ? 'border-red-500/30 bg-red-500/10 text-red-300'
          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
      }`}
    >
      <Icone className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  )
}
