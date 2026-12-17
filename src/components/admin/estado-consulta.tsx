import { RotateCw } from 'lucide-react'

/** Bloco cinza pulsante no lugar do conteúdo que está chegando. */
export function Esqueleto({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/60 ${className}`} />
}

/** Linhas de lista chegando. */
export function EsqueletoLista({ linhas = 6, texto = 'Carregando...' }: { linhas?: number; texto?: string }) {
  return (
    <div role="status" aria-label={texto} className="space-y-2">
      {Array.from({ length: linhas }, (_, i) => (
        <Esqueleto key={i} className="h-16" />
      ))}
    </div>
  )
}

/** Falha ao buscar no navegador. Com dado antigo na tela, avisa que ele pode estar desatualizado. */
export function FalhaConsulta({ aoTentar, desatualizado = false }: { aoTentar: () => void; desatualizado?: boolean }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-zinc-300">
      <span className="flex-1">
        {desatualizado
          ? 'Não foi possível atualizar: estes dados podem estar desatualizados.'
          : 'Não foi possível carregar os dados. Verifique a conexão e tente de novo.'}
      </span>
      <button type="button" onClick={aoTentar} className="flex shrink-0 cursor-pointer items-center gap-1.5 font-medium text-amber-400">
        <RotateCw className="size-4" aria-hidden />
        Tentar de novo
      </button>
    </div>
  )
}
