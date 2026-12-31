import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Hash,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useApp, useTask } from '../hooks/useData'
import { useCursor, useRead } from '../hooks/usePage'
import { action, native } from '../services/api'
import { ErrorText, Field, Modal, Pager, Result, Submit } from './Base'
import Composer from './Composer'
import { Gallery } from './Post'
import { stamp } from '../utils/dates'

export function ProfileQR({ user, close }) {
  const [src, setSrc] = useState(''),
    [error, setError] = useState('')
  const { notify } = useApp(),
    task = useTask()
  const url = 'https://cloudder.vercel.app/@' + encodeURIComponent(user.username)
  useEffect(() => {
    let live = true
    import('qrcode')
      .then((m) =>
        m.default.toDataURL(url, {
          width: 600,
          margin: 4,
          errorCorrectionLevel: 'M',
          color: { dark: '#101722', light: '#ffffff' },
        }),
      )
      .then((value) => {
        if (live) setSrc(value)
      })
      .catch(() => {
        if (live) setError('Could not create your QR code.')
      })
    return () => {
      live = false
    }
  }, [url])
  return (
    <Modal title="Share profile" close={close}>
      <div className="stack qr-share">
        <p>
          Scan to open <strong>@{user.username}</strong> on Cloudder.
        </p>
        {src ? (
          <img className="profile-qr" src={src} alt={'QR code for @' + user.username} />
        ) : (
          <p>Creating QR code…</p>
        )}
        <input aria-label="Profile link" readOnly value={url} onFocus={(e) => e.target.select()} />
        <div className="row wrap">
          <button
            className="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url)
                notify('Profile link copied.')
              } catch {
                setError('Select and copy the profile link above.')
              }
            }}
          >
            <Copy />
            Copy link
          </button>
          {src &&
            (native ? (
              <button
                className="primary"
                disabled={task.busy}
                onClick={() =>
                  task.run(async () => {
                    const { Filesystem, Directory } = await import('@capacitor/filesystem')
                    const { Share } = await import('@capacitor/share')
                    const file = await Filesystem.writeFile({
                      path: 'cloudder-' + user.username + '-qr.png',
                      data: src.split(',')[1],
                      directory: Directory.Cache,
                    })
                    await Share.share({ title: 'Cloudder profile QR', files: [file.uri] })
                  })
                }
              >
                <Download />
                Save or share PNG
              </button>
            ) : (
              <a className="primary" href={src} download={'cloudder-' + user.username + '-qr.png'}>
                <Download />
                Download PNG
              </a>
            ))}
        </div>
        <ErrorText text={error || task.error} />
        <small>The QR code is generated on this device. Nothing is uploaded.</small>
      </div>
    </Modal>
  )
}
export function Trending() {
  const q = useRead('trending')
  return (
    <section className="panel cell stack">
      <div className="row">
        <Hash />
        <h2>Trending hashtags</h2>
      </div>
      <small>Public conversations from the past 7 days.</small>
      <Result query={q}>
        {(tags) => (
          <>
            {tags.map((tag, i) => (
              <Link
                key={tag.tag}
                className="row between trend"
                to={'/search?q=' + encodeURIComponent('#' + tag.tag)}
              >
                <span>
                  <small>{i + 1}</small> <strong>#{tag.tag}</strong>
                </span>
                <small>
                  {tag.authors} {Number(tag.authors) === 1 ? 'person' : 'people'}
                </small>
              </Link>
            ))}
            {!tags.length && <p>New conversations will appear here.</p>}
          </>
        )}
      </Result>
    </section>
  )
}
export function MyPosts({ pending = false }) {
  const q = useCursor(pending ? 'my_pending_posts' : 'scheduled_posts'),
    task = useTask(),
    { notify } = useApp()
  const [editing, setEditing] = useState(null)
  return (
    <>
      <div className="heading">
        <div>
          <p>Your space</p>
          <h1>{pending ? 'Pending posts' : 'Scheduled posts'}</h1>
        </div>
        <button className="outline" onClick={q.refresh} disabled={q.refreshing}>
          Refresh
        </button>
      </div>
      <nav className="tabs">
        <Link to="/scheduled" aria-current={!pending ? 'page' : undefined}>
          Scheduled
        </Link>
        <Link to="/pending" aria-current={pending ? 'page' : undefined}>
          In review
        </Link>
      </nav>
      <p className="cell">
        {pending
          ? 'Posts with unapproved links or filtered words stay hidden until reviewed. You can edit or remove your posts here.'
          : 'Plan up to five posts. Times are shown in your local timezone. Paused accounts publish after reactivation.'}
      </p>
      <ErrorText text={task.error} />
      <Result query={q}>
        {() => (
          <div className="stack">
            {q.items.map((p) => (
              <article className="panel cell stack" key={p.id}>
                <div className="row between wrap">
                  <span className={'state-pill ' + p.publication_state}>{p.publication_state}</span>
                  <small>{stamp(p.scheduled_at || p.created_at)}</small>
                </div>
                <p className="body-text">{p.body}</p>
                <Gallery images={p.images} />
                {p.publish_error && <ErrorText text={p.publish_error} />}
                {p.review_note && <p className="review-note">Moderator: {p.review_note}</p>}
                <div className="row wrap">
                  <button className="outline" disabled={task.busy} onClick={() => setEditing(p)}>
                    Edit
                  </button>
                  {!pending && (
                    <button
                      className="primary"
                      disabled={task.busy}
                      onClick={() =>
                        task.run(async () => {
                          const result = await action('publish_scheduled', { id: p.id })
                          q.refresh()
                          notify(
                            result.publication_state === 'pending'
                              ? 'Post sent for review.'
                              : 'Post published.',
                          )
                        })
                      }
                    >
                      Publish now
                    </button>
                  )}
                  <button
                    className="outline danger"
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        if (
                          !confirm(
                            pending ? 'Remove this post?' : 'Cancel and remove this scheduled post?',
                          )
                        )
                          return
                        await action('delete_post', { id: p.id })
                        q.refresh()
                        notify('Post removed.')
                      })
                    }
                  >
                    {pending ? 'Remove' : 'Cancel post'}
                  </button>
                </div>
              </article>
            ))}
            {!q.items.length && (
              <div className="panel empty">
                <CalendarClock />
                <h2>{pending ? 'Nothing awaiting review' : 'Make room for your next idea'}</h2>
                <p>
                  {pending
                    ? 'Your posts needing review will appear here.'
                    : 'Choose Schedule for later when creating a post.'}
                </p>
              </div>
            )}
            <Pager {...q.pager} />
          </div>
        )}
      </Result>
      {editing && (
        <Composer
          post={editing}
          scheduled={!pending}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null)
            q.refresh()
            notify('Post updated.')
          }}
        />
      )}
    </>
  )
}
export const feedbackCategories = ['Suggestion', 'Bug Report', 'General']
export const feedbackStatuses = ['Under Review', 'Planned', 'Resolved', 'Rejected']
export function Feedback() {
  const task = useTask(),
    q = useCursor('my_feedback'),
    [sent, setSent] = useState(false)
  return (
    <>
      <div className="heading">
        <div>
          <p>Help shape Cloudder</p>
          <h1>Feedback</h1>
        </div>
        <MessageSquare />
      </div>
      <form
        className="panel cell stack"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.target,
            values = Object.fromEntries(new FormData(form))
          task.run(async () => {
            await action('feedback', values)
            form.reset()
            setSent(true)
            q.refresh()
          })
        }}
      >
        <h2>Have an idea? Found a problem?</h2>
        <p>
          Only you and Cloudder administrators can see your feedback. Please leave out passwords and
          other private information.
        </p>
        <Field label="Category">
          <select name="category">
            {feedbackCategories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field
          label="Title"
          name="title"
          minLength={3}
          maxLength={120}
          required
          placeholder="A short summary"
        />
        <Field label="Details">
          <textarea
            name="details"
            minLength={10}
            maxLength={4000}
            rows={5}
            required
            placeholder="Tell us what happened or what you would like to see."
          />
        </Field>
        {sent && (
          <p role="status" className="success row">
            <Check />
            Thank you! Your feedback is under review.
          </p>
        )}
        <ErrorText text={task.error} />
        <Submit busy={task.busy}>Send feedback</Submit>
      </form>
      <h2 className="section-title">Your feedback</h2>
      <Result query={q}>
        {() => (
          <div className="panel list">
            {q.items.map((item) => (
              <article className="cell stack" key={item.id}>
                <div className="row between wrap">
                  <small>
                    {item.category} · {stamp(item.created_at)}
                  </small>
                  <span className="state-pill">{item.status}</span>
                </div>
                <h3>{item.title}</h3>
              </article>
            ))}
            {!q.items.length && <p className="cell">Your submitted feedback will appear here.</p>}
            <Pager {...q.pager} />
          </div>
        )}
      </Result>
    </>
  )
}
export function WhatsNew() {
  const q = useCursor('whats_new', {}, 'published_on')
  return (
    <>
      <div className="heading">
        <div>
          <p>Made for your community</p>
          <h1>What’s New</h1>
        </div>
        <Sparkles />
      </div>
      <p className="cell">The latest changes to Cloudder. App downloads are published separately.</p>
      <Result query={q}>
        {() => (
          <div className="stack">
            {q.items.map((entry) => (
              <article className="panel cell stack whats-new" key={entry.id}>
                <div className="row between wrap">
                  <span className="version-pill">v{entry.version.replace(/^v/, '')}</span>
                  <small>
                    {new Date(entry.published_on + 'T12:00:00').toLocaleDateString('en', {
                      dateStyle: 'long',
                    })}
                  </small>
                </div>
                <h2>{entry.title}</h2>
                {['New', 'Improved', 'Fixed'].map((category) => {
                  const items = entry.changes.filter((c) => c.category === category)
                  return (
                    !!items.length && (
                      <section key={category}>
                        <h3>{category}</h3>
                        <ul>
                          {items.map((c, i) => (
                            <li key={i}>
                              {c.text}
                              {c.link && (
                                <Link className="feature-link" to={c.link}>
                                  Explore <ChevronRight size={14} />
                                </Link>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )
                  )
                })}
              </article>
            ))}
            {!q.items.length && <p className="panel empty">Updates will appear here.</p>}
            <Pager {...q.pager} />
          </div>
        )}
      </Result>
    </>
  )
}
const steps = [
  {
    icon: Sparkles,
    title: 'A little room to be yourself',
    text: 'Welcome to Cloudder. Share your own work, find your people and keep control of your account.',
    link: '/home',
    label: 'Your home feed',
  },
  {
    icon: Hash,
    title: 'Find your next conversation',
    text: 'Explore trending hashtags and public posts. Follow people or hashtags to make your feed your own.',
    link: '/discover',
    label: 'Discover',
  },
  {
    icon: CalendarClock,
    title: 'Share now. Or make a plan.',
    text: 'Create a post with up to four photos, or schedule up to five posts for later. Links from new domains are reviewed first.',
    link: '/scheduled',
    label: 'Scheduled posts',
  },
  {
    icon: ShieldCheck,
    title: 'Your account, your choices',
    text: 'Manage connected accounts, privacy, hidden words, notifications and active sessions in Settings. You can temporarily deactivate your account too.',
    link: '/settings/account',
    label: 'Account settings',
  },
  {
    icon: QrCode,
    title: 'Bring your people with you',
    text: 'Share a profile QR code. Visit What’s New for updates, and send feedback to help us improve Cloudder.',
    link: '/whats-new',
    label: 'What’s New',
  },
]
export function WelcomeTour() {
  const { me } = useApp(),
    key = 'cloudder.tour.12.' + me.id
  const [open, setOpen] = useState(() => !localStorage.getItem(key)),
    [step, setStep] = useState(0)
  useEffect(() => {
    const show = () => {
      setStep(0)
      setOpen(true)
    }
    window.addEventListener('cloudder-tour', show)
    return () => window.removeEventListener('cloudder-tour', show)
  }, [])
  function finish() {
    localStorage.setItem(key, 'done')
    setOpen(false)
  }
  if (!open) return null
  const current = steps[step],
    Icon = current.icon
  return (
    <Modal title="Welcome to Cloudder" close={finish}>
      <div className="stack welcome-tour">
        <div className="tour-icon">
          <Icon size={38} />
        </div>
        <small>
          Step {step + 1} of {steps.length}
        </small>
        <progress aria-label="Tour progress" value={step + 1} max={steps.length} />
        <h2>{current.title}</h2>
        <p>{current.text}</p>
        <Link to={current.link} onClick={finish}>
          {current.label} →
        </Link>
        <div className="row between wrap">
          <button onClick={finish}>Skip tour</button>
          <div className="row">
            <button className="outline" disabled={!step} onClick={() => setStep(step - 1)}>
              <ChevronLeft />
              Back
            </button>
            <button
              className="primary"
              onClick={() => (step === steps.length - 1 ? finish() : setStep(step + 1))}
            >
              {step === steps.length - 1 ? 'Finish' : 'Next'}
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
