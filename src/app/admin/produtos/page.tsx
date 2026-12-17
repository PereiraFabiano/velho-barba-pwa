import type { Metadata } from 'next'
import { VoltarEquipe } from '@/components/ui/voltar'
import { CatalogoProdutos } from '@/components/admin/catalogo-produtos'

export const metadata: Metadata = { title: 'Produtos e bebidas' }

// Casca estática; o catálogo é buscado no navegador, com cache.
export default function ProdutosPage() {
  return (
    <div className="space-y-5">
      <VoltarEquipe />
      <CatalogoProdutos />
    </div>
  )
}
