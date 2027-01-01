import assert from 'node:assert/strict'
import { webRoot } from './web.mjs'

export async function update115Checks({ page, member, pg, uid, otherId, base, shot }) {
  const go = (path) => page.goto(base + path)
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
  await pg.exec('delete from private.activity')
  await pg.exec("update private.moderation set blocked_terms='{}',posts_hour=120")
  await pg.query(
    'update public.notification_preferences set enabled=true,in_app=true,account=true,comments=true where user_id in($1,$2)',
    [uid, otherId],
  )
  await page.setViewportSize({ width: 1320, height: 900 })
  await go('settings/profile')
  await page.getByLabel('Profile status', { exact: false }).fill('Building with friends 🌤')
  await page
    .getByLabel('Bio', { exact: true })
    .fill('A little more about me, saved in the existing profile.')
  await page.getByLabel('YouTube URL', { exact: true }).fill('https://youtube.com.fake-site.com/channel')
  await button('Save changes').click()
  await page.getByRole('alert').filter({ hasText: 'valid YouTube' }).waitFor()
  await page.getByLabel('YouTube URL', { exact: true }).fill('https://www.youtube.com/@cloudder')
  await page.getByLabel('Twitch URL', { exact: true }).fill('https://twitch.tv/cloudder')
  await button('Save changes').click()
  await page.getByText('Profile updated.', { exact: true }).waitFor()
  await go('@localtester')
  await page.getByText('Building with friends 🌤', { exact: true }).waitFor()
  assert.equal(await page.locator('.profile-socials a').count(), 2)
  assert.equal(
    await page.getByRole('link', { name: 'YouTube', exact: true }).getAttribute('rel'),
    'noopener noreferrer',
  )
  await shot('v115-profile')

  await button('Create post').click()
  await page.getByLabel('Post text').fill('Collaboration from the browser 115')
  await button('Add collaborators').click()
  await page.getByLabel('Find collaborators').fill('another_member')
  await page.locator('.collaborator-picker').getByRole('button', { name: 'Add', exact: true }).click()
  await button('Publish post').click()
  await page.waitForURL('**/post/**')
  const path = new URL(page.url()).pathname.slice(1),
    postId = path.split('/')[1]
  await member.goto(base + 'notifications')
  await button('Accept collaboration', member).click()
  await member.getByRole('region', { name: 'Collaboration invitations' }).waitFor({ state: 'hidden' })
  await page.reload()
  await page.locator('.collaborator-byline').getByRole('link', { name: '@another_member' }).waitFor()
  await member.goto(base + '@another_member')
  await member.getByText('Collaboration from the browser 115', { exact: true }).waitFor()
  assert.equal(
    (await pg.query('select count(*)::int n from public.posts where id=$1', [postId])).rows[0].n,
    1,
  )
  await shot('v115-collaboration')
  await button('Post options').click()
  await button('Add collaborators').click()
  await button('Remove', page.getByRole('dialog', { name: 'Post collaborators' })).click()
  await page.getByText('No collaborators yet.', { exact: true }).waitFor()
  await button('Close').click()
  await member.goto(base + '@another_member')
  await member
    .getByText('Collaboration from the browser 115', { exact: true })
    .waitFor({ state: 'hidden' })
  await button('Post options').click()
  await button('Add collaborators').click()
  await page.getByLabel('Find collaborators').fill('another_member')
  await button('Invite', page.getByRole('dialog')).click()
  await page.getByText('Invitation pending', { exact: true }).waitFor()
  await button('Close').click()
  await member.goto(base + 'notifications')
  await button('Decline collaboration', member).click()
  await member.getByRole('region', { name: 'Collaboration invitations' }).waitFor({ state: 'hidden' })

  await go(path)
  await page.getByLabel('Comment', { exact: true }).fill('A parent for browser replies')
  await button('Send comment').click()
  await page.getByText('A parent for browser replies', { exact: true }).waitFor()
  await member.goto(base + path)
  await button('Reply', member).click()
  await member.getByLabel('Reply text', { exact: true }).fill('A browser child reply')
  await button('Send reply', member).click()
  await member.getByText('A browser child reply', { exact: true }).waitFor()
  assert.equal(
    await member.locator('.reply-thread').getByRole('button', { name: 'Reply', exact: true }).count(),
    0,
  )
  await button('Edit reply', member).click()
  await member.getByLabel('Edited comment text').fill('An edited browser child reply')
  await button('Save comment', member).click()
  await member.getByText('An edited browser child reply', { exact: true }).waitFor()
  await go(path)
  await button('View replies (1)').click()
  await page.getByText('An edited browser child reply', { exact: true }).waitFor()
  await shot('v115-replies')
  let reads = 0
  const countReplies = (request) => {
    if (request.url().endsWith('/rpc/read_data') && request.postData()?.includes('"section":"replies"'))
      reads++
  }
  page.on('request', countReplies)
  await button('Hide replies').click()
  await button('View replies (1)').click()
  await page.getByText('An edited browser child reply', { exact: true }).waitFor()
  assert.equal(reads, 0, 'Collapsing and expanding uses the loaded reply page')
  page.off('request', countReplies)
  member.on('dialog', (dialog) => dialog.accept())
  await button('Delete reply', member).click()
  await member.getByText('An edited browser child reply', { exact: true }).waitFor({ state: 'hidden' })

  // Date-only searches retain bounded pagination and compose with keyword/category.
  const when = await page.evaluate(() => new Date(2027, 0, 1, 12).toISOString())
  for (let i = 0; i < 14; i++)
    await pg.query('insert into public.posts(author,body,created_at) values($1,$2,$3)', [
      uid,
      'Browser date fixture115 ' + i,
      when,
    ])
  await go('search?q=Browser%20date%20fixture115')
  await page.getByLabel('Date filter').selectOption('date')
  await page.getByLabel('On date').fill('2027-01-01')
  await page.locator('.post').first().waitFor()
  assert.equal(await page.locator('.post').count(), 12)
  await button('Next').click()
  await page.getByText('Page 2', { exact: true }).waitFor()
  assert.equal(await page.locator('.post').count(), 2)
  await page.getByLabel('Date filter').selectOption('range')
  await page.getByLabel('To date').fill('2026-12-31')
  await page.getByRole('alert').filter({ hasText: 'end date' }).waitFor()
  await page.getByLabel('To date').fill('2027-01-02')
  await page.locator('.post').first().waitFor()
  await shot('v115-date-search')
  await button('Clear dates').click()
  await page.locator('.post').first().waitFor()

  // Hold the first transfer to cancel it; fail the second; retry the same image.
  let attempt = 0,
    held,
    release
  const endpoint = 'https://local-test.supabase.co/functions/v1/account'
  await page.route(endpoint, async (route) => {
    if (!route.request().headers()['content-type']?.includes('multipart/form-data'))
      return route.fallback()
    attempt++
    if (attempt === 1) {
      held = route
      await new Promise((resolve) => {
        release = resolve
      })
      return route.abort().catch(() => {})
    }
    if (attempt === 2)
      return route.fulfill({
        status: 503,
        json: { error: 'Temporary upload interruption.' },
        headers: { 'access-control-allow-origin': '*' },
      })
    return route.fallback()
  })
  await button('Create post').click()
  await page.getByLabel('Post text').fill('Upload retry from browser115')
  await page.locator('dialog input[type=file]').setInputFiles(webRoot + '/public/cloud.png')
  await button('Cancel upload 1').waitFor()
  assert.equal(await button('Publish post').isDisabled(), true)
  await button('Cancel upload 1').click()
  await button('Retry image 1').waitFor()
  assert(held)
  release()
  await button('Retry image 1').click()
  await page.getByText('Temporary upload interruption.', { exact: true }).waitFor()
  assert.equal(await button('Publish post').isDisabled(), true)
  await button('Retry image 1').click()
  await page.getByText('Image 1 · Completed', { exact: true }).waitFor()
  assert.equal(await page.getByRole('progressbar').getAttribute('value'), '100')
  await shot('v115-image-upload')
  await button('Publish post').click()
  await page.waitForURL('**/post/**')
  await page.unroute(endpoint)
  assert.equal(
    (
      await pg.query(
        "select count(*)::int n from public.posts where body='Upload retry from browser115'",
      )
    ).rows[0].n,
    1,
  )
  assert.equal(attempt, 3)
  for (const route of ['settings/profile', 'search?q=Browser', '@localtester', path]) {
    await go(route)
    await page.locator('main').waitFor()
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'v115 overflow ' + route + ' at ' + width,
      )
    }
  }
  await page.setViewportSize({ width: 1320, height: 900 })
  await pg.exec('delete from private.activity')
  console.log(
    'Brave v1.1.5: profile editing, collaborator invitations/responses/removal, reply editing/deletion/cache, date pagination, cancelled/failed/retried uploads and 320px layouts passed.',
  )
}
