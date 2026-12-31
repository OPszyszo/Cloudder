import { useState } from 'react'
import { Link, NavLink, useLocation, Navigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Users,
  FileText,
  MessagesSquare,
  Flag,
  Shield,
  BadgeCheck,
  Wrench,
  Settings,
  ArrowLeft,
  Upload,
  Trash2,
  Megaphone,
} from 'lucide-react'
import { Brand, ErrorText, Field, Result, Submit, Pager } from '../components/Base'
import { Badge, Person } from '../components/People'
import ModerationActions from '../components/Moderation'
import DeleteAccount from '../components/DeleteAccount'
import { Gallery } from '../components/Post'
import { localDate, stamp } from '../utils/dates'
import { Preview } from '../components/Composer'
import { action, native } from '../services/api'
import { status } from '../services/status'
import { accepts, prepare, upload, cleanup } from '../services/images'
import { useApp, useDelay, useTask } from '../hooks/useData'
import { usePage, useRead } from '../hooks/usePage'
import AdminFeatures from '../components/AdminFeatures'
import AdminMessages from '../components/AdminMessages'
const sections = {
  dashboard: LayoutDashboard,
  users: Users,
  posts: FileText,
  comments: MessagesSquare,
  reports: Flag,
  roles: Shield,
  badges: BadgeCheck,
  maintenance: Wrench,
  settings: Settings,
  automod: Shield,
  domains: Shield,
  queue: Flag,
  feedback: MessagesSquare,
  'whats-new': FileText,
  security: Shield,
  notifications: Megaphone,
}
const title = (name) =>
  ({
    automod: 'AutoMod Settings',
    domains: 'Link Domains',
    queue: 'Moderation Queue',
    feedback: 'Feedback',
    'whats-new': 'What’s New',
    security: 'Security Events',
    notifications: 'System Notifications',
  })[name] ||
  (name === 'maintenance'
    ? 'Maintenance Mode'
    : name === 'badges'
      ? 'Badge Management'
      : name[0].toUpperCase() + name.slice(1))
