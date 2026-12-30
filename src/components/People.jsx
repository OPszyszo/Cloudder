import { useState, useEffect, useRef } from 'react'
import { BadgeCheck, Crown, Leaf, UserRound, ImageOff, Flag, LockKeyhole } from 'lucide-react'
import { Link } from 'react-router-dom'
import { db, action } from '../services/api'
import { useApp, useTask } from '../hooks/useData'
import { ErrorText, Submit, Field, Modal } from './Base'

export function Photo({ path, alt = '', ...props }) {
  const ref = useRef(null),
    [src, setSrc] = useState(null)
  useEffect(() => {
    let active = true,
      url
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        db.storage
          .from('cloudder')
          .download(path)
          .then(({ data, error }) => {
            if (active) setSrc(error ? 'error' : (url = URL.createObjectURL(data)))
          })
          .catch(() => {
            if (active) setSrc('error')
          })
      },
      { rootMargin: '300px' },
    )
    observer.observe(ref.current)
    return () => {
      active = false
      observer.disconnect()
      if (url) URL.revokeObjectURL(url)
      setSrc(null)
    }
  }, [path])
  return src === 'error' ? (
    <ImageOff aria-label="Image unavailable" />
  ) : (
    <img loading="lazy" ref={ref} src={src || undefined} alt={src ? alt : ''} {...props} />
  )
}
export function Avatar({ user, large = false }) {
  return (
    <span className={'avatar' + (large ? ' large' : '')}>
      {user?.avatar ? (
        <Photo path={user.avatar} />
      ) : (
        user?.display_name?.[0]?.toUpperCase() || <UserRound />
      )}
    </span>
  )
}
export function Badge({ badge, full = false }) {
  const Icon = { Verified: BadgeCheck, Moderator: Crown, OG: Leaf }[badge.name]
  return (
    <span
      className={'badge ' + badge.name + (full ? ' full' : '')}
      title={badge.description}
      aria-label={badge.name}
    >
      {badge.icon ? <Photo path={badge.icon} /> : Icon ? <Icon /> : null}
      {(full || !Icon) && badge.name}
    </span>
  )
}
export function Name({ user }) {
  return (
    <span className="name">
      {user.display_name}
      {user.badges
        ?.filter((b) => b.name !== 'MEMBER')
        .map((b) => (
          <Badge key={b.name} badge={b} />
        ))}
      {user.is_private && <LockKeyhole size={14} />}
    </span>
  )
}
export function Person({ user, children }) {
  return (
    <Link className="person" to={'/@' + user.username}>
      <Avatar user={user} />
      <span>
        <Name user={user} />
        <small>
          @{user.username}
          {children}
        </small>
      </span>
    </Link>
  )
}
export function Follow({ user, refresh }) {
  const { me, notify } = useApp(),
    task = useTask()
  if (me.id === user.id) return null
  return (
    <button
      className={user.following || user.requested ? 'outline' : 'primary'}
      disabled={task.busy}
      onClick={() =>
        task.run(async () => {
          try {
            await action(user.following || user.requested ? 'unfollow' : 'follow', { id: user.id })
            refresh()
          } catch (e) {
            notify(e.message)
          }
        })
      }
    >
      {user.following
        ? 'Unfollow'
        : user.requested
          ? 'Cancel request'
          : user.is_private
            ? 'Request to follow'
            : 'Follow'}
    </button>
  )
}
const reasons = [
  'Spam',
  'AI-generated content',
  'Harassment',
  'Hate speech',
  'Inappropriate content',
  'Impersonation',
  'Misleading content',
  'Other',
]
export function Report({ id, type, close }) {
  const { notify } = useApp(),
    task = useTask()
  return (
    <Modal title={'Report ' + type} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const payload = Object.fromEntries(new FormData(e.target))
          task.run(async () => {
            await action('report', { id, type, ...payload })
            close()
            notify('Report submitted for human review.')
          })
        }}
      >
        {type === 'profile' && (
          <Field label="Report">
            <select name="type">
              <option value="profile">Profile content</option>
              <option value="user">Account behavior</option>
            </select>
          </Field>
        )}
        <Field label="Reason">
          <select name="reason">
            {reasons.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="Additional details (optional)">
          <textarea name="details" maxLength={1000} />
        </Field>
        <ErrorText text={task.error} />
        <Submit busy={task.busy}>
          <Flag />
          Submit report
        </Submit>
      </form>
    </Modal>
  )
}
