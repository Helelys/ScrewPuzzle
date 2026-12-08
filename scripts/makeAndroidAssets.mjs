/**
 * Ícone, ícone adaptativo e splash screen do app Android.
 *
 * A arte é a do próprio projeto: a porca sextavada do logo (`LOGO_SVG` em `src/app/menu.ts`) nas
 * cores do `style.css` (`--gold`, `--bg`, `--glow`). Nada de ícone genérico nem de imagem externa:
 * os PNGs são desenhados aqui, com `node:zlib` e mais nada, e gravados no tamanho e no caminho que
 * o tema do Capacitor espera.
 *
 *     npm run android:assets
 *
 * O script é idempotente (rodar de novo só reescreve os mesmos arquivos). `npx cap add android`
 * recria a pasta `android/`, então ele deve ser executado depois disso.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res')

/** Paleta do projeto: `--glow`, `--bg`, `--bg-deep` e `--gold` do `style.css`. */
const PALETTE = {
  deep: [7, 9, 16],
  background: [11, 14, 24],
  glow: [28, 36, 64],
  gold: [245, 185, 66],
  goldLight: [255, 213, 120],
  goldDark: [226, 158, 44]
}

/**
 * Medidas do logo, tiradas do SVG do menu (viewBox 0 0 32 32, hexágono de raio 12.8): as
 * espessuras entram aqui já em unidades desse raio, que é o que o desenho usa.
 */
const LOGO = {
  hexStroke: 2.4 / 12.8 / 2,
  ring: 5.4 / 12.8,
  ringStroke: 2.2 / 12.8 / 2,
  bar: 5.4 / 12.8,
  barStroke: 2.2 / 12.8 / 2
}

/** Amostras por eixo em cada pixel: 4×4 é o suficiente para a borda sair lisa nestes tamanhos. */
const SAMPLES = 4

/** Vértices de um hexágono regular de raio 1, com a ponta para cima - como o do logo. */
const HEX_POINTS = [-90, -30, 30, 90, 150, 210].map((degrees) => {
  const radians = (degrees * Math.PI) / 180

  return [Math.cos(radians), Math.sin(radians)]
})

// ---------------------------------------------------------------------------- PNG

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)

  for (let index = 0; index < 256; index += 1) {
    let value = index

    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }

    table[index] = value >>> 0
  }

  return table
})()

function crc32 (buffer) {
  let crc = 0xffffffff

  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }

  return (crc ^ 0xffffffff) >>> 0
}

function chunk (type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)

  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))

  return Buffer.concat([length, body, crc])
}

/** Codifica a imagem em PNG RGBA de 8 bits, sem filtro por linha (o `zlib` já comprime bem). */
function encodePng (image) {
  const { width, height, data } = image
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)

  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0
    data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6

  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// ---------------------------------------------------------------------------- Desenho

function createImage (width, height) {
  return { width, height, data: Buffer.alloc(width * height * 4) }
}

function lerp (from, to, amount) {
  return from + (to - from) * amount
}

function mix (from, to, amount) {
  const t = Math.min(1, Math.max(0, amount))

  return [lerp(from[0], to[0], t), lerp(from[1], to[1], t), lerp(from[2], to[2], t)]
}

/** Compõe uma cor sobre o que já está desenhado (*source-over*), com alfa de 0 a 1. */
function blendPixel (image, x, y, color, alpha) {
  if (alpha <= 0 || x < 0 || y < 0 || x >= image.width || y >= image.height) {
    return
  }

  const index = (y * image.width + x) * 4
  const data = image.data
  const below = data[index + 3] / 255
  const outAlpha = alpha + below * (1 - alpha)

  if (outAlpha <= 0) {
    return
  }

  const keep = (below * (1 - alpha)) / outAlpha

  for (let channel = 0; channel < 3; channel += 1) {
    data[index + channel] = Math.round(color[channel] * (alpha / outAlpha) + data[index + channel] * keep)
  }

  data[index + 3] = Math.round(outAlpha * 255)
}

function distanceToSegment (px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq))

  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Distância de um ponto à borda do retângulo arredondado (negativa dentro dele). */
