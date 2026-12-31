import { useState, useEffect, useRef } from 'react'
import { BadgeCheck, Cake, Crown, Leaf, UserRound, ImageOff, Flag, LockKeyhole } from 'lucide-react'
import { Link } from 'react-router-dom'
import { db, action } from '../services/api'
import { useApp, useTask } from '../hooks/useData'
import { ErrorText, Submit, Field, Modal } from './Base'

export function Photo(props) {
  return <StoredPhoto key={props.path} {...props} />
}
function StoredPhoto({ path, alt = '', ...props }) {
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
          .download(path, {}, { cache: 'no-store' })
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
  const Icon = { Verified: BadgeCheck, Moderator: Crown, OG: Leaf, Birthday: Cake, MEMBER: UserRound }[
    badge.name
  ]
  const level = badge.name === 'Birthday' && badge.level
  const label = level ? 'Birthday · Level ' + level : badge.name
  return (
    <span
      className={'badge ' + badge.name + (full ? ' full' : '') + (level ? ' level-' + level : '')}
      title={level ? label + ' · ' + badge.description : badge.description}
      aria-label={label}
      role="img"
    >
      {badge.icon ? <Photo path={badge.icon} /> : Icon ? <Icon /> : null}
      {(full || !Icon) && badge.name}
      {level && <b>{level}</b>}
    </span>
  )
}
export function Verified({ user }) {
  const badge = user.badges?.find((b) => b.name === 'Verified')
  return badge ? <Badge badge={badge} /> : null
}
export function BadgeGroup({ user, full = false }) {
  const [open, setOpen] = useState(false)
  const badges = user.badges || []
  if (badges.length <= 3)
    return (
      <span className="badge-group">
        {badges
          .filter((b) => b.name !== 'Verified')
          .map((b) => (
            <Badge key={b.name} badge={b} full={full} />
          ))}
      </span>
    )
  return (
    <>
      <button
        className="badge-overflow"
        aria-label={'View all ' + badges.length + ' badges'}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="badge-preview" aria-hidden="true">
          {badges
            .filter((b) => b.name !== 'Verified')
            .slice(0, 3)
            .map((b) => (
              <Badge key={b.name} badge={b} />
            ))}
        </span>
        <span>3+</span>
      </button>
      {open && (
        <Modal title="Badges" close={() => setOpen(false)}>
          <div className="stack">
            {badges.map((b) => (
              <div key={b.name} className="badge-detail">
                <Badge badge={b} full />
                <p>{b.description}</p>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
export function Name({ user, compact = false }) {
  return (
    <span className="name">
      <span className="name-line">
        <span>{user.display_name}</span>
        <Verified user={user} />
      </span>
      {!compact && <BadgeGroup user={user} />}
      {user.is_private && <LockKeyhole size={14} />}
    </span>
  )
}
export function Person({ user, children }) {
  return (
    <div className="person">
      <Link className="person-link" to={'/@' + encodeURIComponent(user.username)}>
        <Avatar user={user} />
        <span>
          <Name user={user} compact />
          {!user.banned && (
            <small>
              @{user.username}
              {children}
            </small>
          )}
        </span>
      </Link>
      {!user.banned && <BadgeGroup user={user} />}
    </div>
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
