import { useEffect, useRef, useState } from 'react'
import { Bell, CheckCircle2, Megaphone, Send, Users, UserRound } from 'lucide-react'
import { action } from '../services/api'
import { useDelay, useTask } from '../hooks/useData'
import { useCursor, useRead } from '../hooks/usePage'
import { ErrorText, Field, Modal, Pager, Result, Submit } from './Base'
import { Person } from './People'
import { stamp } from '../utils/dates'

export default function AdminMessages() {
  const [audience, setAudience] = useState('one'),
    [search, setSearch] = useState(() => new URLSearchParams(location.search).get('user') || ''),
    [recipient, setRecipient] = useState(null),
    [title, setTitle] = useState(''),
    [body, setBody] = useState(''),
    [preview, setPreview] = useState(null),
    [progress, setProgress] = useState(null),
    task = useTask(),
    query = useDelay(search),
    people = useRead('admin_message_recipients', { q: audience === 'one' ? query : '' }),
    history = useCursor('admin_messages'),
    stopped = useRef(false)
  useEffect(
    () => () => {
      stopped.current = true
    },
    [],
  )
  function send(message, resume = false) {
    stopped.current = false
    task.run(async () => {
      let result = await action(resume ? 'admin_message_continue' : 'admin_message_send', message)
      setProgress(result)
      while (!result.complete && !stopped.current) {
        result = await action('admin_message_continue', { id: result.id })
        setProgress(result)
      }
      history.refresh()
      if (result.complete) {
        setPreview(null)
        if (!resume) {
          setTitle('')
          setBody('')
        }
      }
    })
  }
  return (
    <>
      <section className="panel cell stack admin-messages">
        <div className="row">
          <Megaphone />
          <h2>Send a system notification</h2>
        </div>
        <p>
          Send a custom message to Notifications. Device alerts follow each account’s notification
          settings.
        </p>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            if (audience === 'one' && !recipient) {
              task.setError('Choose a recipient from the search results.')
              return
            }
            task.setError('')
            setProgress(null)
            setPreview({
              id: crypto.randomUUID(),
              audience,
              recipient_id: audience === 'one' ? recipient.id : null,
              recipient_name: audience === 'one' ? recipient.username : null,
              title: title.trim(),
              body: body.trim(),
            })
          }}
        >
          <fieldset className="message-audience" disabled={task.busy}>
            <legend>Audience</legend>
            <label className="check">
              <input
                type="radio"
                name="audience"
                value="one"
                checked={audience === 'one'}
                onChange={() => setAudience('one')}
              />
              <UserRound size={17} />
              One user
            </label>
            <label className="check">
              <input
                type="radio"
                name="audience"
                value="all"
                checked={audience === 'all'}
                onChange={() => setAudience('all')}
              />
              <Users size={17} />
              All users
            </label>
          </fieldset>
          {audience === 'one' ? (
            <div className="stack recipient-picker">
              {recipient ? (
                <div className="row between wrap selected-recipient">
                  <Person user={recipient} />
                  <button
                    type="button"
                    className="outline"
                    disabled={task.busy}
                    onClick={() => setRecipient(null)}
                  >
                    Change recipient
                  </button>
                </div>
              ) : (
                <>
                  <Field
                    label="Find recipient"
                    type="search"
                    placeholder="Start typing a username or display name"
                    value={search}
                    maxLength={64}
                    disabled={task.busy}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  {search.trim().length >= 2 && (
                    <Result query={people}>
                      {(users) => (
                        <div className="recipient-results">
                          {users.map((user) => (
                            <div className="row between wrap" key={user.id}>
                              <Person user={user} />
                              <button
                                type="button"
                                className="outline"
                                disabled={task.busy}
                                onClick={() => setRecipient(user)}
                              >
                                Choose @{user.username}
                              </button>
                            </div>
                          ))}
                          {!users.length && <p>No active accounts match this search.</p>}
                        </div>
                      )}
                    </Result>
                  )}
                </>
              )}
            </div>
          ) : (
            <p className="message-audience-note">
              All currently active accounts, including administrators, will receive this message.
              Suspended, deactivated and deleting accounts are excluded.
            </p>
          )}
          <Field
            label="Notification title"
            name="title"
            maxLength={100}
            required
            pattern=".*\S.*"
            value={title}
            disabled={task.busy}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="A short, clear title"
          />
          <Field label="Message">
            <textarea
              aria-label="Message"
              name="body"
              maxLength={2000}
              required
              rows={6}
              value={body}
              disabled={task.busy}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Write your message to the community or the selected person."
            />
          </Field>
          <small>{body.length}/2000 characters · Sent as Cloudder team</small>
          <Submit
            busy={task.busy}
            disabled={task.busy || !title.trim() || !body.trim() || (audience === 'one' && !recipient)}
          >
            <Send size={17} />
            Review notification
          </Submit>
        </form>
        <ErrorText text={task.error} />
        {progress && (
          <p className={progress.complete ? 'success row' : 'row'} role="status">
            <CheckCircle2 size={18} />
            {progress.complete
              ? 'Notification sent to ' +
                progress.sent_count +
                ' account' +
                (progress.sent_count === 1 ? '.' : 's.')
              : progress.sent_count +
                ' notifications delivered. Resume the remaining recipients from history.'}
          </p>
        )}
      </section>
      <section className="stack">
        <div className="row between wrap">
          <h2>Sent notifications</h2>
          <button className="outline" disabled={task.busy} onClick={history.refresh}>
            Refresh history
          </button>
        </div>
        <Result query={history}>
          {() => (
            <div className="panel list">
              {history.items.map((message) => (
                <article className="cell stack message-history" key={message.id}>
                  <div className="row between wrap">
                    <small>{stamp(message.created_at)}</small>
                    <span className="state-pill">{message.completed_at ? 'Sent' : 'In progress'}</span>
                  </div>
                  <h3>{message.title}</h3>
                  <p className="body-text">{message.body}</p>
                  <small>
                    {message.audience === 'all'
                      ? 'All active users'
                      : message.recipient
                        ? '@' + message.recipient.username
                        : 'Deleted account'}{' '}
                    · {message.sent_count} delivered
                    {message.sender ? ' · By @' + message.sender.username : ''}
                  </small>
                  {message.can_resume && (
                    <button
                      className="outline"
                      disabled={task.busy}
                      onClick={() => send({ id: message.id }, true)}
                    >
                      Resume sending
                    </button>
                  )}
                </article>
              ))}
              {!history.items.length && (
                <div className="empty">
                  <Bell />
                  <h3>No system messages yet</h3>
                  <p>Your sent notifications will appear here.</p>
                </div>
              )}
              <Pager {...history.pager} />
            </div>
          )}
        </Result>
      </section>
      {preview && (
        <Modal
          title="Review system notification"
          close={() => {
            if (!task.busy) {
              setPreview(null)
              history.refresh()
            }
          }}
        >
          <div className="stack">
            <p>
              <strong>To:</strong>{' '}
              <span>
                {preview.audience === 'all' ? 'All active Cloudder users' : '@' + preview.recipient_name}
              </span>
            </p>
            <div className="system-message-preview stack">
              <span className="row accent">
                <Megaphone size={19} />
                Cloudder team
              </span>
              <h3>{preview.title}</h3>
              <p className="body-text">{preview.body}</p>
            </div>
            <p>
              This sends a real notification. If sending is interrupted, resume it from the history to
              avoid starting another message.
            </p>
            <ErrorText text={task.error} />
            {progress && <small role="status">{progress.sent_count} delivered</small>}
            <div className="row between wrap">
              <button className="outline" disabled={task.busy} onClick={() => setPreview(null)}>
                Back to editing
              </button>
              <Submit busy={task.busy} onClick={() => send(preview)}>
                <Send size={17} />
                {preview.audience === 'all' ? 'Send to all users' : 'Send notification'}
              </Submit>
            </div>
            {task.busy && (
              <button
                onClick={() => {
                  stopped.current = true
                }}
              >
                Pause after this batch
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
