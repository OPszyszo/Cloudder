import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { database } from './database.mjs'
const source = new URL(
  existsSync(new URL('../github/package.json', import.meta.url)) ? '../github/' : '../',
  import.meta.url,
)
const { socialURL, characterCount } = await import(new URL('src/utils/profile.js', source))
const { dateBounds } = await import(new URL('src/utils/dates.js', source))

for (const [platform, urls] of Object.entries({
  youtube: [
    'https://youtube.com/@channel',
    'http://www.youtube.com/c/test',
    'https://m.youtube.com/',
    'https://youtu.be/test',
  ],
  twitch: ['https://twitch.tv/channel', 'https://www.twitch.tv/channel'],
}))
  for (const url of urls) assert(socialURL(url, platform))
const invalidURLs = [
  'javascript:alert(1)',
  'data:text/html,test',
  'ftp://youtube.com/',
  'https://youtube.com.fake-site.com/',
  'https://notyoutube.com/',
  'https://youtube.com@evil.example/',
  'https://evil@youtube.com/',
  'https://youtube.com:81/',
  'https://youtube.com./',
  'https://youtube.com\\@evil.example',
  'https://%79outube.com/',
  'https://youtube.com/%xx',
  'https://youtube.com/white space',
  'youtube.com/channel',
  'https:///youtube.com/',
  'https://twitch.tv/channel',
]
for (const url of invalidURLs) assert.throws(() => socialURL(url, 'youtube'), undefined, url)
assert.equal(characterCount('🌤️Hello'), 7)
const originalTZ = process.env.TZ
for (const [tz, date, hours] of [
  ['America/New_York', '2027-03-14', 23],
  ['America/New_York', '2027-11-07', 25],
  ['Asia/Kolkata', '2027-01-01', 24],
]) {
  process.env.TZ = tz
  const bounds = dateBounds(date)
  assert.equal((new Date(bounds.date_until) - new Date(bounds.date_from)) / 3600000, hours)
}
if (originalTZ === undefined) delete process.env.TZ
else process.env.TZ = originalTZ
assert.throws(() => dateBounds('2027-02-30'))
assert.throws(() => dateBounds('2027-05-02', '2027-05-01'))

const pg = await database()
const users = []
async function scalar(sql, args = []) {
  return (await pg.query(sql, args)).rows[0]?.value
}
async function call(who, kind, payload, read = false) {
  return pg.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: who.id, session_id: who.session }),
    ])
    await tx.exec('set local role authenticated')
    return (
      await tx.query('select public.' + (read ? 'read_data' : 'perform_action') + '($1,$2) value', [
        kind,
        payload || {},
      ])
    ).rows[0].value
  })
}
const read = (who, section, filters) => call(who, section, filters, true)
const post = (who, body, extra = {}) =>
  call(who, 'post', { body, category: 'General', comments_mode: 'everyone', ...extra })
