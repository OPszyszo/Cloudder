import assert from 'node:assert/strict'

export async function adminMessageChecks({ page, member, pg, uid, otherId, base, shot }) {
  const go = (path) => page.goto(base + path)
  const original = Number((await pg.query('select count(*) n from private.admin_messages')).rows[0].n)
  await go('admin/users?user=another_member')
  await page.getByRole('link', { name: 'Send notification', exact: true }).click()
  await page.getByRole('heading', { name: 'System Notifications', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Choose @another_member', exact: true }).click()
  await page.getByLabel('Notification title').fill('A personal system notice')
  const body = 'Hello! This is a private message. <script>window.badMessage = true</script>'
  await page.getByLabel('Message', { exact: true }).fill(body)
  await page.getByRole('button', { name: 'Review notification', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Review system notification', exact: true })
  await review.getByText('@another_member', { exact: true }).waitFor()
  assert.equal(
    Number((await pg.query('select count(*) n from private.admin_messages')).rows[0].n),
    original,
    'Preview must not send',
  )
  await review.getByRole('button', { name: 'Send notification', exact: true }).click()
  await page.getByText('Notification sent to 1 account.', { exact: true }).waitFor()
  const delivered = (
    await pg.query(
      "select n.id,n.recipient from public.notifications n join private.admin_messages m on m.id=n.admin_message_id where m.title='A personal system notice'",
    )
  ).rows
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].recipient, otherId)
  await member.goto(base + 'notifications')
  await member.getByRole('link').filter({ hasText: 'A personal system notice' }).click()
  const message = member.getByRole('dialog', { name: 'System notification', exact: true })
  await message.getByRole('heading', { name: 'A personal system notice', exact: true }).waitFor()
  await message.getByText(body, { exact: true }).waitFor()
  assert.equal(await message.locator('script').count(), 0)
  assert.equal(await member.evaluate(() => window.badMessage), undefined)
  assert(new URL(member.url()).pathname.endsWith('/notifications'))
  await member.screenshot({ path: '.tmp/custom-system-message.png', fullPage: true })
  await message.getByRole('button', { name: 'Got it', exact: true }).click()
  await go('notifications?message=' + delivered[0].id)
  await page.getByRole('dialog').getByText('This message is unavailable.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Close message', exact: true }).click()
  await go('admin/notifications')
  await page.getByRole('radio', { name: 'All users', exact: true }).check()
  await page.getByLabel('Notification title').fill('A community announcement')
  await page.getByLabel('Message', { exact: true }).fill('This message goes to every active account.')
  await page.getByRole('button', { name: 'Review notification', exact: true }).click()
  await page.getByRole('dialog').getByText('All active Cloudder users', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
  assert.equal(
    Number((await pg.query('select count(*) n from private.admin_messages')).rows[0].n),
    original + 1,
  )
  await page.getByRole('button', { name: 'Review notification', exact: true }).click()
  const total = Number(
    (
      await pg.query(
        'select count(*) n from public.profiles where not deleting and deactivated_at is null and not private.ban_active(banned,ban_until)',
      )
    ).rows[0].n,
  )
  await page.getByRole('button', { name: 'Send to all users', exact: true }).click()
  await page.getByText('Notification sent to ' + total + ' accounts.', { exact: true }).waitFor()
  assert.equal(
    Number(
      (
        await pg.query(
          "select count(*) n from public.notifications n join private.admin_messages m on m.id=n.admin_message_id where m.title='A community announcement'",
        )
      ).rows[0].n,
    ),
    total,
  )
  await page.getByRole('heading', { name: 'A community announcement', exact: true }).waitFor()
  await shot('admin-system-messages')
  for (const width of [1320, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'System message editor overflows at ' + width,
    )
  }
  await member.goto(base + 'notifications')
  await member.getByRole('link').filter({ hasText: 'A community announcement' }).click()
  await member
    .getByRole('dialog')
    .getByText('This message goes to every active account.', { exact: true })
    .waitFor()
  await member.getByRole('button', { name: 'Got it', exact: true }).click()
  console.log(
    'Custom system notifications: single/all delivery, review, recipient privacy, safe text, history and mobile layout passed.',
  )
}
