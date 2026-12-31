import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = new URL(
  existsSync(new URL('../github/package.json', import.meta.url)) ? '../github/' : '../',
  import.meta.url,
)
export const webRoot = fileURLToPath(source)
export const { createServer, preview } = await import(
  new URL('node_modules/vite/dist/node/index.js', source)
)
