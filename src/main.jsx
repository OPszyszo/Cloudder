import { createRoot } from 'react-dom/client'
import { useEffect, useState, lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Context, useData, useTask } from './hooks/useData'
import { action, db, native, desktop, signOut } from './services/api'
import { status } from './services/status'
import { Loading, Result, ErrorText, Submit } from './components/Base'
import { ShieldAlert } from 'lucide-react'
import { stamp } from './utils/dates'
import Auth from './pages/Auth'
import { setupSession } from './services/sessions'
import { setupNotifications } from './services/notifications'
import { setupReleaseChecks } from './services/releases'
const Legal = lazy(() => import('./pages/Legal'))
import Install from './components/Install'
import './styles/base.css'
import './styles/app.css'
import './styles/features.css'
import './styles/experience.css'
import './styles/update115.css'
const AccountSetup = lazy(() => import('./pages/AccountSetup'))
const Social = lazy(() => import('./layouts/Social'))
const Admin = lazy(() => import('./pages/Admin'))
const publicPaths = ['login', 'register', 'forgot-password', 'verify-email', 'reset-password']

function DeactivatedScreen({ refresh }) {
  const task = useTask()
  return (
    <main className="center app-bg suspension-screen">
      <img className="cloud" src="/cloud.png" alt="Cloudder" />
      <h1>Account deactivated</h1>
      <section className="panel cell stack moderation-note">
        <p>
          Your profile and content are hidden. Your data is still here whenever you are ready to return.
        </p>
        <p>Reactivate to make your profile visible again and resume scheduled posts.</p>
      </section>
      <Submit
        busy={task.busy}
        onClick={() =>
          task.run(async () => {
            await action('reactivate', { confirmation: 'REACTIVATE' })
            refresh()
          })
        }
      >
        Reactivate account
      </Submit>
      <button className="outline" onClick={() => task.run(signOut)}>
        Sign out
      </button>
      <ErrorText text={task.error} />
    </main>
  )
}

