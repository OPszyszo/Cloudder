import { useState } from 'react'
import { Laptop, LogOut, X } from 'lucide-react'
import { useApp, useTask } from '../hooks/useData'
import { useRead } from '../hooks/usePage'
import { action, signOut } from '../services/api'
import { Field, Submit, ErrorText, Result } from './Base'
import { stamp } from '../utils/dates'

export function HiddenWords() {
  const query = useRead('hidden_words'),
    task = useTask(),
    { refreshHiddenWords } = useApp()
  const refresh = () => {
    query.refresh()
    refreshHiddenWords()
  }
  return (
    <section className="stack">
      <h3>Hidden Words</h3>
      <p>Filter words and phrases for your account. Original posts and comments stay unchanged.</p>
      <Result query={query}>
        {(data) => (
          <>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget,
                  values = new FormData(form)
                task.run(async () => {
                  await action('hidden_word_add', Object.fromEntries(values))
                  form.reset()
                  refresh()
                })
              }}
            >
              <Field label="Word or phrase" name="phrase" required maxLength={80} />
              <Field label="Duration">
                <select name="duration">
                  <option value="permanent">Until removed</option>
                  <option value="day">24 hours</option>
                </select>
              </Field>
              <Submit busy={task.busy}>Add hidden word</Submit>
            </form>
            <div className="row wrap">
              {data.words.map((word) => (
                <button
                  className="outline"
                  disabled={task.busy}
                  key={word.phrase}
                  aria-label={'Remove hidden word ' + word.phrase}
                  onClick={() =>
                    task.run(async () => {
                      await action('hidden_word_remove', { phrase: word.phrase })
                      refresh()
                    })
                  }
                >
                  {word.phrase}
                  <X size={14} />
                </button>
              ))}
            </div>
            {!data.words.length && <small>No hidden words.</small>}
            <form
              className="stack"
              key={JSON.stringify(data.preferences)}
              onSubmit={(event) => {
                event.preventDefault()
                const values = new FormData(event.currentTarget)
                task.run(async () => {
                  await action('content_preferences', {
                    mode: values.get('mode'),
                    posts: values.has('posts'),
                    comments: values.has('comments'),
                    notifications: values.has('notifications'),
                  })
                  refresh()
                })
              }}
            >
              <Field label="Matching content">
                <select name="mode" defaultValue={data.preferences.mode || 'replace'}>
                  <option value="replace">Replace with Hidden content</option>
                  <option value="hide">Hide matching posts and comments</option>
                </select>
              </Field>
              {['posts', 'comments', 'notifications'].map((type) => (
                <label className="check capital" key={type}>
                  <input
                    type="checkbox"
                    name={type}
                    defaultChecked={data.preferences[type] ?? type !== 'notifications'}
                  />
                  {type}
                </label>
              ))}
              <Submit busy={task.busy}>Save content filters</Submit>
            </form>
          </>
        )}
      </Result>
      <ErrorText text={task.error} />
    </section>
  )
}
export function ActiveSessions() {
  const query = useRead('sessions'),
    task = useTask(),
    { notify } = useApp()
  async function revoke(session) {
    const count = Number(session.session_count || 1)
    if (
      !confirm(
        session.legacy && count > 1
          ? 'Log out of all ' +
              count +
              ' earlier sign-ins in this group? This can include multiple devices.'
          : session.current
            ? 'Log out of this device?'
            : 'Log out of this device and revoke its access?',
      )
    )
      return
    const result = await action('revoke_session', { id: session.id })
    query.refresh()
    if (session.current || result.ends_current) await signOut()
    else notify('Device access revoked.')
  }
  return (
    <section className="stack">
      <h3>Active Sessions</h3>
      <p>Each installation appears once. Online means active within the last five minutes.</p>
      <Result query={query}>
        {(sessions) => (
          <>
            {sessions.map((session) => (
              <div className="session-row" key={session.id}>
                <Laptop size={20} />
                <div>
                  <strong>
                    {session.legacy && session.session_count > 1
                      ? 'Earlier ' + session.platform + ' sign-ins'
                      : session.device_name}
                  </strong>
                  <small>
                    {session.platform} · {session.app_type}
                  </small>
                  {session.session_count > 1 && (
                    <small>
                      {session.session_count} sign-ins ·{' '}
                      {session.legacy
                        ? 'Grouped by app and device label; may include multiple devices'
                        : 'One installation'}
                    </small>
                  )}
                  <small>
                    {session.last_seen && Date.now() - Date.parse(session.last_seen) < 300000
                      ? 'Online'
                      : session.last_seen
                        ? 'Last seen ' + stamp(session.last_seen)
                        : 'Last activity unavailable'}
                    {session.current ? ' · This device' : ''}
                  </small>
                </div>
                <button
                  className="outline"
                  disabled={task.busy}
                  onClick={() => task.run(() => revoke(session))}
                >
                  <LogOut size={16} />
                  Log out
                </button>
              </div>
            ))}
            {!sessions.some((session) => !session.current) && <p>No other active devices.</p>}
            <button
              className="outline"
              disabled={task.busy || !sessions.some((session) => !session.current)}
              onClick={() =>
                task.run(async () => {
                  if (!confirm('Log out all other devices and revoke their access?')) return
                  await action('revoke_other_sessions')
                  query.refresh()
                  notify('Other device access revoked.')
                })
              }
            >
              Log out all other devices
            </button>
            <button onClick={query.refresh} disabled={task.busy}>
              Refresh devices
            </button>
          </>
        )}
      </Result>
      <ErrorText text={task.error} />
    </section>
  )
}