export default function Admin() {
  const { me } = useApp(),
    section = useLocation().pathname.split('/')[2]
  if (!Object.hasOwn(sections, section) || (!me.admin && !['reports', 'queue'].includes(section)))
    return <Navigate to={me.admin ? '/admin/dashboard' : '/admin/reports'} replace />
  return (
    <div className="app-bg">
      <div className="shell admin">
        <aside className="side">
          <Brand />
          <nav>
            {Object.entries(sections)
              .filter(([name]) => me.admin || ['reports', 'queue'].includes(name))
              .map(([name, Icon]) => (
                <NavLink key={name} to={'/admin/' + name}>
                  <Icon />
                  {title(name)}
                </NavLink>
              ))}
            <Link to="/home">
              <ArrowLeft />
              Exit admin
            </Link>
          </nav>
        </aside>
        <main className="content" key={section}>
          <div className="heading">
            <p>Cloudder administration</p>
            <h1>{title(section)}</h1>
          </div>
          {section === 'notifications' ? (
            <AdminMessages />
          ) : ['automod', 'domains', 'queue', 'feedback', 'whats-new', 'security'].includes(section) ? (
            <AdminFeatures section={section} />
          ) : ['users', 'roles', 'comments', 'posts', 'reports'].includes(section) ? (
            <Management section={section} />
          ) : (
            <Configuration section={section} />
          )}
        </main>
      </div>
    </div>
  )
}
function Configuration({ section }) {
  const q = useRead('admin_' + section)
  return (
    <Result query={q}>
      {(data) => {
        if (section === 'dashboard')
          return (
            <div className="panel metrics">
              {Object.entries(data).map(([label, value]) => (
                <div key={label}>
                  <small>{label}</small>
                  <h1>{value}</h1>
                </div>
              ))}
            </div>
          )
        if (section === 'badges') return <Badges badges={data} refresh={q.refresh} />
        if (section === 'maintenance')
          return <Maintenance settings={data} refresh={q.refresh} key={data.updated_at} />
        return <Moderation settings={data} refresh={q.refresh} />
      }}
    </Result>
  )
}
function Management({ section, badge }) {
  const [search, set] = useState(() => new URLSearchParams(window.location.search).get('user') || ''),
    q = useDelay(search),
    [filter, setFilter] = useState('open'),
    filters = { q, status: filter, badge }
  return (
    <>
      {section === 'reports' ? (
        <select aria-label="Report status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="open">Open reports</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
        </select>
      ) : (
        <input
          type="search"
          placeholder={
            badge ? 'Search recipients' : 'Search ' + (section === 'roles' ? 'users' : section)
          }
          aria-label="Search records"
          value={search}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <Records key={JSON.stringify(filters)} section={section} filters={filters} />
    </>
  )
}
function Records({ section, filters }) {
  const q = usePage('admin_' + (['roles', 'badges'].includes(section) ? 'users' : section), filters)
  return (
    <Result query={q}>
      {() => (
        <div className="panel list">
          {q.items.map((item) => (
            <Record
              badge={filters.badge}
              key={item.id}
              item={item}
              section={section}
              refresh={q.refresh}
            />
          ))}
          {!q.items.length && <div className="empty">No matching records.</div>}
          <Pager {...q.pager} />
        </div>
      )}
    </Result>
  )
}
function Record({ item, section, refresh, badge }) {
  const { me, notify, refreshMe } = useApp(),
    task = useTask(),
    id = item.id
  const mutate = (kind, payload, confirmText) =>
    task.run(async () => {
      if (confirmText && !window.confirm(confirmText)) return
      await action(kind, { id, ...payload })
      if (kind === 'award' && id === me.id) refreshMe()
      refresh()
      notify('Changes saved.')
    })
  const remove = (type, id) => (
    <button
      disabled={task.busy}
      className="outline danger"
      onClick={() => mutate('delete_' + type, { id }, 'Permanently delete this ' + type + '?')}
    >
      <Trash2 />
      Delete {type}
    </button>
  )
  const verified = item.badges?.some((b) => b.name === 'Verified')
  const details = (target) => (
    <>
      {target.user ? <Person user={target.user} /> : <Person user={target} />}
      <p className="body-text">{target.body || target.bio}</p>
      <Gallery images={target.images} />
    </>
  )
  return (
    <div className="cell stack record">
      {item.username ? (
        <>
          <Person user={item} />
          {section === 'users' && (
            <>
              <ModerationActions user={item} refresh={refresh} />
              <DeleteAccount user={item} refresh={refresh} />
              {!item.banned && (
                <Link
                  className="outline"
                  to={'/admin/notifications?user=' + encodeURIComponent(item.username)}
                >
                  <Megaphone size={16} />
                  Send notification
                </Link>
              )}
            </>
          )}
          {!!item.flags && <small className="danger">{item.flags} flagged attempts in 24 hours</small>}
          <div className="row wrap">
            {section === 'roles' ? (
              ['admin', 'moderator'].map((role) => {
                const active = item.roles.includes(role)
                return (
                  <button
                    className="outline"
                    key={role}
                    disabled={task.busy || id === me.id || item.banned}
                    onClick={() =>
                      mutate(
                        'role',
                        { name: role, enabled: !active },
                        (active ? 'Revoke ' : 'Grant ') + role + ' role for @' + item.username + '?',
                      )
                    }
                  >
                    {active ? 'Revoke ' : 'Grant '}
                    {role}
                  </button>
                )
              })
            ) : (
              <>
                {!item.banned && (section === 'users' || badge === 'Verified') && (
                  <button
                    className="outline"
                    disabled={task.busy}
                    onClick={() =>
                      mutate(
                        'award',
                        { name: 'Verified', enabled: !verified },
                        (verified ? 'Revoke' : 'Award') + ' Verified for @' + item.username + '?',
                      )
                    }
                  >
                    {verified ? 'Revoke Verified' : 'Award Verified'}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      ) : section === 'reports' ? (
        <>
          <div>
            <small>
              {stamp(item.created_at)} · {item.target_type}
            </small>
            <h3>{item.reason}</h3>
            <p className="body-text">{item.details}</p>
          </div>
          {item.target ? details(item.target) : <p>Reported content is no longer available.</p>}
          <div className="row wrap">
            {me.admin &&
              item.target &&
              (['comment', 'post'].includes(item.target_type) ? (
                remove(item.target_type, item.target_id)
              ) : (
                <Link className="outline" to={'/admin/users?user=' + item.target.id}>
                  Manage account
                </Link>
              ))}
            {item.status === 'open' &&
              ['resolved', 'dismissed'].map((status) => (
                <button
                  key={status}
                  className="outline"
                  disabled={task.busy}
                  onClick={() => mutate('review', { status })}
                >
                  {status === 'resolved' ? 'Resolve' : 'Dismiss'}
                </button>
              ))}
          </div>
        </>
      ) : (
        <>
          {details(item)}
          <div className="row between">
            <small>{stamp(item.created_at)}</small>
            {remove(section === 'posts' ? 'post' : 'comment', id)}
          </div>
        </>
      )}
      <ErrorText text={task.error} />
    </div>
  )
}
function Badges({ badges, refresh }) {
  const [name, set] = useState('Verified'),
    badge = badges.find((b) => b.name === name)
  return (
    <>
      <select value={name} aria-label="Badge" onChange={(e) => set(e.target.value)}>
        {badges.map((b) => (
          <option key={b.name}>{b.name}</option>
        ))}
      </select>
      <BadgeForm key={name + badge.updated_at} badge={badge} refresh={refresh} />
      {badge.managed && (
        <p>
          Use <Link to="/admin/users">Users</Link> to award or revoke this badge.
        </p>
      )}
      <h2>Recipients ({badge.recipients})</h2>
      <Management key={name} section="badges" badge={name} />
    </>
  )
}
function BadgeForm({ badge, refresh }) {
  const { me, notify } = useApp(),
    task = useTask(),
    [icon, set] = useState(badge.icon)
  return (
    <form
      className="panel cell stack"
      onSubmit={(e) => {
        e.preventDefault()
        const description = e.target.description.value
        task.run(async () => {
          const path = icon instanceof Blob ? await upload(icon, 'badge') : icon
          await action('badge', { name: badge.name, description, path })
          refresh()
          notify('Badge updated.')
          cleanup()
        })
      }}
    >
      <div className="row wrap">
        {icon instanceof Blob ? (
          <span className="avatar">
            <Preview blob={icon} />
          </span>
        ) : badge.name === 'Birthday' ? (
          [1, 2, 3, 4, 5].map((level) => <Badge key={level} badge={{ ...badge, icon, level }} full />)
        ) : (
          <Badge badge={{ ...badge, icon }} full />
        )}
        <label className="outline upload">
          <Upload />
          Upload icon
          <input
            type="file"
            accept={accepts}
            disabled={task.busy}
            onChange={(e) => {
              const f = e.target.files[0]
              if (f) task.run(async () => set(await prepare(f, 'badge', me.max_mb)))
            }}
          />
        </label>
        {icon && (
          <button type="button" onClick={() => set(null)}>
            Restore default
          </button>
        )}
      </div>
      <p>
        {badge.managed
          ? 'Manually awarded by an administrator.'
          : badge.name === 'Birthday'
            ? 'Each completed year on Cloudder unlocks a new level, up to level 5. The icon is shared by all five levels.'
            : badge.name === 'Moderator'
              ? 'Follows the moderator role automatically.'
              : 'Assigned at registration.'}
      </p>
      <Field label="Description">
        <textarea name="description" maxLength={240} required defaultValue={badge.description} />
      </Field>
      <ErrorText text={task.error} />
      <Submit busy={task.busy}>Save badge</Submit>
    </form>
  )
}
function Maintenance({ settings: s, refresh }) {
  const task = useTask(),
    { notify, setService } = useApp()
  function save(e) {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.target)),
      enabled = values.enabled === 'on'
    task.run(async () => {
      for (const name of ['starts_at', 'ends_at'])
        values[name] = values[name] ? new Date(values[name]).toISOString() : null
      if (
        enabled &&
        values.ends_at &&
        Date.parse(values.ends_at) <= Math.max(Date.now(), Date.parse(values.starts_at) || 0)
      )
        throw Error('Choose an end after the start and in the future.')
      if (
        enabled &&
        !s.active &&
        (!values.starts_at || Date.parse(values.starts_at) <= Date.now()) &&
        !confirm('Pause Cloudder for all non-administrators now?')
      )
        return
      await action('maintenance', { ...values, enabled })
      setService(await status())
      refresh()
      notify('Maintenance settings saved.')
    })
  }
  return (
    <form className="panel stack cell" onSubmit={save}>
      <div className="row between">
        <h2>
          {s.active
            ? 'Maintenance active'
            : s.enabled && Date.parse(s.starts_at) > Date.now()
              ? 'Maintenance scheduled'
              : 'Maintenance inactive'}
        </h2>
        <a
          href={native ? 'https://cloudder.vercel.app/status' : '/status'}
          target="_blank"
          rel="noreferrer"
        >
          View status
        </a>
      </div>
      <label className="check">
        <input type="checkbox" name="enabled" defaultChecked={s.enabled} />
        Enable maintenance
      </label>
      <p>
        Leave the start empty to begin immediately. Leave the end empty to continue until you disable
        maintenance. Times use this device’s local timezone.
      </p>
      <Field
        label="Start (optional)"
        name="starts_at"
        type="datetime-local"
        defaultValue={localDate(s.starts_at)}
      />
      <Field
        label="End (optional)"
        name="ends_at"
        type="datetime-local"
        defaultValue={localDate(s.ends_at)}
      />
      <Field label="Announcement (optional)">
        <textarea name="announcement" defaultValue={s.announcement} maxLength={600} />
      </Field>
      <ErrorText text={task.error} />
      <Submit busy={task.busy}>Save maintenance settings</Submit>
    </form>
  )
}
function Moderation({ settings: s, refresh }) {
  const task = useTask(),
    { notify, refreshMe } = useApp()
  return (
    <form
      className="panel stack cell"
      onSubmit={(e) => {
        e.preventDefault()
        const values = Object.fromEntries(new FormData(e.target))
        task.run(async () => {
          await action('settings', {
            ...values,
            blocked_domains: values.blocked_domains.split(/[,\n]+/),
          })
          refresh()
          refreshMe()
          notify('Moderation settings updated.')
        })
      }}
    >
      <h2>Moderation limits</h2>
      {[
        ['posts_hour', 'Posts per hour', 120],
        ['comments_hour', 'Comments per hour', 500],
        ['max_mb', 'Maximum image size in MB', 10],
      ].map(([name, label, max]) => (
        <Field
          key={name}
          name={name}
          label={label}
          type="number"
          required
          min={1}
          max={max}
          defaultValue={s[name]}
        />
      ))}
      <Field label="Blocked domains (one per line)">
        <textarea
          name="blocked_domains"
          maxLength={5000}
          rows={6}
          defaultValue={s.blocked_domains.join('\n')}
        />
      </Field>
      <ErrorText text={task.error} />
      <Submit busy={task.busy}>Save settings</Submit>
    </form>
  )
}