function roundedBoxDistance (px, py, half, radius) {
  const qx = Math.abs(px) - (half - radius)
  const qy = Math.abs(py) - (half - radius)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))

  return outside + Math.min(Math.max(qx, qy), 0) - radius
}

/** `1` quando o ponto, em unidades do raio do logo, cai sobre um traço do desenho. */
function onStroke (ux, uy) {
  for (let index = 0; index < HEX_POINTS.length; index += 1) {
    const [ax, ay] = HEX_POINTS[index]
    const [bx, by] = HEX_POINTS[(index + 1) % HEX_POINTS.length]

    if (distanceToSegment(ux, uy, ax, ay, bx, by) <= LOGO.hexStroke) {
      return 1
    }
  }

  if (Math.abs(Math.hypot(ux, uy) - LOGO.ring) <= LOGO.ringStroke) {
    return 1
  }

  if (distanceToSegment(ux, uy, -LOGO.bar, 0, LOGO.bar, 0) <= LOGO.barStroke) {
    return 1
  }

  return 0
}

/** A porca sextavada em ouro, com a borda suavizada por supersampling. */
function drawLogo (image, cx, cy, radius) {
  const reach = radius * (1 + LOGO.hexStroke * 2)
  const unit = 1 / radius
  const top = cy - radius

  for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(image.height, Math.ceil(cy + reach)); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(image.width, Math.ceil(cx + reach)); x += 1) {
      let hits = 0

      for (let sampleY = 0; sampleY < SAMPLES; sampleY += 1) {
        for (let sampleX = 0; sampleX < SAMPLES; sampleX += 1) {
          const ux = (x + (sampleX + 0.5) / SAMPLES - cx) * unit
          const uy = (y + (sampleY + 0.5) / SAMPLES - cy) * unit

          hits += onStroke(ux, uy)
        }
      }

      if (hits === 0) {
        continue
      }

      // O ouro clareia em cima e aprofunda embaixo, a mesma luz que o menu usa.
      const shade = (y - top) / (2 * radius)

      blendPixel(image, x, y, mix(PALETTE.goldLight, PALETTE.goldDark, shade), hits / (SAMPLES * SAMPLES))
    }
  }
}

/** Halo suave atrás do logo, para o ícone não ficar chapado no fundo escuro. */
function drawGlow (image, cx, cy, radius, strength) {
  for (let y = Math.max(0, Math.floor(cy - radius)); y < Math.min(image.height, Math.ceil(cy + radius)); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - radius)); x < Math.min(image.width, Math.ceil(cx + radius)); x += 1) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius

      if (distance >= 1) {
        continue
      }

      blendPixel(image, x, y, PALETTE.gold, strength * (1 - distance) ** 2)
    }
  }
}

/** Degradê vertical do fundo do ícone: brilho no topo, escuro na base. */
function iconBackgroundAt (t) {
  return t <= 0.55
    ? mix(PALETTE.glow, PALETTE.background, t / 0.55)
    : mix(PALETTE.background, PALETTE.deep, (t - 0.55) / 0.45)
}

/** Fundo do ícone: retângulo arredondado (ícone normal) ou círculo (ícone redondo). */
function drawIconBackground (image, shape) {
  const size = image.width
  const half = size / 2
  const radius = shape === 'circle' ? half : size * 0.22

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5 - half
      const py = y + 0.5 - half
      const distance =
        shape === 'circle' ? Math.hypot(px, py) - radius : roundedBoxDistance(px, py, half, radius)

      // Um pixel de suavização na borda; fora dela o ícone é transparente.
      blendPixel(image, x, y, iconBackgroundAt(y / size), Math.min(1, Math.max(0, 0.5 - distance)))
    }
  }
}

/** Fundo do splash: o mesmo degradê radial do `body` do menu, do brilho ao fundo profundo. */
function drawRadialBackground (image, cx, cy, radius) {
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const distance = Math.min(1, Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius)
      const color =
        distance <= 0.45
          ? mix(PALETTE.glow, PALETTE.background, distance / 0.45)
          : mix(PALETTE.background, PALETTE.deep, (distance - 0.45) / 0.55)

      blendPixel(image, x, y, color, 1)
    }
  }
}

// ---------------------------------------------------------------------------- Peças

