import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2, ShieldCheck } from 'lucide-react'
import { action } from '../services/api'
import { useApp, useTask } from '../hooks/useData'
import { useCursor, useRead } from '../hooks/usePage'
import { ErrorText, Field, Modal, Pager, Result, Submit } from './Base'
import { Person } from './People'
import { Gallery } from './Post'
import { feedbackCategories, feedbackStatuses } from './Features'
import { stamp, localDate } from '../utils/dates'

export default function AdminFeatures({ section }) {
  if (section === 'automod') return <AutoMod />
  if (section === 'domains') return <Domains />
  if (section === 'whats-new') return <UpdateLog />
  return <ReviewList key={section} section={section} />
}
function AutoMod() {
  const q = useRead('admin_automod'),
    task = useTask(),
    { notify } = useApp()
  return (
    <Result query={q}>
      {(data) => (
        <form
          className="panel cell stack"
          onSubmit={(e) => {
            e.preventDefault()
            const blocked_terms = e.target.words.value
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
            task.run(async () => {
              await action('automod_settings', { blocked_terms })
              q.refresh()
              notify('AutoMod settings saved.')
            })
          }}
        >
          <div className="row">
            <ShieldCheck />
            <h2>AutoMod settings</h2>
          </div>
          <p>
            Duplicate content and posting bursts are blocked. Posts containing a filtered phrase or an
            unapproved domain are held for moderator review.
          </p>
          <Field label="Words and phrases to review (one per line)">
            <textarea
              name="words"
              rows={8}
              defaultValue={data.blocked_terms.join('\n')}
              maxLength={8100}
              placeholder="Up to 100 phrases, 80 characters each"
            />
          </Field>
          <p>
            Current limits: {data.posts_hour} posts and {data.comments_hour} comments per hour.{' '}
            <Link to="/admin/settings">Change rate limits</Link>.
          </p>
          <p>Comments and profile text must pass the same link and word checks before being saved.</p>
          <Link to="/admin/domains">Manage approved and blocked link domains →</Link>
          <ErrorText text={task.error} />
          <Submit busy={task.busy}>Save word filters</Submit>
        </form>
      )}
    </Result>
  )
}
function Domains() {
  const q = useCursor('admin_domains', {}, 'domain'),
    task = useTask(),
    { notify } = useApp(),
    [editing, setEditing] = useState(null)
  return (
    <>
      <div className="panel cell stack">
        <h2>Link domain management</h2>
        <p>
          Every unapproved domain puts a post in the review queue. Approving a domain affects future
          submissions; pending posts still need an individual review.
        </p>
        <p>
          Matches are exact unless Include subdomains is enabled. Short links are not followed.
          International domains use their ASCII punycode spelling.
        </p>
        <button className="primary" onClick={() => setEditing({ status: 'approved' })}>
          <Plus />
          Add domain
        </button>
      </div>
      <ErrorText text={task.error} />
      <Result query={q}>
        {() => (
          <div className="panel list">
            {q.items.map((d) => (
              <div className="cell stack" key={d.domain}>
                <div className="row between wrap">
                  <strong>{d.domain}</strong>
                  <span className="state-pill">{d.status}</span>
                </div>
                <small>
                  {d.include_subdomains ? 'Includes subdomains' : 'Exact domain only'} ·{' '}
                  {stamp(d.updated_at)}
                </small>
                <div className="row">
                  <button className="outline" onClick={() => setEditing(d)}>
                    Edit rule
                  </button>
                  <button
                    className="outline danger"
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        if (
                          !confirm(
                            'Remove the rule for ' +
                              d.domain +
                              '? New posts with this domain will require review.',
                          )
                        )
                          return
                        await action('domain_delete', { domain: d.domain })
                        q.refresh()
                        notify('Domain rule removed.')
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            {!q.items.length && <p className="cell">No domain rules.</p>}
            <Pager {...q.pager} />
          </div>
        )}
      </Result>
      {editing && (
        <Modal
          title={editing.domain ? 'Edit domain rule' : 'Add domain rule'}
          close={() => {
            if (!task.busy) setEditing(null)
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const values = Object.fromEntries(new FormData(e.target))
              task.run(async () => {
                const input = values.domain.trim(),
                  parsed = new URL('https://' + input)
                if (
                  parsed.username ||
                  parsed.password ||
                  parsed.port ||
                  parsed.pathname !== '/' ||
                  parsed.search ||
                  parsed.hash
                )
                  throw Error('Enter only the domain, without a URL, port or path.')
                await action('domain_save', {
                  ...values,
                  domain: parsed.hostname.toLowerCase(),
                  include_subdomains: !!values.include_subdomains,
                })
                q.refresh()
                setEditing(null)
                notify('Domain rule saved.')
              })
            }}
          >
            <Field
              label="Domain"
              name="domain"
              required
              maxLength={253}
              defaultValue={editing.domain}
              readOnly={!!editing.domain}
              placeholder="example.com"
            />
            <Field label="Rule">
              <select name="status" defaultValue={editing.status}>
                <option value="approved">Approved</option>
                <option value="blocked">Blocked</option>
              </select>
            </Field>
            <label className="check">
              <input
                type="checkbox"
                name="include_subdomains"
                defaultChecked={editing.include_subdomains}
              />
              Include subdomains
            </label>
            <ErrorText text={task.error} />
            <Submit busy={task.busy}>Save rule</Submit>
          </form>
        </Modal>
      )}
    </>
  )
}
function ReviewList({ section }) {
  const [status, setStatus] = useState(section === 'queue' ? 'pending' : ''),
    [category, setCategory] = useState('')
  return (
    <>
      {section === 'security' ? (
        <div className="panel cell stack">
          <h2>Account security events</h2>
          <p>
            Verified new Auth sessions and repeated sign-in bursts. Records expire after 30 days. Device
            labels are descriptive, not proof of identity. No IP history or fingerprint is stored.
          </p>
          <p>
            Email status shows whether a security message was sent, failed or needs sender configuration.
          </p>
        </div>
      ) : (
        <div className="row wrap">
          <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {section === 'feedback' && <option value="">All statuses</option>}
            {(section === 'queue' ? ['pending', 'approved', 'rejected'] : feedbackStatuses).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {section === 'feedback' && (
            <select
              aria-label="Filter category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {feedbackCategories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
        </div>
      )}
      <ReviewRecords
        key={section + status + category}
        section={section}
        filters={{ status, category }}
      />
    </>
  )
}
function ReviewRecords({ section, filters }) {
  const q = useCursor('admin_' + section, filters)
  return (
    <Result query={q}>
      {() => (
        <div className="panel list">
          {q.items.map((item) =>
            section === 'queue' ? (
              <QueueItem key={item.id} item={item} refresh={q.refresh} />
            ) : section === 'feedback' ? (
              <FeedbackItem key={item.id} item={item} refresh={q.refresh} />
            ) : (
              <article className="cell stack" key={item.id}>
                {item.user && <Person user={item.user} />}
                <strong>
                  {item.kind === 'login_burst'
                    ? 'Several new sign-ins in ten minutes'
                    : 'New account sign-in'}
                </strong>
                <p>
                  {item.device_name} · {item.platform}
                </p>
                <small>
                  {stamp(item.created_at)} · Email: {item.email_status.replaceAll('_', ' ')}
                </small>
              </article>
            ),
          )}
          {!q.items.length && <div className="empty">No matching records.</div>}
          <Pager {...q.pager} />
        </div>
      )}
    </Result>
  )
}
function QueueItem({ item, refresh }) {
  const task = useTask(),
    { notify } = useApp()
  return (
    <article className="cell stack">
      <Person user={item.post.user} />
      <div className="row between wrap">
        <span className="state-pill">{item.status}</span>
        <small>{stamp(item.created_at)}</small>
      </div>
      <p className="body-text">{item.post.body}</p>
      <Gallery images={item.post.images} />
      <div className="review-note stack">
        <strong>Why this needs review</strong>
        {item.reasons.map((r, i) => (
          <p key={i}>{r}</p>
        ))}
        {item.urls.map((u, i) => (
          <div key={i}>
            <strong>{u.domain}</strong>
            <p className="body-text">{u.url}</p>
          </div>
        ))}
      </div>
      <div className="row wrap">
        <Link to={'/@' + item.post.user.username}>View profile</Link>
        <Link to={'/admin/posts?user=' + item.id}>Original post record</Link>
      </div>
      {item.status === 'pending' ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const note = e.target.note.value,
              status = e.nativeEvent.submitter.value
            task.run(async () => {
              await action('review_post', { id: item.id, status, note })
              refresh()
              notify('Post ' + status + '.')
            })
          }}
        >
          <Field label="Review reason (visible to the author)">
            <textarea name="note" required minLength={1} maxLength={500} rows={2} />
          </Field>
          <div className="row">
            <button className="primary" name="decision" value="approved" disabled={task.busy}>
              Approve post
            </button>
            <button className="outline danger" name="decision" value="rejected" disabled={task.busy}>
              Reject post
            </button>
          </div>
          <ErrorText text={task.error} />
        </form>
      ) : (
        <p>
          {item.review_note} {item.reviewed_at && <small>· {stamp(item.reviewed_at)}</small>}
        </p>
      )}
    </article>
  )
}
function FeedbackItem({ item, refresh }) {
  const task = useTask(),
    { notify } = useApp()
  return (
    <article className="cell stack">
      {item.user ? <Person user={item.user} /> : <small>Deleted account</small>}
      <small>
        {item.category} · {stamp(item.created_at)} · Updated {stamp(item.updated_at)}
      </small>
      <h3>{item.title}</h3>
      <p className="body-text">{item.details}</p>
      <div className="row wrap">
        <select
          aria-label={'Status for ' + item.title}
          value={item.status}
          disabled={task.busy}
          onChange={(e) => {
            const status = e.target.value
            task.run(async () => {
              await action('feedback_update', { id: item.id, status })
              refresh()
              notify('Feedback status saved.')
            })
          }}
        >
          {feedbackStatuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button
          className="outline danger"
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              if (!confirm('Permanently delete this feedback?')) return
              await action('feedback_delete', { id: item.id })
              refresh()
            })
          }
        >
          <Trash2 />
          Delete
        </button>
      </div>
      <ErrorText text={task.error} />
    </article>
  )
}
function UpdateLog() {
  const q = useCursor('admin_whats_new', {}, 'published_on'),
    [editing, setEditing] = useState(null),
    task = useTask()
  return (
    <>
      <button className="primary" onClick={() => setEditing({})}>
        <Plus />
        Add update
      </button>
      <Result query={q}>
        {() => (
          <div className="panel list">
            {q.items.map((item) => (
              <article className="cell stack" key={item.id}>
                <div className="row between wrap">
                  <strong>
                    v{item.version.replace(/^v/, '')} · {item.title}
                  </strong>
                  <small>{item.published_on}</small>
                </div>
                <p>{item.changes.length} changes</p>
                <div className="row">
                  <button className="outline" onClick={() => setEditing(item)}>
                    Edit update
                  </button>
                  <button
                    className="outline danger"
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        if (!confirm('Delete this update log entry?')) return
                        await action('whats_new_delete', { id: item.id })
                        q.refresh()
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
            <Pager {...q.pager} />
          </div>
        )}
      </Result>
      <ErrorText text={task.error} />
      {editing && (
        <UpdateEditor
          key={editing.id || 'new'}
          entry={editing}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null)
            q.refresh()
          }}
        />
      )}
    </>
  )
}
function UpdateEditor({ entry, close, saved }) {
  const task = useTask(),
    [changes, setChanges] = useState(entry.changes || [{ category: 'New', text: '', link: '' }])
  function change(i, key, value) {
    setChanges(changes.map((c, n) => (n === i ? { ...c, [key]: value } : c)))
  }
  return (
    <Modal
      title={entry.id ? 'Edit update' : 'Add update'}
      close={() => {
        if (!task.busy) close()
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const values = Object.fromEntries(new FormData(e.target))
          task.run(async () => {
            await action('whats_new_save', { ...values, id: entry.id, changes })
            saved()
          })
        }}
      >
        <Field
          label="Version"
          name="version"
          required
          pattern="v?[0-9]+[.][0-9]+([.][0-9]+)?"
          maxLength={30}
          defaultValue={entry.version}
          placeholder="1.2"
        />
        <Field
          label="Title"
          name="title"
          required
          minLength={3}
          maxLength={120}
          defaultValue={entry.title}
        />
        <Field
          label="Publication date"
          name="published_on"
          type="date"
          required
          defaultValue={entry.published_on || localDate(new Date()).slice(0, 10)}
        />
        <small>Entries with a future date stay hidden until that day.</small>
        {changes.map((c, i) => (
          <div className="review-note stack" key={i}>
            <Field label={'Change ' + (i + 1)}>
              <select value={c.category} onChange={(e) => change(i, 'category', e.target.value)}>
                {['New', 'Improved', 'Fixed'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <textarea
              aria-label={'Change text ' + (i + 1)}
              required
              minLength={3}
              maxLength={500}
              value={c.text}
              onChange={(e) => change(i, 'text', e.target.value)}
            />
            <Field label="Internal page link (optional)">
              <input
                value={c.link || ''}
                placeholder="/discover"
                pattern="/[^ ]*"
                onChange={(e) => change(i, 'link', e.target.value)}
              />
            </Field>
            {changes.length > 1 && (
              <button type="button" onClick={() => setChanges(changes.filter((_, n) => n !== i))}>
                Remove change
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="outline"
          disabled={changes.length >= 30}
          onClick={() => setChanges([...changes, { category: 'New', text: '', link: '' }])}
        >
          <Plus />
          Add change
        </button>
        <ErrorText text={task.error} />
        <Submit busy={task.busy}>Save update</Submit>
      </form>
    </Modal>
  )
}
