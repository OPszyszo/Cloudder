import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import {
  Monitor,
  Sun,
  Moon,
  LogOut,
  Upload,
  UserRound,
  LockKeyhole,
  Bell,
  ShieldCheck,
  Palette,
  Settings2,
} from 'lucide-react'
import { useApp, useTask } from '../hooks/useData'
import { useRead, usePage } from '../hooks/usePage'
import { ErrorText, Field, Pager, Result, Submit, Modal } from '../components/Base'
import { Avatar, Verified } from '../components/People'
import { Preview } from '../components/Composer'
import { action, db, edge, oauth, signOut, unwrap } from '../services/api'
import { accepts, prepare, upload, cleanup } from '../services/images'
import { HiddenWords, ActiveSessions } from '../components/PrivacyControls'
import NotificationControls from '../components/NotificationControls'
import { ProfileQR } from '../components/Features'
const sections = {
  account: Settings2,
  profile: UserRound,
  privacy: LockKeyhole,
  notifications: Bell,
  security: ShieldCheck,
  appearance: Palette,
}
export default function Settings() {
  return (
    <>
      <div className="heading">
        <h1>Settings</h1>
      </div>
      <nav className="tabs wrap">
        {Object.entries(sections).map(([name, Icon]) => (
          <NavLink key={name} to={'/settings/' + name}>
            <Icon size={16} />
            {name}
          </NavLink>
        ))}
      </nav>
      <div className="panel stack cell">
        <Routes>
          <Route path="account" element={<Account />} />
          <Route path="profile" element={<ProfileSettings />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="security" element={<Security />} />
          <Route path="notifications" element={<Preferences />} />
          <Route path="appearance" element={<Appearance />} />
          <Route path="*" element={<Navigate to="/settings/account" replace />} />
        </Routes>
      </div>
    </>
  )
}
function Account() {
  const { session, me, refreshMe } = useApp(),
    task = useTask(),
    [deleting, set] = useState(false),
    [deactivating, setDeactivating] = useState(false),
    [qr, setQr] = useState(false)
  return (
    <>
      <h2>Account</h2>
      <div>
        <strong className="name-line">
          @{me.username}
          <Verified user={me} />
        </strong>
        <p>{session.user.email}</p>
      </div>
      <button className="outline" disabled={task.busy} onClick={() => task.run(signOut)}>
        <LogOut />
        Sign out
      </button>
      <hr />
      <ConnectedAccounts />
      <hr />
      <h3>Make Cloudder yours</h3>
      <div className="row wrap feature-shortcuts">
        <button className="outline" onClick={() => setQr(true)}>
          Share profile QR
        </button>
        <button className="outline" onClick={() => window.dispatchEvent(new Event('cloudder-tour'))}>
          Replay welcome tour
        </button>
        <Link to="/scheduled" className="outline">
          Scheduled posts
        </Link>
        <Link to="/pending" className="outline">
          Pending posts
        </Link>
        <Link to="/whats-new" className="outline">
          What’s New
        </Link>
        <Link to="/feedback" className="outline">
          Send feedback
        </Link>
      </div>
      {qr && <ProfileQR user={me} close={() => setQr(false)} />}
      <hr />
      <h3>Deactivate account</h3>
      <p>
        Take a break. Your profile and content will be hidden, and your data will be kept. Sign in and
        choose Reactivate to return.
      </p>
      <button className="outline" onClick={() => setDeactivating(true)}>
        Deactivate account
      </button>
      {deactivating && (
        <Modal
          title="Take a break from Cloudder?"
          close={() => {
            if (!task.busy) setDeactivating(false)
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const confirmation = e.target.confirmation.value
              task.run(async () => {
                await action('deactivate', { confirmation })
                setDeactivating(false)
                refreshMe()
              })
            }}
          >
            <p>
              Your profile, posts and comments will be hidden. Other sessions will end and notifications
              on this account will pause. Scheduled posts wait until you return. Your data is retained.
            </p>
            <Field
              label="Type DEACTIVATE to confirm"
              name="confirmation"
              pattern="DEACTIVATE"
              autoComplete="off"
              required
            />
            <ErrorText text={task.error} />
            <Submit busy={task.busy}>Deactivate account</Submit>
          </form>
        </Modal>
      )}
      <hr />
      <h3>Delete account</h3>
      <p>Permanently remove your profile, posts, uploaded photos and social connections.</p>
      <button className="outline danger" onClick={() => set(true)}>
        Delete account
      </button>
      <ErrorText text={task.error} />
      {deleting && (
        <Modal
          title="Delete your account?"
          close={() => {
            if (!task.busy) set(false)
          }}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const confirmation = e.target.confirmation.value
              task.run(async () => {
                await edge({ operation: 'delete', confirmation })
                await db.auth.signOut({ scope: 'local' })
                window.location.replace('/')
              })
            }}
          >
            <p>This cannot be undone. All devices will be signed out.</p>
            <Field
              label="Type DELETE to confirm"
              name="confirmation"
              pattern="DELETE"
              autoComplete="off"
              required
            />
            <ErrorText text={task.error} />
            <Submit busy={task.busy}>Permanently delete account</Submit>
          </form>
        </Modal>
      )}
    </>
  )
}
function ConnectedAccounts() {
  const { session, notify } = useApp(),
    task = useTask(),
    [identities, setIdentities] = useState(null),
    [loadError, setLoadError] = useState(''),
    [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const data = unwrap(await db.auth.getUserIdentities())
        if (active) {
          setIdentities(data.identities)
          setLoadError('')
        }
      } catch {
        if (active) {
          setIdentities(null)
          setLoadError('Could not load your connected accounts. Please try again.')
        }
      }
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [session.user, retry])
  return (
    <section className="stack" aria-labelledby="connected-accounts">
      <div>
        <h3 id="connected-accounts">Connected accounts</h3>
        <p>Connect Google or Discord to sign in to this Cloudder account.</p>
      </div>
      {['google', 'discord'].map((provider) => {
        const identity = identities?.find((item) => item.provider === provider),
          label = provider === 'google' ? 'Google' : 'Discord',
          last = !!identity && identities.length < 2
        return (
          <div className="connection row between" key={provider}>
            <div className="row">
              <img src={'/' + provider + '.svg'} width="24" height="24" alt="" />
              <div>
                <strong>{label}</strong>
                <p>{identities ? (identity ? 'Connected' : 'Not connected') : 'Checking connection…'}</p>
                {identity?.identity_data?.email && <small>{identity.identity_data.email}</small>}
              </div>
            </div>
            <button
              className="outline"
              disabled={!identities || task.busy || last}
              aria-label={(identity ? 'Disconnect ' : 'Connect ') + label}
              title={last ? 'Keep at least one sign-in method connected.' : undefined}
              onClick={() =>
                task.run(async () => {
                  if (!identity) return oauth(provider, { link: true })
                  const current = unwrap(await db.auth.getUserIdentities()).identities
                  if (current.length < 2) throw Error('Keep at least one sign-in method connected.')
                  const connected = current.find(
                    (item) =>
                      item.provider === provider &&
                      (item.identity_id || item.id) === (identity.identity_id || identity.id),
                  )
                  if (!connected)
                    throw Error('This account is already disconnected. Refresh and try again.')
                  unwrap(await db.auth.unlinkIdentity(connected))
                  const updated = unwrap(await db.auth.getUserIdentities())
                  setIdentities(updated.identities)
                  notify(label + ' disconnected.')
                })
              }
            >
              {identity ? 'Disconnect' : 'Connect'}
            </button>
          </div>
        )
      })}
      {identities?.length === 1 && ['google', 'discord'].includes(identities[0].provider) && (
        <p>Connect another sign-in method before disconnecting your last account.</p>
      )}
      <ErrorText text={loadError || task.error} />
      {loadError && (
        <button className="outline" onClick={() => setRetry((value) => value + 1)}>
          Try again
        </button>
      )}
    </section>
  )
}
function ProfileSettings() {
  const { me } = useApp(),
    q = useRead('profile', { username: me.username })
  return <Result query={q}>{(user) => <EditProfile user={user} />}</Result>
}
function EditProfile({ user }) {
  const { me, refreshMe, notify } = useApp(),
    task = useTask(),
    [avatar, set] = useState(user.avatar)
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const values = Object.fromEntries(new FormData(e.target))
        task.run(async () => {
          const path = avatar instanceof Blob ? await upload(avatar, 'avatar') : avatar
          await action('profile', { ...values, path })
          set(path)
          refreshMe()
          notify('Profile updated.')
          cleanup()
        })
      }}
    >
      <h2>Edit profile</h2>
      <div className="row wrap">
        {avatar instanceof Blob ? (
          <span className="avatar large">
            <Preview blob={avatar} />
          </span>
        ) : (
          <Avatar user={{ ...user, avatar }} large />
        )}
        <label className="outline upload">
          <Upload />
          Choose image
          <input
            type="file"
            accept={accepts}
            disabled={task.busy}
            onChange={(e) => {
              const f = e.target.files[0]
              e.target.value = ''
              if (f) task.run(async () => set(await prepare(f, 'avatar', me.max_mb)))
            }}
          />
        </label>
        {avatar && (
          <button type="button" disabled={task.busy} onClick={() => set(null)}>
            Remove
          </button>
        )}
      </div>
      {avatar instanceof Blob && (
        <small role="status">Image ready. Select Save changes to update your profile photo.</small>
      )}
      <Field
        label="Username"
        defaultValue={user.username}
        name="username"
        pattern="[a-zA-Z0-9_]{3,24}"
        title="3–24 letters, numbers or underscores"
        required
      />
      <Field
        label="Display name"
        defaultValue={user.display_name}
        name="display_name"
        maxLength={64}
        required
        pattern=".*\S.*"
      />
      <Field label="Bio">
        <textarea
          name="bio"
          maxLength={300}
          defaultValue={user.bio}
          placeholder="Up to 300 characters"
        />
      </Field>
      <ErrorText text={task.error} />
      <Submit busy={task.busy}>Save changes</Submit>
    </form>
  )
}
function Privacy() {
  const { me, refreshMe, notify } = useApp(),
    q = usePage('blocked'),
    task = useTask()
  return (
    <>
      <h2>Privacy</h2>
      <label className="check">
        <input
          type="checkbox"
          checked={me.is_private}
          disabled={task.busy}
          onChange={(e) => {
            const enabled = e.target.checked
            task.run(async () => {
              if (!enabled && !confirm('Make your posts public and accept all pending follow requests?'))
                return
              await action('privacy', { enabled })
              refreshMe()
              notify('Privacy updated.')
            })
          }}
        />
        Private profile
      </label>
      <p>
        When private, only approved followers can read your posts and bio. Your name, username, avatar,
        badges and counts stay visible. Public comments stay visible to the audience of the post.
      </p>
      <hr />
      <h3>Blocked accounts</h3>
      <ErrorText text={task.error} />
      <Result query={q}>
        {() => (
          <>
            {q.items.map((u) => (
              <div className="row between" key={u.id}>
                @{u.username}
                <button
                  className="outline"
                  disabled={task.busy}
                  onClick={() =>
                    task.run(async () => {
                      await action('unblock', { id: u.id })
                      q.refresh()
                    })
                  }
                >
                  Unblock
                </button>
              </div>
            ))}
            {!q.items.length && <p>No blocked accounts.</p>}
            <Pager {...q.pager} />
          </>
        )}
      </Result>
      <hr />
      <HiddenWords />
    </>
  )
}
function Security() {
  const task = useTask(),
    { notify } = useApp()
  return (
    <>
      <h2>Security</h2>
      <p>
        New sign-ins appear in account notifications. Several new sessions within ten minutes also
        trigger a security alert. Review the sessions below if you do not recognize a sign-in.
      </p>
      <ActiveSessions />
      <hr />
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.target
          task.run(async () => {
            if (form.password.value !== form.repeat.value) throw Error('The passwords do not match.')
            unwrap(await db.auth.updateUser({ password: form.password.value }))
            form.reset()
            notify('Password updated.')
          })
        }}
      >
        <Field
          label="New password"
          type="password"
          minLength={8}
          maxLength={128}
          required
          name="password"
          autoComplete="new-password"
        />
        <Field
          label="Confirm new password"
          type="password"
          required
          name="repeat"
          autoComplete="new-password"
        />
        <Submit busy={task.busy}>Change password</Submit>
      </form>
      <ErrorText text={task.error} />
    </>
  )
}
function Preferences() {
  const q = useRead('preferences'),
    task = useTask(),
    { notify, refreshMe } = useApp()
  const labels = {
    enabled: 'Enable Notifications',
    in_app: 'In-App Notifications',
    browser_push: 'Browser Notifications',
    windows_push: 'Windows Notifications',
    android_push: 'Android Notifications',
    likes: 'Likes',
    reactions: 'Other reactions',
    comments: 'Comments',
    mentions: 'Mentions',
    followers: 'New followers',
    requests: 'Follow requests',
    account: 'Important account and system notifications',
  }
  return (
    <>
      <h2>Notifications</h2>
      <Result query={q}>
        {(prefs) => (
          <>
            <NotificationControls preferences={prefs} refresh={q.refresh} />
            <hr />
            <form
              className="stack"
              key={JSON.stringify(prefs)}
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.target)
                const preferences = Object.fromEntries(Object.keys(labels).map((k) => [k, form.has(k)]))
                task.run(async () => {
                  await action('preferences', { preferences })
                  q.refresh()
                  refreshMe()
                  notify('Preferences saved.')
                })
              }}
            >
              {Object.entries(labels).map(([k, v]) => (
                <label key={k} className="check">
                  <input type="checkbox" name={k} defaultChecked={prefs[k]} />
                  {v}
                </label>
              ))}
              <small>Warnings and suspension notices are always delivered.</small>
              <ErrorText text={task.error} />
              <Submit busy={task.busy}>Save preferences</Submit>
            </form>
          </>
        )}
      </Result>
    </>
  )
}
function Appearance() {
  const { theme, setTheme } = useApp()
  return (
    <>
      <h2>Appearance</h2>
      <p>Choose a theme on this device.</p>
      {[
        ['system', Monitor],
        ['light', Sun],
        ['dark', Moon],
      ].map(([name, Icon]) => (
        <label key={name} className="check capital">
          <input
            type="radio"
            name="theme"
            value={name}
            checked={theme === name}
            onChange={() => setTheme(name)}
          />
          <Icon size={18} />
          {name}
        </label>
      ))}
    </>
  )
}