/**
 * Ícone do launcher (Android 7 e anteriores, e a imagem usada em qualquer lugar fora do
 * adaptativo): fundo do menu com a porca em ouro por cima.
 */
function drawLauncherIcon (size, shape) {
  const image = createImage(size, size)

  drawIconBackground(image, shape)
  drawGlow(image, size / 2, size / 2, size * 0.46, 0.18)
  drawLogo(image, size / 2, size / 2, size * 0.29)

  return image
}

/**
 * Camada da frente do ícone adaptativo (Android 8+): só a porca, com fundo transparente.
 *
 * O sistema recorta este desenho: a área sempre visível é o círculo de 66dp do canvas de 108dp,
 * então a porca fica em `0.25` do lado - dentro dele com folga, qualquer que seja o recorte
 * (círculo, quadrado arredondado, gota) que o launcher aplique.
 */
function drawAdaptiveForeground (size) {
  const image = createImage(size, size)

  drawGlow(image, size / 2, size / 2, size * 0.42, 0.16)
  drawLogo(image, size / 2, size / 2, size * 0.25)

  return image
}

/** Splash screen: o degradê do menu e a marca no centro, sem texto (o nome está no launcher). */
function drawSplash (width, height) {
  const image = createImage(width, height)
  const radius = Math.min(width, height) * 0.16

  drawRadialBackground(image, width / 2, height * 0.06, Math.max(width, height) * 0.9)
  drawGlow(image, width / 2, height / 2, radius * 3.2, 0.22)
  drawLogo(image, width / 2, height / 2, radius)

  return image
}

// ---------------------------------------------------------------------------- Destinos

/** Densidades e lados que o tema do Capacitor espera (`mipmap-*`). */
const ICONS = [
  { dir: 'mipmap-mdpi', icon: 48, foreground: 108 },
  { dir: 'mipmap-hdpi', icon: 72, foreground: 162 },
  { dir: 'mipmap-xhdpi', icon: 96, foreground: 216 },
  { dir: 'mipmap-xxhdpi', icon: 144, foreground: 324 },
  { dir: 'mipmap-xxxhdpi', icon: 192, foreground: 432 }
]

/** Splash em retrato e em paisagem, mais o `drawable/splash.png` genérico (só com a marca). */
const SPLASHES = [
  { dir: 'drawable', width: 480, height: 320 },
  { dir: 'drawable-port-mdpi', width: 320, height: 480 },
  { dir: 'drawable-port-hdpi', width: 480, height: 800 },
  { dir: 'drawable-port-xhdpi', width: 720, height: 1280 },
  { dir: 'drawable-port-xxhdpi', width: 960, height: 1600 },
  { dir: 'drawable-port-xxxhdpi', width: 1280, height: 1920 },
  { dir: 'drawable-land-mdpi', width: 480, height: 320 },
  { dir: 'drawable-land-hdpi', width: 800, height: 480 },
  { dir: 'drawable-land-xhdpi', width: 1280, height: 720 },
  { dir: 'drawable-land-xxhdpi', width: 1600, height: 960 },
  { dir: 'drawable-land-xxxhdpi', width: 1920, height: 1280 }
]

function writeImage (directory, name, image) {
  const target = join(RES, directory)

  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, name), encodePng(image))

  return image.width
}

function main () {
  if (!existsSync(RES)) {
    console.error(`[android:assets] pasta não encontrada: ${RES}`)
    console.error('[android:assets] rode `npx cap add android` antes de gerar ícone e splash.')

    process.exitCode = 1
    return
  }

  const started = Date.now()
  let written = 0

  for (const density of ICONS) {
    writeImage(density.dir, 'ic_launcher.png', drawLauncherIcon(density.icon, 'rounded'))
    writeImage(density.dir, 'ic_launcher_round.png', drawLauncherIcon(density.icon, 'circle'))
    writeImage(density.dir, 'ic_launcher_foreground.png', drawAdaptiveForeground(density.foreground))
    written += 3
  }

  for (const splash of SPLASHES) {
    writeImage(splash.dir, 'splash.png', drawSplash(splash.width, splash.height))
    written += 1
  }

  console.log(`[android:assets] ${written} PNGs em android/app/src/main/res (${Date.now() - started} ms)`)
}

main()
