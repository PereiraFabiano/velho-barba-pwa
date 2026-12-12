// Gera os ícones do PWA a partir de scripts/icon.svg. Uso: npm run icons
import sharp from 'sharp'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const svg = await readFile(new URL('./icon.svg', import.meta.url))
const out = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
await mkdir(out('public/icons'), { recursive: true })

// "any": cantos arredondados com fundo transparente
const arredondado = (size) =>
  Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.22}" ry="${size * 0.22}"/></svg>`,
  )

for (const size of [192, 512]) {
  await sharp(svg)
    .resize(size, size)
    .composite([{ input: arredondado(size), blend: 'dest-in' }])
    .png()
    .toFile(out(`public/icons/icon-${size}.png`))
}

// "maskable": fundo cheio, conteúdo dentro da zona segura (80%)
for (const size of [192, 512]) {
  const interno = Math.round(size * 0.8)
  const conteudo = await sharp(svg).resize(interno, interno).png().toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: '#09090b' } })
    .composite([{ input: conteudo, gravity: 'center' }])
    .png()
    .toFile(out(`public/icons/icon-maskable-${size}.png`))
}

// iOS (sem transparência) e favicon via convenções do App Router
await sharp(svg).resize(180, 180).flatten({ background: '#09090b' }).png()
  .toFile(out('src/app/apple-icon.png'))
await writeFile(out('src/app/icon.svg'), svg)

console.log('Ícones gerados em public/icons e src/app/')