async function denied(who, kind, payload, expression = /./) {
  await assert.rejects(
    call(who, kind, payload).then((value) => {
      if (value?.error) throw Error(value.error)
    }),
    expression,
  )
}
try {
  for (const name of ['alice115', 'bob115', 'carol115', 'dave115', 'eve115', 'frank115']) {
    const user = { id: randomUUID(), session: randomUUID(), name }
    await pg.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [
      user.id,
      { username: name },
    ])
    await pg.query('insert into auth.sessions values($1,$2)', [user.session, user.id])
    users.push(user)
  }
  const [a, b, c, d, e, f] = users
  const profile = {
    username: a.name,
    display_name: 'Alice',
    bio: 'A note. '.repeat(63).slice(0, 500),
    profile_status: '🌤'.repeat(25),
    youtube_url: 'https://youtu.be/test',
    twitch_url: 'https://twitch.tv/cloudder',
  }
  await call(a, 'profile', profile)
  assert.equal((await read(b, 'profile', { username: a.name })).profile_status, profile.profile_status)
  await denied(a, 'profile', { ...profile, profile_status: '🌤'.repeat(26) }, /check constraint/)
  await denied(a, 'profile', { ...profile, bio: 'hello '.repeat(84) }, /check constraint/)
  for (const youtube_url of invalidURLs)
    await denied(a, 'profile', { ...profile, youtube_url }, /valid YouTube/)
  await call(a, 'privacy', { enabled: true })
  const hidden = await read(b, 'profile', { username: a.name })
  assert.equal(hidden.bio, '')
  assert.equal(hidden.profile_status, undefined)
  assert.equal(hidden.youtube_url, undefined)
  await call(a, 'privacy', { enabled: false })
  await call(a, 'profile', { ...profile, profile_status: '', bio: '', youtube_url: '', twitch_url: '' })
  assert.equal((await read(b, 'profile', { username: a.name })).profile_status, '')
  await pg.exec('delete from private.activity')

  const p = (await post(a, 'Collaborative original')).id
  for (const user of [b, c, d]) await call(a, 'invite_collaborator', { id: p, user_id: user.id })
  await call(a, 'invite_collaborator', { id: p, user_id: b.id })
  assert.equal(
    await scalar(
      'select count(*)::int value from public.notifications where post_id=$1 and recipient=$2',
      [p, b.id],
    ),
    1,
  )
  await denied(a, 'invite_collaborator', { id: p, user_id: e.id }, /three collaborators/)
  await denied(a, 'invite_collaborator', { id: p, user_id: a.id }, /another collaborator/)
  await denied(e, 'accept_collaboration', { id: p, user_id: b.id }, /Invitation unavailable/)
  await call(b, 'accept_collaboration', { id: p })
  await call(b, 'accept_collaboration', { id: p })
  assert.equal((await read(a, 'post', { post: p })).collaborators.length, 1)
  assert.equal(
    (await read(e, 'profile_posts', { username: b.name })).filter((v) => v.id === p).length,
    1,
  )
  await denied(
    b,
    'edit',
    { id: p, body: 'Unauthorized edit', category: 'General', comments_mode: 'everyone' },
    /unavailable/,
  )
  await denied(b, 'remove_collaborator', { id: p, user_id: c.id }, /original author/)
  await call(c, 'decline_collaboration', { id: p })
  await call(c, 'decline_collaboration', { id: p })
  assert.equal(
    await scalar(
      "select count(*)::int value from public.notifications where post_id=$1 and actor=$2 and details like 'declined%'",
      [p, c.id],
    ),
    1,
  )
  await call(a, 'invite_collaborator', { id: p, user_id: e.id })
  await call(a, 'remove_collaborator', { id: p, user_id: b.id })
  assert(!(await read(e, 'profile_posts', { username: b.name })).some((v) => v.id === p))
  await call(d, 'accept_collaboration', { id: p })
  await call(d, 'leave_collaboration', { id: p })
  assert(!(await read(e, 'profile_posts', { username: d.name })).some((v) => v.id === p))
  await call(e, 'accept_collaboration', { id: p })
  await call(a, 'privacy', { enabled: true })
  assert(!(await read(f, 'profile_posts', { username: e.name })).some((v) => v.id === p))
  await call(e, 'leave_collaboration', { id: p })
  assert.equal(
    await scalar('select status value from public.post_collaborators where post_id=$1 and user_id=$2', [
      p,
      e.id,
    ]),
    'removed',
  )
  await call(a, 'privacy', { enabled: false })
  await call(a, 'invite_collaborator', { id: p, user_id: e.id })
  await call(e, 'accept_collaboration', { id: p })
  await call(a, 'block', { id: e.id })
  assert.equal(
    await scalar('select status value from public.post_collaborators where post_id=$1 and user_id=$2', [
      p,
      e.id,
    ]),
    'removed',
  )
  await denied(a, 'invite_collaborator', { id: p, user_id: e.id }, /another collaborator/)
  await call(a, 'unblock', { id: e.id })
  await call(f, 'privacy', { enabled: true })
  await denied(a, 'invite_collaborator', { id: p, user_id: f.id }, /view one another/)
  await pg.query('insert into public.follows(follower,following) values($1,$2)', [a.id, f.id])
  await call(a, 'invite_collaborator', { id: p, user_id: f.id })
  await call(f, 'accept_collaboration', { id: p })
  assert.equal((await read(a, 'post', { post: p })).collaborators.length, 1)
  await call(a, 'delete_post', { id: p })
  assert.equal(
    await scalar('select count(*)::int value from public.post_collaborators where post_id=$1', [p]),
    0,
  )
  const atomic = await post(a, 'Atomic post plus invitations', { collaborators: [b.id, c.id] })
  assert.equal(
    await scalar('select count(*)::int value from public.post_collaborators where post_id=$1', [
      atomic.id,
    ]),
    2,
  )
  const countBefore = await scalar('select count(*)::int value from public.posts')
  await denied(
    a,
    'post',
    {
      body: 'Must roll back completely',
      category: 'Art',
      comments_mode: 'everyone',
      collaborators: [a.id],
    },
    /another collaborator/,
  )
  assert.equal(await scalar('select count(*)::int value from public.posts'), countBefore)
  await pg.exec('delete from private.activity')

  const thread = (await post(a, 'Threaded conversation')).id
  await call(b, 'comment', { id: thread, body: 'The parent comment' })
  const root = await scalar('select id value from public.comments where post_id=$1', [thread])
  await call(c, 'comment', { id: thread, parent_comment_id: root, body: 'The first reply' })
  const reply = await scalar('select id value from public.comments where parent_comment_id=$1', [root])
  assert.equal(
    await scalar(
      'select count(*)::int value from public.notifications where comment_id=$1 and recipient=$2',
      [reply, b.id],
    ),
    1,
  )
  assert.equal(
    await scalar(
      'select count(*)::int value from public.notifications where comment_id=$1 and recipient=$2',
      [reply, a.id],
    ),
    0,
  )
  assert.equal((await read(a, 'comments', { post: thread })).length, 1)
  assert.equal((await read(a, 'comments', { post: thread }))[0].reply_count, 1)
  assert.equal((await read(a, 'replies', { post: thread, parent: root }))[0].id, reply)
  await call(c, 'comment', { id: thread, parent_comment_id: root, body: 'A mention for @bob115' })
  const mentionedReply = await scalar(
    "select id value from public.comments where body='A mention for @bob115'",
  )
  assert.equal(
    await scalar(
      'select count(*)::int value from public.notifications where comment_id=$1 and recipient=$2',
      [mentionedReply, b.id],
    ),
    1,
  )
  await call(c, 'delete_comment', { id: mentionedReply })
  await denied(
    c,
    'comment',
    { id: thread, parent_comment_id: reply, body: 'Nested reply should fail' },
    /Parent comment/,
  )
  await denied(b, 'edit_comment', { id: reply, body: 'Stealing a reply' }, /unavailable/)
  await call(c, 'edit_comment', { id: reply, body: 'The edited reply' })
  assert.equal(
    await scalar('select body value from public.comments where id=$1', [reply]),
    'The edited reply',
  )
  await denied(c, 'edit_comment', { id: reply, body: 'https://unapproved.example/' }, /approved links/)
  await pg.exec("update private.moderation set blocked_terms=array['forbidden115']")
  await denied(
    c,
    'comment',
    { id: thread, parent_comment_id: root, body: 'forbidden115' },
    /word filter/,
  )
  await pg.exec("update private.moderation set blocked_terms='{}'")
  const otherPost = (await post(a, 'Other thread')).id
  await denied(
    c,
    'comment',
    { id: otherPost, parent_comment_id: root, body: 'Wrong post reply' },
    /Parent comment/,
  )
  await call(c, 'block', { id: b.id })
  assert.deepEqual(await read(c, 'replies', { post: thread, parent: root }), [])
  await denied(
    c,
    'comment',
    { id: thread, parent_comment_id: root, body: 'Blocked parent reply' },
    /Parent comment/,
  )
  await call(c, 'unblock', { id: b.id })
  await pg.query("update public.posts set comments_mode='off' where id=$1", [thread])
  await denied(
    c,
    'comment',
    { id: thread, parent_comment_id: root, body: 'Restricted reply' },
    /restricted/,
  )
  await pg.query("update public.posts set comments_mode='everyone' where id=$1", [thread])
  await pg.query('update public.notification_preferences set comments=false where user_id=$1', [b.id])
  await call(c, 'comment', { id: thread, parent_comment_id: root, body: 'Reply with notices disabled' })
  assert.equal(
    await scalar(
      "select count(*)::int value from public.notifications n join public.comments c on c.id=n.comment_id where c.body='Reply with notices disabled' and n.recipient=$1",
      [b.id],
    ),
    0,
  )
  await pg.query('delete from public.comments where body=$1', ['Reply with notices disabled'])
  await pg.query('update public.notification_preferences set comments=true where user_id=$1', [b.id])
  for (let i = 0; i < 14; i++)
    await pg.query(
      'insert into public.comments(post_id,author,body,parent_comment_id) values($1,$2,$3,$4)',
      [thread, c.id, 'Paged reply ' + i, root],
    )
  assert.equal((await read(a, 'replies', { post: thread, parent: root })).length, 13)
  assert.equal((await read(a, 'replies', { post: thread, parent: root, page: 1 })).length, 3)
  await pg.query("delete from public.comments where post_id=$1 and body like 'Paged reply %'", [thread])
  await call(a, 'delete_comment', { id: reply })
  assert.deepEqual(await read(a, 'replies', { post: thread, parent: root }), [])
  await call(b, 'comment', { id: thread, parent_comment_id: root, body: 'My own reply' })
  assert.equal(
    await scalar(
      "select count(*)::int value from public.notifications n join public.comments c on c.id=n.comment_id where c.body='My own reply' and n.recipient=$1",
      [b.id],
    ),
    0,
  )
  await call(b, 'delete_comment', { id: root })
  assert.equal(
    await scalar('select count(*)::int value from public.comments where post_id=$1', [thread]),
    0,
  )
  await denied(
    c,
    'comment',
    { id: thread, parent_comment_id: root, body: 'Deleted parent reply' },
    /Parent comment/,
  )
  await pg.exec('delete from private.activity')

  const datePost = (await post(a, 'Date boundary fixture')).id
  await pg.query("update public.posts set created_at='2027-03-14T05:00:00Z' where id=$1", [datePost])
  const filters = {
    q: 'Date boundary',
    date_from: '2027-03-14T05:00:00.000Z',
    date_until: '2027-03-15T04:00:00.000Z',
  }
  assert.equal((await read(b, 'search', filters)).length, 1)
  assert.equal((await read(b, 'search', { ...filters, category: 'Art' })).length, 0)
  assert.equal((await read(b, 'search', { ...filters, page: 1 })).length, 0)
  assert.equal(
    (
      await read(b, 'search', {
        ...filters,
        date_from: filters.date_until,
        date_until: '2027-03-16T04:00:00Z',
      })
    ).length,
    0,
  )
  await assert.rejects(read(b, 'search', { ...filters, date_until: filters.date_from }), /end date/)
  await call(a, 'privacy', { enabled: true })
  assert.equal((await read(b, 'search', filters)).length, 0)
  await call(a, 'privacy', { enabled: false })
  for (let i = 0; i < 14; i++)
    await pg.query(
      "insert into public.posts(author,body,created_at) values($1,$2,'2027-03-14T08:00:00Z')",
      [a.id, 'Paged date ' + i],
    )
  assert.equal((await read(b, 'search', { ...filters, q: 'Paged date' })).length, 13)
  assert.equal((await read(b, 'search', { ...filters, q: 'Paged date', page: 1 })).length, 2)
  // New relation denies direct writes; service-only media lookup stays inaccessible.
  await assert.rejects(
    pg.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({ sub: b.id, session_id: b.session }),
      ])
      await tx.exec('set local role authenticated')
      await tx.query('insert into public.post_collaborators(post_id,user_id) values($1,$2)', [
        datePost,
        b.id,
      ])
    }),
    /permission denied/,
  )
  assert.equal(
    await scalar(
      "select has_function_privilege('authenticated','public.completed_upload(uuid,text,text)','EXECUTE') value",
    ),
    false,
  )
  assert.equal(
    await scalar(
      "select has_function_privilege('authenticated','private.perform_action_115_base(text,jsonb)','EXECUTE') value",
    ),
    false,
  )
  const locks = readFileSync(
    'supabase/migrations/20270101011051_profile_collaborations_replies_115.sql',
    'utf8',
  )
  assert(locks.includes('where id=new.post_id for update'))
  console.log(
    'v1.1.5: profile/URL validation, privacy, collaboration lifecycle/limits/ownership, reply nesting/moderation/notifications, DST/date queries and pagination passed.',
  )
} finally {
  await pg.close()
}
