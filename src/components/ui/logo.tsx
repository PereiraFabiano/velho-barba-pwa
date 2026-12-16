import Image from 'next/image'

// Logotipo oficial (branco, fundo transparente), extraído de design/logotipo-velho-barba.ai.
// Proporção do arquivo: 295 x 223.
const LARGURA = 295
const ALTURA = 223

export function Logo({ compacto = false }: { compacto?: boolean }) {
  const largura = compacto ? 56 : 220
  return (
    <Image
      src="/logo-velho-barba.svg"
      alt="Velho Barba"
      width={largura}
      height={Math.round((largura * ALTURA) / LARGURA)}
      // SVG vetorial: não passa pelo otimizador de imagens
      unoptimized
      priority
      className="select-none"
    />
  )
}