function Application() {
  const [session, setSession] = useState(undefined),
    [service, setService] = useState(null),
    [problem, setProblem] = useState(''),
    [deletedNotice, setDeletedNotice] = useState(false)
  const [theme, setTheme] = useState(localStorage.theme || 'system'),
    [system, setSystem] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const [toast, notify] = useState(''),
    navigate = useNavigate(),
    location = useLocation()
  const dark = theme === 'dark' || (theme === 'system' && system)
  const adminPath = /^\/admin(?:\/|$)/.test(location.pathname)
  const me = useData(
    'read_data',
    {
      section: 'session',
      filters: { account: session?.user.id, maintenance: service?.active || false },
    },
    !!session,
  )
  const hiddenWords = useData(
    'read_data',
    { section: 'hidden_words' },
    !!session && !!me.data && !me.data.banned && !me.data.deleted && !me.data.deactivated,
  )
  useEffect(() => {
    if (me.data?.deleted) setDeletedNotice(true)
  }, [me.data?.deleted])
  useEffect(() => {
    if (!session || !me.data || me.data.banned || me.data.deleted || me.data.deactivated) return
    return setupReleaseChecks(session.user, me.data.notifications, me.refresh)
  }, [
    session?.user.id,
    !!me.data,
    me.data?.banned,
    me.data?.deleted,
    me.data?.deactivated,
    me.data?.notifications?.enabled,
    me.data?.notifications?.account,
    me.data?.notifications?.windows_push,
    me.data?.notifications?.android_push,
  ])
  useEffect(() => {
    if (!session || !me.data || me.data.banned || me.data.deleted || me.data.deactivated) return
    return setupSession(session)
  }, [session?.user.id, !!me.data, me.data?.banned, me.data?.deleted, me.data?.deactivated])
  useEffect(() => {
    if (!session || !me.data || me.data.banned || me.data.deleted || me.data.deactivated) return
    let canceled = false,
      dispose
    setupNotifications(session.user, me.data.notifications, navigate, me.refresh)
      .then((cleanup) => {
        if (canceled) cleanup()
        else dispose = cleanup
      })
      .catch(() => {})
    return () => {
      canceled = true
      dispose?.()
    }
  }, [
    session?.user.id,
    me.data?.banned,
    me.data?.deleted,
    me.data?.deactivated,
    me.data?.notifications?.enabled,
    me.data?.notifications?.windows_push,
    me.data?.notifications?.android_push,
    me.data?.notifications?.likes,
    me.data?.notifications?.reactions,
    me.data?.notifications?.comments,
    me.data?.notifications?.followers,
    me.data?.notifications?.requests,
    me.data?.notifications?.mentions,
    me.data?.notifications?.account,
  ])
  useEffect(() => {
    let live = true,
      waiting = false
    async function check() {
      if (waiting) return
      waiting = true
      try {
        const s = await status()
        if (live) {
          setService(s)
          setProblem('')
        }
      } catch (e) {
        if (live) setProblem(e.message)
      } finally {
        waiting = false
      }
    }
    check()
    const timer = setInterval(check, 30000)
    window.addEventListener('online', check)
    window.addEventListener('focus', check)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('online', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  useEffect(() => {
    if (!db) return
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') navigate('/reset-password', { replace: true })
    })
    const error = new URLSearchParams(window.location.search).get('error_description')
    if (error) notify(error)
    return () => subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!native && !desktop) return
    const dispose = (native ? import('./services/android') : import('./services/desktop')).then((m) =>
      m.setup(navigate, notify),
    )
    return () => {
      dispose.then((fn) => fn())
    }
  }, [])
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)')
    const update = (e) => setSystem(e.matches)
    m.addEventListener('change', update)
    return () => m.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    localStorage.theme = theme
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name=theme-color]').content = dark ? '#171e2a' : '#ffffff'
    if (native)
      import('@capacitor/status-bar').then(({ StatusBar, Style }) =>
        StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }),
      )
  }, [theme, dark])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => notify(''), 4200)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])
  useEffect(() => {
    if (!session) return
    const timer = setInterval(me.refresh, 30000)
    const remaining = Date.parse(me.data?.ban_until) - Date.now()
    const end = remaining > 0 && remaining < 2147483000 ? setTimeout(me.refresh, remaining + 500) : null
    window.addEventListener('focus', me.refresh)
    return () => {
      clearInterval(timer)
      clearTimeout(end)
      window.removeEventListener('focus', me.refresh)
    }
  }, [session?.user.id, me.data?.ban_until, me.refresh])
  if (problem)
    return (
      <main className="center">
        <img width="76" src="/cloud.png" alt="Cloudder" />
        <h1>Connection unavailable</h1>
        <p>{problem}</p>
        <button className="outline" onClick={() => window.location.reload()}>
          Try again
        </button>
        <a href={native ? 'https://cloudder.vercel.app/status' : '/status'}>Service status</a>
      </main>
    )
  if (!service || session === undefined || (session && me.loading)) return <Loading />
  const paused = service.active && !me.data?.admin
  const portal = adminPath && !session
  if (session && me.data?.deactivated) return <DeactivatedScreen refresh={me.refresh} />
  if (paused && !portal && !deletedNotice && !(session && (me.data?.banned || me.data?.deleted)))
    return (
      <main className="center">
        <img className="cloud" src="/cloud.png" alt="Cloudder" />
        <h1>Sorry for problems!</h1>
        <p>Our services is not available right now.</p>
        {service.announcement && <p>{service.announcement}</p>}
        <a href="https://cloudder.vercel.app/status">
          <em>Check status of cloudder</em>
        </a>
        {adminPath && session && <button onClick={signOut}>Sign out</button>}
      </main>
    )
  if (deletedNotice || (session && me.data?.deleted))
    return (
      <main className="center app-bg suspension-screen">
        <img className="cloud" src="/cloud.png" alt="Cloudder" />
        <h1>Account deleted</h1>
        <section className="panel cell stack moderation-note" role="alert">
          <ShieldAlert />
          <p>
            This Cloudder account has been deleted or is being permanently removed. Its access has ended.
          </p>
        </section>
        <button
          className="primary"
          onClick={() =>
            signOut()
              .catch(() => {})
              .then(() => {
                setDeletedNotice(false)
                window.location.assign('/login')
              })
          }
        >
          Return to sign in
        </button>
      </main>
    )
  if (session && me.data?.banned)
    return (
      <main className="center app-bg suspension-screen">
        <img className="cloud" src="/cloud.png" alt="Cloudder" />
        <h1>Account suspended</h1>
        <p>Your Cloudder access is currently restricted.</p>
        <section className="panel cell stack moderation-note" role="alert">
          <div className="row">
            <ShieldAlert />
            Account notice
          </div>
          <p className="body-text">{me.data.ban_reason || 'Your account has been suspended.'}</p>
          <p>
            {me.data.ban_until ? (
              <>
                Your profile will reopen on <strong>{stamp(me.data.ban_until)}</strong> (local time).
              </>
            ) : (
              'Your profile is closed until an administrator lifts the suspension.'
            )}
          </p>
          <small>Temporary username · {me.data.username}</small>
        </section>
        <div className="row wrap">
          <button className="outline" onClick={me.refresh} disabled={me.refreshing}>
            Check status
          </button>
          <button className="primary" onClick={() => signOut().catch((e) => notify(e.message))}>
            Sign out
          </button>
        </div>
        {toast && <p role="status">{toast}</p>}
      </main>
    )
  const home = session ? <Navigate to="/home" replace /> : <Auth />
  const protectedPage = !session ? (
    portal ? (
      <Auth admin />
    ) : (
      <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />
    )
  ) : me.error ? (
    <main className="center">
      <p>{me.error}</p>
      <button className="outline" onClick={me.refresh}>
        Try again
      </button>
      <button onClick={signOut}>Sign out</button>
    </main>
  ) : (
    <Result query={me}>
      {(user) => (
        <Suspense fallback={<Loading />}>
          {user.needs_setup ? (
            <AccountSetup />
          ) : adminPath ? (
            user.admin || user.moderator ? (
              <Admin />
            ) : (
              <Navigate to="/home" replace />
            )
          ) : (
            <Social />
          )}
        </Suspense>
      )}
    </Result>
  )
  return (
    <Context.Provider
      value={{
        me: me.data,
        refreshMe: me.refresh,
        session,
        theme,
        setTheme,
        dark,
        notify,
        hiddenWords: hiddenWords.data,
        refreshHiddenWords: hiddenWords.refresh,
        service,
        setService,
      }}
    >
      <Install />
      <Routes>
        <Route path="/" element={home} />
        {publicPaths.map((mode) => (
          <Route
            key={mode}
            path={'/' + mode}
            element={
              session && mode !== 'reset-password' ? (
                <Navigate to={location.state?.from || '/home'} replace />
              ) : (
                <Auth key={mode} mode={mode} />
              )
            }
          />
        ))}
        {['terms', 'privacy-policy', 'community-guidelines'].map((path) => (
          <Route
            key={path}
            path={'/' + path}
            element={
              <Suspense fallback={<Loading />}>
                <Legal page={path} />
              </Suspense>
            }
          />
        ))}
        <Route path="*" element={protectedPage} />
      </Routes>
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Application />
  </BrowserRouter>,
)
