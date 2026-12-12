import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { RegistrarServiceWorker } from '@/components/registrar-sw'
import { AvisoConexao } from '@/components/aviso-conexao'
import './globals.css'

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] })
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] })

export const metadata: Metadata = {
  title: { default: 'Velho Barba', template: '%s · Velho Barba' },
  description: 'Agende horários e acompanhe seus pacotes na barbearia.',
  applicationName: 'Velho Barba',
  appleWebApp: {
    capable: true,
    title: 'Velho Barba',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: { telephone: false },
  other: { 'mobile-web-app-capable': 'yes' },
}

export const viewport: Viewport = {
  themeColor: '#09090b',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="pt-BR" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh font-sans">
        <AvisoConexao />
        {children}
        <RegistrarServiceWorker />
      </body>
    </html>
  )
}
