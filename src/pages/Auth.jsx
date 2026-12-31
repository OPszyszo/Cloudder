import { useState, useRef, lazy, Suspense } from 'react'
import { ArrowLeft, ArrowRight, AtSign, Eye, EyeOff, LockKeyhole, Mail, MailCheck } from 'lucide-react'
import { Link, useNavigate, useLocation } from 'react-router-dom'

const Turnstile = lazy(() => import('@marsidev/react-turnstile').then((m) => ({ default: m.Turnstile })))
import { Brand, ErrorText, Footer, Submit, ThemeButton } from '../components/Base'
import { db, oauth, redirect, unwrap } from '../services/api'
import { useTask } from '../hooks/useData'

const titles = {
  login: ['Welcome back', 'Sign in to your Cloudder account.', 'Sign in'],
  register: [
    'Create an account',
    'Join Cloudder with your email or a social account.',
    'Create account',
  ],
  'forgot-password': [
    'Forgot password?',
    'Enter your email and we’ll send you a link to reset your password.',
    'Send reset link',
  ],
  'reset-password': ['Reset password', 'Choose a new password for your account.', 'Update password'],
  'verify-email': [
    'Check your inbox',
    'Follow the link in your email to verify your account.',
    'Resend email',
  ],
}
const captchaKey = import.meta.env.VITE_TURNSTILE_SITE_KEY
export default function Auth({ mode = 'login', admin = false }) {
  const [title, subtitle, button] = titles[mode],
    login = mode === 'login',
    register = mode === 'register',
    verify = mode === 'verify-email',
    reset = mode === 'reset-password'
  const { state } = useLocation(),
    navigate = useNavigate(),
    task = useTask()
  const [show, toggle] = useState(false),
    [notice, setNotice] = useState(''),
    [token, setToken] = useState(''),
    [termsAccepted, setTermsAccepted] = useState(false),
    challenge = useRef(null)
  function submit(e) {
    e.preventDefault()
    const { email, password, username, repeat, website, terms } = Object.fromEntries(
      new FormData(e.currentTarget),
    )
    task.run(async () => {
      setNotice('')
      if (register && (!termsAccepted || terms !== 'accepted'))
        throw Error('Accept the Terms and Community guidelines to create your account.')
      if (!reset && password && password.length > 128) throw Error('Enter up to 128 characters.')
      if (website || (captchaKey && !token && !reset)) throw Error('Complete the security check first.')
      if (!db) throw Error('Supabase is not configured.')
      const options = { captchaToken: token || undefined, emailRedirectTo: redirect('/home') }
      try {
        if (login) {
          unwrap(await db.auth.signInWithPassword({ email, password, options }))
          navigate(admin ? '/admin' : state?.from || '/home', { replace: true })
        } else if (register) {
          const result = unwrap(
            await db.auth.signUp({
              email,
              password,
              options: { ...options, data: { username: username.toLowerCase() } },
            }),
          )
          navigate(result.session ? '/home' : '/verify-email', { state: { email }, replace: true })
        } else if (verify) {
          unwrap(await db.auth.resend({ type: 'signup', email, options }))
          setNotice('If your address is pending verification, a new link is on its way.')
        } else if (reset) {
          if (password !== repeat) throw Error('The passwords do not match.')
          if (!(await db.auth.getSession()).data.session)
            throw Error('Open the link in your reset email or request another link.')
          unwrap(await db.auth.updateUser({ password }))
          navigate('/home', { replace: true })
        } else {
          unwrap(
            await db.auth.resetPasswordForEmail(email, {
              captchaToken: token || undefined,
              redirectTo: redirect('/reset-password'),
            }),
          )
          setNotice('If the account exists, a reset link is on its way. Check your inbox.')
        }
      } finally {
        challenge.current?.reset()
        setToken('')
      }
    })
  }
  return (
    <main className="entry">
      <section className="sky">
        <Brand />
        <h1>
          A cleaner social
          <br />
          experience.
        </h1>
        <img className="flight" src="/flight.svg" alt="" />
      </section>
      <section className="auth-side">
        <div className="entry-top">
          <Brand />
          <ThemeButton />
        </div>
        <div className="auth-body">
          {verify && <MailCheck className="accent" size={38} />}
          <h2>{admin ? 'Administrator sign in' : title}</h2>
          <p>{subtitle}</p>
          <form onSubmit={submit} className="stack">
            <input
              type="text"
              tabIndex={-1}
              name="website"
              aria-hidden="true"
              autoComplete="off"
              className="trap"
            />
            {register && (
              <label className="field">
                Username
                <div className="input">
                  <AtSign />
                  <input
                    name="username"
                    autoComplete="username"
                    required
                    pattern="[a-zA-Z0-9_]{3,24}"
                    title="3–24 letters, numbers or underscores"
                    placeholder="Choose a username"
                  />
                </div>
              </label>
            )}
            {!reset && (
              <label className="field">
                Email address
                <div className="input">
                  <Mail />
                  <input
                    name="email"
                    type="email"
                    defaultValue={state?.email}
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                  />
                </div>
              </label>
            )}
            {(login || register || reset) && (
              <div className="field">
                <div className="row between">
                  <label htmlFor="password">{reset ? 'New password' : 'Password'}</label>
                  {login && <Link to="/forgot-password">Forgot password?</Link>}
                </div>
                <div className="input">
                  <LockKeyhole />
                  <input
                    id="password"
                    name="password"
                    type={show ? 'text' : 'password'}
                    required
                    minLength={login ? 1 : 8}
                    maxLength={128}
                    autoComplete={login ? 'current-password' : 'new-password'}
                    placeholder={login ? 'Enter your password' : 'At least 8 characters'}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={show ? 'Hide password' : 'Show password'}
                    onClick={() => toggle(!show)}
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </div>
            )}
            {reset && (
              <label className="field">
                Confirm password
                <input type="password" name="repeat" required autoComplete="new-password" />
              </label>
            )}
            {register && (
              <div className="check terms-consent">
                <input
                  id="terms-consent"
                  name="terms"
                  value="accepted"
                  type="checkbox"
                  required
                  checked={termsAccepted}
                  onChange={(event) => setTermsAccepted(event.target.checked)}
                />
                <span>
                  <label htmlFor="terms-consent">I agree to the </label>
                  <Link to="/terms" target="_blank" rel="noopener noreferrer">
                    Terms
                  </Link>{' '}
                  and{' '}
                  <Link to="/community-guidelines" target="_blank" rel="noopener noreferrer">
                    Community guidelines
                  </Link>
                  .
                </span>
              </div>
            )}
            {captchaKey && !reset && (
              <Suspense fallback={<p>Loading security check…</p>}>
                <Turnstile
                  ref={challenge}
                  siteKey={captchaKey}
                  onSuccess={setToken}
                  onExpire={() => setToken('')}
                  options={{ size: 'flexible' }}
                />
              </Suspense>
            )}
            <ErrorText text={task.error} />
            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}
            <Submit busy={task.busy}>
              {button}
              {!task.busy && <ArrowRight size={18} />}
            </Submit>
          </form>
          {login || register ? (
            <>
              <div className="divider">or continue with</div>
              <div className="providers">
                {['Google', 'Discord'].map((name) => (
                  <button
                    key={name}
                    className="outline"
                    disabled={task.busy}
                    onClick={() => task.run(() => oauth(name.toLowerCase()))}
                  >
                    <img width="20" height="20" alt="" src={'/' + name.toLowerCase() + '.svg'} />
                    {name}
                  </button>
                ))}
              </div>
              <p className="switch">
                {login ? 'Don’t have an account?' : 'Already have an account?'}{' '}
                <Link to={login ? '/register' : '/login'}>{login ? 'Sign up' : 'Sign in'}</Link>
              </p>
            </>
          ) : (
            <div className="switch">
              <Link className="row" to={reset ? '/forgot-password' : '/login'}>
                <ArrowLeft size={16} />
                {reset ? 'Request a new link' : 'Back to sign in'}
              </Link>
            </div>
          )}
        </div>
        <Footer />
      </section>
    </main>
  )
}
