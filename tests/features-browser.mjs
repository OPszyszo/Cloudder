import assert from 'node:assert/strict'
import sharp from 'sharp'
import jsQR from 'jsqr'
import { adminMessageChecks } from './admin-messages-browser.mjs'

export async function featureChecks({ page, member, pg, uid, otherId, base, shot }) {
  const go = (path) => page.goto(base + path)
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
  await adminMessageChecks({ page, member, pg, uid, otherId, base, shot })
  // Existing accounts have no tour. The persisted new-account flag opens setup.
  await go('settings/account')
  assert.equal(await page.getByRole('button', { name: 'Replay welcome tour' }).count(), 0)
  const candidate = (
    await pg.query(
      'insert into auth.users(id,raw_user_meta_data) values(gen_random_uuid(),\'{"username":"setup_candidate"}\') returning id',
    )
  ).rows[0].id
  await pg.query('update public.profiles set setup_completed_at=null where id=$1', [uid])
  await go('home')
  await page.getByRole('heading', { name: 'Make yourself at home' }).waitFor()
  await page.getByLabel('Bio', { exact: true }).fill('Profile configured during account setup.')
  await shot('account-setup-profile')
  await button('Save and continue').click()
  await page.getByRole('heading', { name: 'Find your first people' }).waitFor()
  await page.getByRole('button', { name: 'Follow @setup_candidate', exact: true }).click()
  await page.getByRole('button', { name: 'Unfollow @setup_candidate', exact: true }).waitFor()
  assert.equal(
    (
      await pg.query('select count(*) n from public.follows where follower=$1 and following=$2', [
        uid,
        candidate,
      ])
    ).rows[0].n,
    1,
  )
  await shot('account-setup-people')
  await button('Back').click()
  assert.equal(
    await page.getByLabel('Bio', { exact: true }).inputValue(),
    'Profile configured during account setup.',
  )
  await button('Skip for now').click()
  await button('Start exploring').click()
  await page.getByRole('heading', { name: 'Home', exact: true }).waitFor()
  await page.reload()
  await page.getByRole('heading', { name: 'Home', exact: true }).waitFor()
  assert(
    (await pg.query('select setup_completed_at from public.profiles where id=$1', [uid])).rows[0]
      .setup_completed_at,
  )
  await pg.query('delete from auth.users where id=$1', [candidate])
  await go('settings/account')
  // Decode the actual client-generated PNG, rather than checking an image exists.
  await go('@localtester')
  await page.locator('.profile-handle').getByRole('button', { name: 'Share profile QR code' }).waitFor()
  await shot('profile-qr-button')
  assert.equal(
    await page.locator('.profile-handle').getByText('@localtester', { exact: true }).count(),
    1,
  )
  await page.locator('.profile-handle').getByRole('button', { name: 'Share profile QR code' }).click()
  const qr = page.getByAltText('QR code for @localtester')
  await qr.waitFor()
  const source = await qr.getAttribute('src'),
    png = Buffer.from(source.split(',')[1], 'base64')
  const pixels = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.info.width, pixels.info.height)
  assert.equal(decoded?.data, 'https://cloudder.vercel.app/@localtester')
  const downloading = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download PNG' }).click()
  assert.equal((await downloading).suggestedFilename(), 'cloudder-localtester-qr.png')
  await shot('profile-qr')
  await button('Close').click()
  await page.setViewportSize({ width: 1320, height: 900 })
  await go('settings/account')
  await page.getByRole('heading', { name: 'Account', exact: true }).waitFor()
  await shot('settings-layout')
  // Create and edit a real scheduled post through the browser and PostgreSQL.
  await button('Create post').click()
  await page.getByLabel('Post text').fill('A browser scheduled fixture #future')
  await page.getByLabel('Schedule for later').check()
  const later = await page.evaluate(() => {
    const d = new Date(Date.now() + 7200000)
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  })
  await page.locator('[name=scheduled_at]').fill(later)
  await button('Schedule post').click()
  await page.waitForURL('**/scheduled')
  await page.getByText('A browser scheduled fixture #future', { exact: true }).waitFor()
  await button('Edit').click()
  await page.getByLabel('Post text').fill('An edited browser schedule #future')
  await button('Save schedule').click()
  await page.getByText('An edited browser schedule #future', { exact: true }).waitFor()
  await shot('scheduled-posts')
  await button('Publish now').click()
  await page.getByText('Make room for your next idea').waitFor()
  // Private feedback, admin filtering and status change.
  await go('feedback')
  await page.waitForURL('**/settings/feedback')
  await page.getByLabel('Title', { exact: true }).fill('Browser feedback fixture')
  await page
    .getByLabel('Details', { exact: true })
    .fill('A useful suggestion sent from the browser test.')
  await button('Send feedback').click()
  await page.getByText('Thank you! Your feedback is under review.').waitFor()
  await go('admin/feedback')
  await page.getByRole('heading', { name: 'Browser feedback fixture' }).waitFor()
  await page.getByLabel('Status for Browser feedback fixture').selectOption('Planned')
  await page.getByLabel('Filter status').selectOption('Planned')
  await page.getByRole('heading', { name: 'Browser feedback fixture' }).waitFor()
  await shot('admin-feedback-12')
  // Domain rules and moderation queue: approval publishes the original record.
  await go('admin/domains')
  await button('Add domain').click()
  await page.getByLabel('Domain', { exact: true }).fill('approved.example')
  await button('Save rule').click()
  await page.getByText('approved.example', { exact: true }).waitFor()
  await go('home')
  await button('Create post').click()
  await page.getByLabel('Post text').fill('A browser review fixture https://unapproved.example/path')
  await button('Publish post').click()
  await page.waitForURL('**/pending')
  await page
    .getByText('A browser review fixture https://unapproved.example/path', { exact: true })
    .waitFor()
  await go('admin/queue')
  await page.getByText('Unapproved domain: unapproved.example', { exact: true }).waitFor()
  await page
    .getByLabel('Review reason (visible to the author)')
    .fill('Reviewed destination for the test.')
  await shot('admin-moderation-12')
  await button('Approve post').click()
  await page.getByText('No matching records.', { exact: true }).waitFor()
  // Update-log CRUD with a direct feature link.
  await go('admin/whats-new')
  await button('Add update').click()
  await page.getByLabel('Version', { exact: true }).fill('1.2.1')
  await page.getByLabel('Title', { exact: true }).fill('Browser update log fixture')
  await page.getByLabel('Change text 1').fill('A new feature tested from the browser.')
  await page.getByLabel('Internal page link (optional)').fill('/discover')
  await button('Save update').click()
  await page.getByText(/v1.2.1 · Browser update log fixture/).waitFor()
  await go('whats-new')
  await page.getByRole('heading', { name: 'Browser update log fixture' }).waitFor()
  await shot('whats-new-12')
  // The narrow member viewport also exercises deactivation and reactivation.
  await member.goto(base + 'settings/account')
  await button('Deactivate account', member).click()
  await member.getByLabel('Type DEACTIVATE to confirm').fill('DEACTIVATE')
  await member
    .getByRole('dialog')
    .getByRole('button', { name: 'Deactivate account', exact: true })
    .click()
  await member.getByRole('heading', { name: 'Account deactivated', exact: true }).waitFor()
  assert.equal(
    (await pg.query('select count(*) n from public.profiles where id=$1', [otherId])).rows[0].n,
    1,
  )
  await member.screenshot({ path: '.tmp/deactivated-12.png', fullPage: true })
  await button('Reactivate account', member).click()
  await member.getByRole('heading', { name: 'Account', exact: true }).waitFor()
  for (const path of [
    'scheduled',
    'pending',
    'feedback',
    'whats-new',
    'discover',
    'settings/account',
    'settings/profile',
    'settings/security',
    'admin/security',
    'admin/automod',
  ]) {
    await go(path)
    await page.locator('main .panel').first().waitFor()
    for (const width of [1320, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Overflow on ' + path + ' at ' + width,
      )
    }
  }
  await page.setViewportSize({ width: 1320, height: 870 })
  await go('discover')
  await page.locator('.post-feed .post').first().waitFor()
  await shot('discover-cards')
  console.log(
    'Browser features: QR, account setup, scheduling, settings feedback, domains, moderation, local update-log CRUD, deactivation and mobile layouts passed.',
  )
}
