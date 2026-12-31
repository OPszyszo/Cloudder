import { preview, webRoot } from './web.mjs'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const config = JSON.parse(readFileSync(webRoot + '/vercel.json', 'utf8'))
const headers = Object.fromEntries(
  config.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]),
)
const server = await preview({ root: webRoot, preview: { host: '127.0.0.1', port: 4183, headers } })
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BROWSER_EXECUTABLE
    ? { executablePath: process.env.BROWSER_EXECUTABLE }
    : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
})
try {
  const base = server.resolvedUrls.local[0]
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(base + 'download')
    await page.getByRole('link', { name: 'Download for Windows', exact: true }).waitFor()
    await page.getByRole('link', { name: 'Download for Android', exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Everything you came for.' }).waitFor()
    const picker = page.getByRole('group', { name: 'Installation platform' })
    await picker.getByRole('button', { name: 'Android', exact: true }).click()
    await page.getByRole('heading', { name: 'Get the APK', exact: true }).waitFor()
    assert.equal(
      await picker.getByRole('button', { name: 'Android', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    await picker.getByRole('button', { name: 'Windows', exact: true }).click()
    await page.getByRole('heading', { name: 'Download the installer', exact: true }).waitFor()
    await page.getByText('How do I control Discord activity?', { exact: true }).click()
    await page.getByText(/press Alt \+ Space or right-click the title bar/).waitFor()
    await page.getByText('How do I control Discord activity?', { exact: true }).click()
    assert(
      !/sha-?256/i.test(await page.locator('body').innerText()),
      'Checksums must not be displayed on the download page',
    )
    assert(
      (
        await page.getByRole('link', { name: 'Download for Windows', exact: true }).getAttribute('href')
      ).endsWith('/Cloudder-Setup-x64.exe'),
      'Windows must link to the installer',
    )
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Download page overflows at ' + width,
    )
    await page.screenshot({ path: '.tmp/download-' + width + '.png', fullPage: true })
  }
  await page.getByLabel('Use dark theme').click()
  await page.getByLabel('Use light theme').waitFor()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.screenshot({ path: '.tmp/download-dark.png', fullPage: true, animations: 'disabled' })
  const manifest = await (await fetch(base + 'downloads/releases.json')).json()
  for (const [platform, data] of Object.entries(manifest)) {
    const response = await fetch(base + 'downloads/' + data.file)
    assert.equal(response.status, 200)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.length, data.bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), data.sha256)
    assert.equal(bytes.subarray(0, 2).toString(), platform === 'windows' ? 'MZ' : 'PK')
    assert.equal(
      createHash('sha256')
        .update(readFileSync(webRoot + '/public/downloads/' + data.file))
        .digest('hex'),
      data.sha256,
    )
  }
  await page.getByRole('link', { name: /Sign in/ }).click()
  await page.getByText('Welcome back').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Download page passed at four widths and in dark mode. Both real binaries match their published hashes.',
  )
} finally {
  await browser.close()
  await server.close()
}
