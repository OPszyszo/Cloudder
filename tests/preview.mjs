import { preview, webRoot } from './web.mjs'
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const headers = Object.fromEntries(
  JSON.parse(readFileSync(webRoot + '/vercel.json', 'utf8')).headers[0].headers.map((h) => [
    h.key,
    h.value,
  ]),
)
const server = await preview({ root: webRoot, preview: { port: 4182, host: '127.0.0.1', headers } })
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BROWSER_EXECUTABLE
    ? { executablePath: process.env.BROWSER_EXECUTABLE }
    : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
})
try {
  const base = server.resolvedUrls.local[0],
    errors = []
  mkdirSync('.tmp', { recursive: true })
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1024, 768],
    [820, 1180],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    const response = await page.goto(base)
    assert.equal(response.headers()['content-security-policy'], headers['Content-Security-Policy'])
    await page.getByText('Welcome back').waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Horizontal overflow at ' + width,
    )
    await page.screenshot({ path: '.tmp/live-' + width + '.png', fullPage: true })
  }
  for (const route of [
    'terms',
    'community-guidelines',
    'privacy-policy',
    'register',
    'forgot-password',
    'verify-email',
    'reset-password',
  ]) {
    await page.goto(base + route)
    await page.locator('h1').first().waitFor()
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Overflow in ' + route,
    )
  }
  await page.goto(base + 'status')
  await page.locator('#current.operational, #current.paused').waitFor()
  assert.notEqual(await page.locator('#maintenance').innerText(), 'Unknown')
  assert.equal(await page.locator('#root').count(), 0)
  console.log(
    'Production preview passed with hosted status, deployment security headers, six viewport sizes, auth and legal routes.',
  )
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
