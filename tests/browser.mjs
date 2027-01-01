import { chromium } from 'playwright'
import { createServer, webRoot } from './web.mjs'
import { database } from './database.mjs'
import { randomUUID, createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { featureChecks } from './features-browser.mjs'
import { update115Checks } from './update115-browser.mjs'

// Tests use disposable identities and PostgreSQL in memory. No hosted accounts or posts.
const pg = await database(),
  uid = randomUUID(),
  sid = randomUUID()
await pg.query('insert into auth.users (id,raw_user_meta_data) values ($1,$2)', [
  uid,
  { username: 'localtester' },
])
await pg.query('insert into auth.sessions values ($1,$2)', [sid, uid])
await pg.query("insert into public.user_roles(user_id,role) values ($1,'admin')", [uid])
const otherId = randomUUID(),
  otherSession = randomUUID()
await pg.query(
  "insert into auth.users(id,raw_user_meta_data,created_at) values($1,$2,now()-interval '3 years')",
  [otherId, { username: 'another_member' }],
)
await pg.query('insert into auth.sessions values ($1,$2)', [otherSession, otherId])
await pg.query('update public.profiles set setup_completed_at=now() where id in($1,$2)', [uid, otherId])
await pg.query("insert into public.user_badges(user_id,badge) values ($1,'Verified'),($2,'Verified')", [
  uid,
  otherId,
])
const web = await createServer({
  root: webRoot,
  server: { host: '127.0.0.1', port: 5181 },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://local-test.supabase.co'),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('local-test'),
    'import.meta.env.VITE_ANDROID_APK_URL': JSON.stringify('/Cloudder.apk'),
    'import.meta.env.VITE_TURNSTILE_SITE_KEY': 'false',
    'import.meta.env.VITE_VAPID_PUBLIC_KEY': JSON.stringify(''),
  },
})
await web.listen()
const base = web.resolvedUrls.local[0]
const browser = await chromium.launch({
  ...(process.env.BROWSER_EXECUTABLE
    ? { executablePath: process.env.BROWSER_EXECUTABLE }
    : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
  headless: true,
})
const errors = []
const files = new Map()
const user = {
  id: uid,
  email: 'local@example.invalid',
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  created_at: new Date().toISOString(),
  identities: [{ id: 'email-test', identity_id: 'email-test', provider: 'email', user_id: uid }],
}
const context = await browser.newContext({ viewport: { width: 1320, height: 870 } })
await context.addInitScript(() => {
  window.testPushPermissions = 0
  let subscription = null
  const registration = {
    pushManager: {
      getSubscription: async () => subscription,
      subscribe: async () =>
        (subscription = {
          toJSON: () => ({
            endpoint: 'https://fcm.googleapis.com/fcm/send/local-fixture',
            keys: { p256dh: 'a'.repeat(80), auth: 'b'.repeat(24) },
          }),
          unsubscribe: async () => {
            subscription = null
            return true
          },
        }),
    },
  }
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      register: async () => registration,
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
    },
  })
  Object.defineProperty(Notification, 'requestPermission', {
    value: async () => {
      window.testPushPermissions++
      return 'granted'
    },
  })
})
const memberContext = await browser.newContext({ viewport: { width: 360, height: 800 } })
const setupRoutes = async (context, uid, sid, user) => {
  await context.route('https://local-test.supabase.co/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    const reply = (json, status = 200) =>
      route.fulfill({
        json,
        status,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      })
    if (req.method() === 'OPTIONS') return reply({})
    if (path === '/auth/v1/token')
      return reply({
        access_token: 'test-only',
        refresh_token: 'test-only',
        token_type: 'bearer',
        expires_in: 3600,
        user,
      })
    if (path === '/auth/v1/user') return reply(user)
    if (path === '/functions/v1/account') {
      if (req.headers()['content-type']?.includes('application/json')) {
        const body = req.postDataJSON()
        if (body.operation === 'login_alert') return reply({ sent: 0 })
        if (body.operation === 'dispatch_push') return reply({ ok: true })
        if (body.operation === 'push_config')
          return reply({
            browser: true,
            android: false,
            publicKey: Buffer.from([4, ...Array(64).fill(1)]).toString('base64url'),
          })
        if (body.operation === 'check_release') {
          assert.equal(body.platform, 'windows')
          assert.equal(body.version, '1.1.0')
          const result = await pg.query('select public.notify_github_release($1,$2,$3) as item', [
            uid,
            body.version,
            body.platform,
          ])
          return reply({ release: result.rows[0].item })
        }
        if (body.operation === 'admin_delete') {
          assert.equal(body.confirmation, 'DELETE')
          await pg.transaction(async (t) => {
            await t.query("select set_config('request.jwt.claims',$1,true)", [
              JSON.stringify({ sub: uid, session_id: sid, role: 'authenticated' }),
            ])
            await t.exec('set local role authenticated')
            await t.query('select public.perform_action($1,$2)', [
              'prepare_delete_account',
              { id: body.id },
            ])
          })
          await pg.query('delete from auth.users where id=$1', [body.id])
          return reply({ ok: true })
        }
      }
      if (req.headers()['content-type']?.includes('multipart/form-data')) {
        const form = await new Response(req.postDataBuffer(), { headers: req.headers() }).formData()
        const image = form.get('file'),
          purpose = form.get('purpose'),
          key = uid + '/' + purpose + '/' + randomUUID() + '.webp'
        assert.equal(image.type, 'image/webp')
        files.set(key, Buffer.from(await image.arrayBuffer()))
        await pg.query('insert into storage.objects(bucket_id,name) values ($1,$2)', ['cloudder', key])
        await pg.query('select public.record_media($1,$2,$3,$4)', [uid, key, purpose, randomUUID()])
        return reply({ path: key })
      }
      if (req.postDataJSON().operation === 'cleanup') return reply({ ok: true })
    }
    if (path.startsWith('/storage/v1/object/')) {
      const key = path.split('/cloudder/')[1]
      assert(files.has(key))
      for (const operation of ['object.get_authenticated_info', 'object.get_authenticated']) {
        const readable = await pg.transaction(async (t) => {
          await t.query(
            "select set_config('request.jwt.claims',$1,true),set_config('storage.operation',$2,true)",
            [JSON.stringify({ sub: uid, session_id: sid, role: 'authenticated' }), operation],
          )
          await t.exec('set local role authenticated')
          return (await t.query('select name from storage.objects where name=$1', [key])).rows.length
        })
        if (!readable) return reply({ error: 'Inaccessible image' }, 400)
      }
      return route.fulfill({
        body: files.get(key),
        contentType: 'image/webp',
        headers: { 'access-control-allow-origin': '*' },
      })
    }
    if (path === '/auth/v1/logout') return reply({})
    if (path === '/auth/v1/settings') return reply({ external: { google: false, discord: false } })
    if (path === '/auth/v1/signup') return reply(user)
    if (path === '/auth/v1/recover') return reply({})
    const name = path.split('/').pop()
    if (!['service_status', 'read_data', 'perform_action'].includes(name)) {
      errors.push('Unexpected route ' + path)
      return reply({}, 404)
    }
    const p = req.postDataJSON()
    try {
      const data = await pg.transaction(async (t) => {
        await t.query("select set_config('request.jwt.claims',$1,true)", [
          JSON.stringify({ sub: uid, session_id: sid, role: 'authenticated' }),
        ])
        await t.exec('set local role authenticated')
        const result =
          name === 'service_status'
            ? await t.query('select public.service_status() as item')
            : name === 'read_data'
              ? await t.query('select public.read_data($1,$2) as item', [p.section, p.filters || {}])
              : await t.query('select public.perform_action($1,$2) as item', [p.kind, p.payload || {}])
        return result.rows[0].item
      })
      return reply(data)
    } catch (e) {
      errors.push([p, e.message])
      return reply({ message: e.message }, 400)
    }
  })
}
await setupRoutes(context, uid, sid, user)
await setupRoutes(memberContext, otherId, otherSession, {
  ...user,
  id: otherId,
  email: 'member@example.invalid',
})
mkdirSync('.tmp', { recursive: true })
const page = await context.newPage()
page.setDefaultTimeout(6000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('dialog', (dialog) => dialog.accept())
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const text = (s) => page.getByText(s, { exact: true }).first().waitFor()
const go = (path) => page.goto(base + path)
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '.tmp/' + name + '.png', fullPage: true, timeout: 30000 })
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Overflow on ' + name,
  )
}
try {
  await go('')
  await text('Welcome back')
  await shot('entry')
  await button('Discord').click()
  await page.getByText(/sign-in provider is not enabled/).waitFor()
  for (const provider of ['google', 'discord']) {
    const oauthPage = await context.newPage()
    await oauthPage.route('https://local-test.supabase.co/auth/v1/settings', (route) =>
      route.fulfill({
        json: { external: { [provider]: true } },
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      }),
    )
    await oauthPage.route('https://local-test.supabase.co/auth/v1/authorize**', (route) =>
      route.fulfill({ body: 'Local provider test' }),
    )
    await oauthPage.goto(base + 'login')
    await oauthPage.getByRole('button', { name: new RegExp('^' + provider + '$', 'i') }).click()
    await oauthPage.waitForURL('https://local-test.supabase.co/auth/v1/authorize**', { timeout: 6000 })
    const parameters = new URL(oauthPage.url()).searchParams
    assert.equal(parameters.get('provider'), provider)
    assert.equal(parameters.get('redirect_to'), base + 'home')
    assert.equal(parameters.get('code_challenge_method'), 's256')
    await oauthPage.close()
  }
  await button('Use dark theme').click()
  await button('Use light theme').waitFor()
  await button('Use light theme').click()
  await page.getByText('Sign up').click()
  await page.locator('[name=username]').fill('testperson')
  await page.locator('[name=email]').fill(user.email)
  await page.locator('[name=password]').fill('test-only-password')
  const consent = page.getByRole('checkbox', { name: 'I agree to the' })
  assert.equal(await consent.isChecked(), false)
  await button('Create account').click()
  assert.equal(await page.locator('[name=terms]').evaluate((input) => input.validity.valueMissing), true)
  await page.locator('label[for=terms-consent]').click()
  assert.equal(await consent.isChecked(), true)
  const legalPopup = page.waitForEvent('popup')
  await page.locator('.terms-consent').getByRole('link', { name: 'Terms', exact: true }).click()
  const legalPage = await legalPopup
  await legalPage.waitForLoadState()
  await legalPage.close()
  assert.equal(await consent.isChecked(), true)
  await button('Show password').click()
  assert.equal(await page.locator('[name=terms]').evaluate((input) => input.checkValidity()), true)
  await button('Create account').click()
  await text('Check your inbox')
  await go('forgot-password')
  await page.locator('[name=email]').fill(user.email)
  await button('Send reset link').click()
  await page.getByRole('status').waitFor()
  await go('login')
  await page.locator('[name=email]').fill(user.email)
  await page.locator('[name=password]').fill('test-only-password')
  await button('Sign in').click()
  await text('You’re all caught up')
  const discovery = page.getByRole('complementary', { name: 'Discover your community' })
  await discovery.getByRole('heading', { name: 'Followed hashtags', exact: true }).waitFor()
  await discovery.getByRole('heading', { name: 'Suggested for you', exact: true }).waitFor()
  await discovery.locator('.suggestions .name-line > .Verified').waitFor()
  assert.equal(await discovery.locator('.badge-preview .Verified').count(), 0)
  for (const width of [1920, 1320, 1180, 1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const feedBox = await page.locator('.feed-main').boundingBox()
    const sideBox = await discovery.boundingBox()
    assert(feedBox && sideBox, 'Feed and discovery panels must be available at ' + width)
    if (width >= 1120)
      assert(
        sideBox.x >= feedBox.x + feedBox.width,
        'Discovery panels must be to the right of the feed at ' + width,
      )
    else
      assert(
        sideBox.y >= feedBox.y + feedBox.height,
        'Discovery panels must stack below the feed at ' + width,
      )
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Home overflows at ' + width,
    )
    if (width === 1320 || width === 390) await shot('home-discovery-' + width)
  }
  await page.setViewportSize({ width: 1320, height: 870 })
  await shot('home')
  await button('Create post').click()
  await page.locator('textarea').fill('Local test #sample')
  await page.locator('input[type=file]').setInputFiles(webRoot + '/public/cloud.png')
  await page.getByAltText('Upload preview').waitFor()
  await button('Publish post').click()
  await page.waitForURL('**/post/*')
  const postPath = new URL(page.url()).pathname.slice(1)
  await page.getByAltText('Post image 1').waitFor()
  await page.getByLabel('Comment', { exact: true }).fill('Local reply')
  await button('Send comment').click()
  await text('Local reply')
  await button('like').click()
  await page.locator('button[aria-label=like][aria-pressed=true]').waitFor()
  await shot('discussion')
  await button('Post options').click()
  await button('Edit post').click()
  await page.locator('textarea').fill('Revised #sample')
  await button('Save changes').click()
  await page.getByText(/Edited/).waitFor()
  await button('Post options').click()
  await button('Pin to profile').click()
  await page.getByRole('dialog', { name: 'Post options' }).waitFor({ state: 'hidden' })
  assert.equal(await page.getByText('Pinned', { exact: true }).count(), 0)
  await go('discover')
  await page.getByText('Revised #sample', { exact: true }).waitFor()
  assert.equal(await page.getByText('Pinned', { exact: true }).count(), 0)
  await go('@localtester')
  await page.locator('.post').waitFor()
  assert.equal(await page.locator('.post').count(), 1)
  await page.getByText('Pinned', { exact: true }).waitFor()
  await page.getByRole('button', { name: /followers$/ }).click()
  await page.getByRole('dialog', { name: 'Followers' }).waitFor()
  await text('No accounts to show.')
  await button('Close').click()
  await go(postPath)
  await button('Post options').click()
  await button('Unpin from profile').click()
  await page.getByRole('dialog', { name: 'Post options' }).waitFor({ state: 'hidden' })
  await page.getByText('Pinned', { exact: true }).waitFor({ state: 'hidden' })
  await go('discover')
  await page.locator('article').waitFor()
  await page.getByLabel('Sort').selectOption('popular')
  await page.locator('article').waitFor()
  await button('hashtags').click()
  await page.getByText('sample', { exact: false }).first().click()
  await page.locator('article').waitFor()
  await button('Follow hashtag').click()
  await button('Unfollow hashtag').waitFor()
  await go('hashtags')
  await page.getByText('Revised #sample').waitFor()
  await go('@localtester')
  await text('Edit profile')
  await page.locator('.profile h1 .name-line .Verified').waitFor()
  await page.locator('.account .Verified').waitFor()
  await page.getByText('Edit profile').click()
  await page.locator('[name=display_name]').fill('Local Test')
  await page.locator('input[type=file]').setInputFiles(webRoot + '/public/cloud.png')
  await page.getByAltText('Upload preview').waitFor()
  await button('Save changes').click()
  await text('Profile updated.')
  await go('@localtester')
  await page.locator('.profile .avatar img[src^="blob"]').waitFor()
  assert(
    await page.locator('.profile .avatar img').evaluate(async (img) => {
      await img.decode()
      return img.naturalWidth > 0
    }),
  )
  await shot('verified-avatar')
  await go('settings/privacy')
  await page.getByLabel('Word or phrase', { exact: true }).fill('Revised')
  await button('Add hidden word').click()
  await page.getByRole('button', { name: 'Remove hidden word revised', exact: true }).waitFor()
  await go(postPath)
  await text('Hidden content')
  assert.equal(await page.locator('article.post').count(), 0)
  await button('Reveal').click()
  await text('Revised #sample')
  await shot('hidden-content-revealed')
  await go('settings/privacy')
  await page.getByRole('button', { name: 'Remove hidden word revised', exact: true }).click()
  await text('No hidden words.')
  const extraSession = randomUUID()
  await pg.query('insert into auth.sessions(id,user_id) values($1,$2)', [extraSession, uid])
  await go('settings/security')
  await page
    .locator('.session-row')
    .filter({ hasText: 'Other device' })
    .getByRole('button', { name: 'Log out', exact: true })
    .click()
  await text('No other active devices.')
  assert.equal(
    (await pg.query('select id from auth.sessions where id=$1', [extraSession])).rows.length,
    0,
  )
  await go('settings/notifications')
  await button('Enable on this device').waitFor()
  assert.equal(await page.evaluate(() => window.testPushPermissions), 0)
  await button('Enable on this device').click()
  await button('Disable on this device').waitFor()
  assert.equal(await page.evaluate(() => window.testPushPermissions), 1)
  assert.equal(
    (await pg.query('select id from public.push_subscriptions where user_id=$1', [uid])).rows.length,
    1,
  )
  await button('Disable on this device').click()
  await button('Enable on this device').waitFor()
  assert.equal(
    (await pg.query('select id from public.push_subscriptions where user_id=$1', [uid])).rows.length,
    0,
  )
  for (const part of ['privacy', 'notifications', 'security', 'account', 'appearance']) {
    await go('settings/' + part)
    await page.locator('main .panel h2').first().waitFor()
  }
  await go('settings/account')
  await page.getByRole('heading', { name: 'Connected accounts' }).waitFor()
  for (const provider of ['google', 'discord']) {
    const label = provider === 'google' ? 'Google' : 'Discord'
    const connection = {
      id: provider + '-test',
      identity_id: provider + '-test',
      provider,
      user_id: uid,
      identity_data: { email: provider + '@example.invalid' },
    }
    let linkRequests = 0
    await page.route('https://local-test.supabase.co/auth/v1/settings', (route) =>
      route.fulfill({ json: { external: { [provider]: true } } }),
    )
    await page.route('https://local-test.supabase.co/auth/v1/user/identities/authorize**', (route) => {
      const query = new URL(route.request().url()).searchParams
      assert.equal(query.get('provider'), provider)
      assert.equal(query.get('redirect_to'), base + 'settings/account')
      assert.equal(query.get('code_challenge_method'), 's256')
      assert.equal(route.request().headers().authorization, 'Bearer test-only')
      linkRequests++
      return route.fulfill({ json: { url: base + 'settings/account' } })
    })
    const linkingNavigation = page.waitForNavigation({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Connect ' + label, exact: true }).click()
    await linkingNavigation
    assert.equal(linkRequests, 1)
    user.identities.push(connection)
    await page.reload()
    const disconnect = page.getByRole('button', { name: 'Disconnect ' + label, exact: true })
    await disconnect.waitFor()
    await page.getByText(provider + '@example.invalid', { exact: true }).waitFor()
    await page.route(
      'https://local-test.supabase.co/auth/v1/user/identities/' + provider + '-test',
      (route) => {
        assert.equal(route.request().method(), 'DELETE')
        user.identities = user.identities.filter((identity) => identity.provider !== provider)
        return route.fulfill({ json: {} })
      },
    )
    await disconnect.click()
    await page.getByRole('button', { name: 'Connect ' + label, exact: true }).waitFor()
    await page.unroute('https://local-test.supabase.co/auth/v1/user/identities/authorize**')
    await page.unroute('https://local-test.supabase.co/auth/v1/settings')
  }
  const emailIdentity = user.identities[0]
  user.identities = [{ id: 'google-only', identity_id: 'google-only', provider: 'google', user_id: uid }]
  await page.reload()
  await page.getByRole('button', { name: 'Disconnect Google', exact: true }).waitFor()
  assert.equal(
    await page.getByRole('button', { name: 'Disconnect Google', exact: true }).isDisabled(),
    true,
  )
  await shot('connected-accounts')
  user.identities = [emailIdentity]
  await go('settings/appearance')
  await page.getByText('dark', { exact: true }).click()
  await shot('dark')
  await page.getByText('light', { exact: true }).click()
  await go('notifications')
  await button('Mark all as read').click()
  await page.waitForFunction(() => !document.querySelector('.notification.unread'))
  await page.setViewportSize({ width: 390, height: 844 })
  const member = await memberContext.newPage()
  member.setDefaultTimeout(7500)
  member.on('pageerror', (e) => errors.push(e.message))
  await member.goto(base + 'login')
  await member.locator('[name=email]').fill('member@example.invalid')
  await member.locator('[name=password]').fill('test-only-password')
  await member.getByRole('button', { name: 'Sign in', exact: true }).click()
  await member.getByText('You’re all caught up').waitFor()
  await go('@another_member')
  await page.locator('.profile .Birthday.level-3').waitFor()
  await shot('birthday-profile')
  await go('admin/badges')
  await page.getByLabel('Badge', { exact: true }).selectOption('Birthday')
  await page.locator('.Birthday.level-5').waitFor()
  assert.equal(await page.locator('form .Birthday').count(), 5)
  await shot('birthday-levels')
  await go('admin/users')
  await button('Warn').click()
  await page.locator('dialog textarea').fill('Please review the community guidelines.')
  await button('Send warning').click()
  await button('History · 1 warning').waitFor()
  await member.goto(base + 'notifications')
  await member.getByText(/Account warning/).waitFor()
  await member.getByText(/Account warning/).click()
  const warning = member.getByRole('dialog', { name: 'Account warning', exact: true })
  await warning.getByText('Please review the community guidelines.', { exact: true }).waitFor()
  await warning.getByText('Cloudder moderation', { exact: true }).waitFor()
  assert(new URL(member.url()).pathname.endsWith('/notifications'))
  assert(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await member.screenshot({ path: '.tmp/warning-notice.png', fullPage: true })
  await warning.getByRole('button', { name: 'Understood' }).click()
  assert.equal(await member.getByRole('dialog').count(), 0)
  await member.waitForLoadState('networkidle')
  await button('Ban').click()
  await page.locator('dialog textarea').fill('Repeated violation of community guidelines.')
  await page.locator('dialog select').selectOption('168')
  await shot('ban-form')
  await button('Ban account').click()
  await button('Unban').waitFor()
  await button('History · 1 warning').click()
  await page.locator('dialog').getByText('Account suspended').waitFor()
  await shot('ban-history')
  await button('Close').click()
  await member.evaluate(() => window.dispatchEvent(new Event('focus')))
  await member.getByText('Account suspended', { exact: true }).waitFor()
  await member.getByText(/Repeated violation/).waitFor()
  await member.screenshot({ path: '.tmp/ban-notice.png', fullPage: true })
  assert(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.record .person').filter({ hasText: 'user#' }).click()
  await text('Profile suspended')
  await go('@another_member')
  await text('Profile suspended')
  assert.equal(await page.locator('.closed-profile p').innerText(), 'user#' + otherId)
  await shot('closed-profile')
  await go('admin/users')
  await button('Unban').click()
  await button('Lift ban').click()
  await button('Warn').waitFor()
  await member.getByRole('button', { name: 'Check status' }).click()
  await member.getByText(/suspension has been lifted/).waitFor()
  await member.goto(base + '@another_member')
  await member.locator('.profile h1 .name-line > .Verified').waitFor()
  assert.equal(await member.locator('.profile .badge-preview .Verified').count(), 0)
  await member.locator('.profile .badge-overflow').click()
  await member.locator('dialog .Verified').waitFor()
  await member.getByRole('button', { name: 'Close', exact: true }).click()
  await featureChecks({ page, member, pg, uid, otherId, base, shot })
  await update115Checks({ page, member, pg, uid, otherId, base, shot })
  await pg.query('select public.cache_github_release($1)', [
    {
      id: 456789,
      version: '1.2.0',
      name: 'New Cloudder',
      url: 'https://github.com/OPszyszo/Cloudder/releases/tag/v1.2.0',
    },
  ])
  await memberContext.addInitScript(() => {
    window.cloudderDesktop = {
      platform: 'windows',
      version: '1.1.0',
      notificationsAvailable: true,
      onAuthLink: () => () => {},
      setNotificationsEnabled: async () => {},
      showNotification: async () => {},
    }
  })
  await member.reload()
  await member.goto(base + 'notifications')
  await member.getByRole('link', { name: /Cloudder 1.2.0 is available/ }).waitFor()
  assert.equal(
    await member.getByRole('link', { name: /Cloudder 1.2.0 is available/ }).getAttribute('href'),
    'https://github.com/OPszyszo/Cloudder/releases/tag/v1.2.0',
  )
  assert.equal(
    (
      await pg.query(
        'select count(*) as n from public.notifications where recipient=$1 and release_id=456789',
        [otherId],
      )
    ).rows[0].n,
    1,
  )
  await member.screenshot({ path: '.tmp/release-notice.png', fullPage: true })
  await pg.query('delete from auth.users where id=$1', [otherId])
  await member.evaluate(() => window.dispatchEvent(new Event('focus')))
  await member.getByRole('heading', { name: 'Account deleted', exact: true }).waitFor()
  await member.screenshot({ path: '.tmp/deleted-notice.png', fullPage: true })
  await memberContext.close()
  const deletedUser = randomUUID()
  await pg.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [
    deletedUser,
    { username: 'delete_fixture' },
  ])
  await go('admin/users?user=delete_fixture')
  await button('Delete account').click()
  await page.getByLabel('Type DELETE to confirm').fill('DELETE')
  await button('Permanently delete account').click()
  await text('Account permanently deleted.')
  assert.equal((await pg.query('select id from auth.users where id=$1', [deletedUser])).rows.length, 0)
  for (const part of [
    'dashboard',
    'users',
    'roles',
    'posts',
    'comments',
    'reports',
    'settings',
    'badges',
    'maintenance',
  ]) {
    await go('admin/' + part)
    await page.locator('main .panel').first().waitFor()
    await shot('admin-' + part)
  }
  await page.getByRole('checkbox').check()
  await page.getByRole('textbox', { name: 'Announcement (optional)' }).fill('Testing maintenance')
  await button('Save maintenance settings').click()
  await text('Maintenance active')
  await go('status')
  await text('Services unavailable')
  await text('Testing maintenance')
  await shot('status')
  await go('home')
  await text('You’re all caught up')
  await go('settings/account')
  await button('Sign out').click()
  await text('Sorry for problems!')
  await text('Our services is not available right now.')
  assert.equal(
    await page.getByRole('link', { name: 'Check status of cloudder' }).getAttribute('href'),
    'https://cloudder.vercel.app/status',
  )
  await shot('maintenance')
  await go('admin')
  await text('Administrator sign in')
  await pg.exec('update public.maintenance_settings set enabled=false where singleton')
  const desktopContext = await browser.newContext()
  await setupRoutes(desktopContext, uid, sid, user)
  await desktopContext.addInitScript(() => {
    window.cloudderDesktop = {
      platform: 'windows',
      version: '1.1.1',
      notificationsAvailable: false,
      openSignIn: async (url) => {
        window.testAuthorizationUrl = url
      },
      onAuthLink: (receive) => {
        window.testAuthReturn = receive
        return () => {}
      },
    }
    localStorage['cloudder.release-check.' + 'test'] = String(Date.now())
  })
  const desktopPage = await desktopContext.newPage()
  desktopPage.on('pageerror', (error) => errors.push(error.message))
  await desktopPage.goto(base + 'login')
  await desktopPage.route('https://local-test.supabase.co/auth/v1/settings', (route) =>
    route.fulfill({ json: { external: { discord: true } } }),
  )
  await desktopPage.route('https://local-test.supabase.co/functions/v1/account', (route) =>
    route.fulfill({ json: { release: null } }),
  )
  await desktopPage.getByRole('button', { name: 'Discord', exact: true }).click()
  await desktopPage.waitForFunction(() => !!window.testAuthorizationUrl)
  const desktopUrl = new URL(await desktopPage.evaluate(() => window.testAuthorizationUrl))
  assert.equal(desktopUrl.searchParams.get('redirect_to'), 'cloudder://auth/home')
  assert.equal(
    new URL(desktopPage.url()).pathname,
    '/login',
    'Desktop sign-in must leave the app on its page while the provider opens externally',
  )
  let exchanges = 0
  await desktopPage.route('https://local-test.supabase.co/auth/v1/token**', async (route) => {
    const payload = route.request().postDataJSON()
    assert.equal(payload.auth_code, 'desktop-return-code')
    assert.equal(
      createHash('sha256').update(payload.code_verifier).digest('base64url'),
      desktopUrl.searchParams.get('code_challenge'),
    )
    exchanges++
    await route.fulfill({
      json: {
        access_token: 'test-only',
        refresh_token: 'test-only',
        token_type: 'bearer',
        expires_in: 3600,
        user,
      },
    })
  })
  await desktopPage.evaluate(() =>
    window.testAuthReturn('cloudder://auth/home?code=desktop-return-code'),
  )
  await desktopPage.getByText('You’re all caught up').waitFor()
  await desktopPage.evaluate(() =>
    window.testAuthReturn('cloudder://auth/home?code=desktop-return-code'),
  )
  assert.equal(exchanges, 1, 'A native callback must exchange its code exactly once')
  await desktopContext.close()
  await go('')
  await text('Welcome back')
  await shot('mobile')
  const phone = await context.newPage()
  await phone.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Android' }))
  await phone.goto(base)
  await phone.getByText('Get the Cloudder app').waitFor({ timeout: 5000 })
  await phone.getByLabel('Dismiss').click()
  await phone.reload()
  await phone.getByText('Welcome back').waitFor()
  assert.equal(await phone.getByText('Get the Cloudder app').count(), 0)
  console.log(
    'Browser checks passed for authentication screens, Google and Discord redirects, posts, search, comments, reactions, avatar, Verified, Birthday, warnings, bans, history, account restoration, settings and maintenance.',
  )
  assert.deepEqual(errors, [])
} catch (e) {
  console.error('Original browser failure:', e)
  console.error('Page', page.url(), await page.locator('body').innerText(), errors)
  await page.screenshot({ path: '.tmp/failure.png', timeout: 5000 }).catch(() => {})
  throw e
} finally {
  await browser.close()
  await web.close()
  await pg.close()
}
