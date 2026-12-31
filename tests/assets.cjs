const fs = require('fs'),
  sharp = require('sharp')
const res = 'android/app/src/main/res/'
async function build() {
  for (const path of fs.readdirSync(res, { recursive: true }).filter((p) => p.endsWith('.png'))) {
    const { width, height } = await sharp(res + path).metadata(),
      fg = path.includes('foreground'),
      splash = path.includes('splash')
    const n = Math.round(Math.min(width, height) * (splash ? 0.28 : fg ? 0.62 : 0.83))
    const input = await sharp('assets/logo.png').resize(n).png().toBuffer()
    await sharp({ create: { width, height, channels: 4, background: fg ? '#00000000' : '#ffffff' } })
      .composite([{ input }])
      .png({ palette: true })
      .toFile(res + path)
  }
}
build()
