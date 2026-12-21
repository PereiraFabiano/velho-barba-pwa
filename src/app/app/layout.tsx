import { Suspense, type ReactNode } from 'react'
import { CabecalhoCliente } from '@/components/cliente/cabecalho-cliente'
import { Carregando } from '@/components/ui/carregando'
import { requireRole } from '@/lib/auth'
import { InstalarApp } from '@/components/instalar-app'

export default function ClienteLayout({ children }: LayoutProps<'/app'>) {
  return (
    <div className="min-h-dvh">
      <Suspense fallback={<Carregando />}>
        <AreaCliente>{children}</AreaCliente>
      </Suspense>
    </div>
  )
}

async function AreaCliente({ children }: { children: ReactNode }) {
  const profile = await requireRole(['client'])
  return (
    <>
      <CabecalhoCliente nome={profile.nome_completo} />
      <main className="mx-auto max-w-3xl px-5 pt-6 pb-36">{children}</main>
      <InstalarApp variante="flutuante" />
    </>
  )
}
