import type { MetadataRoute } from 'next'

// Servido em /manifest.webmanifest (o Next injeta o <link rel="manifest"> automaticamente)
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Velho Barba — Barbearia',
    short_name: 'Velho Barba',
    description: 'Agende horários e acompanhe seus pacotes na barbearia.',
    lang: 'pt-BR',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#09090b',
    theme_color: '#09090b',
    categories: ['lifestyle', 'business'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
