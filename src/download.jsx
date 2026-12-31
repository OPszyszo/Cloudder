import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  Monitor,
  Smartphone,
  BadgeCheck,
  Globe,
  Bell,
  MessagesSquare,
  ShieldCheck,
  Sparkles,
  Check,
  ChevronDown,
} from 'lucide-react'
import { ThemeButton } from './components/Base'
import { Context } from './hooks/useData'
import './styles/base.css'
import './styles/download.css'

function Downloads() {
  const [theme, setTheme] = useState(localStorage.theme || 'system')
  const [system, setSystem] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const [release, setRelease] = useState(null)
  const [installFor, setInstallFor] = useState('windows')
  const installSteps =
    installFor === 'windows'
      ? [
          ['Download the installer', 'Save Cloudder-Setup-x64.exe to your computer.'],
          [
            'Make it yours',
            'Open the installer and follow the steps. Cloudder adds a Start menu shortcut and an uninstaller.',
          ],
          [
            'Sign in and settle in',
            'Open Cloudder from Start and sign in. Your posts, follows and account are ready for you.',
          ],
        ]
      : [
          ['Get the APK', 'Download Cloudder-Android.apk on your Android phone.'],
          [
            'Install Cloudder',
            'Open the APK and follow Android’s prompts. Allow installation from your browser if your phone asks.',
          ],
          [
            'Bring your people along',
            'Open Cloudder and sign in with your existing account, or create one to get started.',
          ],
        ]
  const dark = theme === 'dark' || (theme === 'system' && system)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const update = (e) => setSystem(e.matches)
    media.addEventListener('change', update)
    fetch('/downloads/releases.json', { cache: 'no-store' })
      .then((r) => {
        if (r.ok) return r.json()
        throw Error('Unavailable')
      })
      .then(setRelease)
      .catch(() => setRelease(false))
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    localStorage.theme = theme
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name=theme-color]').content = dark ? '#171e2a' : '#ffffff'
  }, [theme, dark])
  return (
    <Context.Provider value={{ dark, setTheme }}>
      <div className="download-page">
        <header className="download-nav">
          <a className="brand" href="/">
            <img src="/cloud.png" alt="" />
            Cloudder
          </a>
          <div className="row">
            <a href="/login">
              Sign in <ArrowRight size={16} />
            </a>
            <ThemeButton />
          </div>
        </header>
        <main>
          <section className="download-intro">
            <span className="download-eyebrow">CLOUDDER, WITH YOU</span>
            <h1>
              A little more room
              <br />
              for real connection.
            </h1>
            <p>
              Your people, your posts, your pace.
              <br className="desktop-break" /> Take the same cleaner social experience to your desktop or
              phone.
            </p>
          </section>
          <div className="download-cards">
            {[
              {
                key: 'windows',
                name: 'Windows',
                Icon: Monitor,
                caption: 'Make yourself at home.',
                body: 'Your Cloudder, in a dedicated desktop window. The familiar design, with Discord Rich Presence built in.',
                requirements: 'Windows 10 or 11 · 64-bit',
                file: 'Cloudder-Setup-x64.exe',
                hint: 'Windows installer · Includes uninstaller',
              },
              {
                key: 'android',
                name: 'Android',
                Icon: Smartphone,
                caption: 'A cleaner feed, to go.',
                body: 'Stay close to your community with the Cloudder app. The same people and posts, wherever you are.',
                requirements: 'Android 7.0 or newer',
                file: 'Cloudder-Android.apk',
                hint: 'APK · Current Android test build',
              },
            ].map(({ key, name, Icon, caption, body, requirements, file, hint }) => (
              <section className="download-card" key={key}>
                <span className="platform-icon">
                  <Icon size={30} />
                </span>
                <div>
                  <h2>Cloudder for {name}</h2>
                  <p className="platform-caption">{caption}</p>
                </div>
                <p className="download-description">{body}</p>
                <small>{requirements}</small>
                {release?.[key] ? (
                  <a className="primary" href={'/downloads/' + file} download={file}>
                    <ArrowDownToLine size={18} />
                    Download for {name}
                  </a>
                ) : (
                  <button className="primary" disabled>
                    {release === null ? 'Checking download…' : 'Download unavailable'}
                  </button>
                )}
                <small className="download-file">
                  {hint}
                  {release?.[key] && <> · {(release[key].bytes / 1048576).toFixed(1)} MB</>}
                </small>
                {release?.[key] && <small>Version {release[key].version}</small>}
              </section>
            ))}
          </div>
          <div className="download-reassurance">
            <BadgeCheck size={18} />
            <p>One account. The same Cloudder on every screen.</p>
          </div>
          {release?.windows?.notes?.length > 0 && (
            <section className="download-update" aria-labelledby="update-title">
              <span className="update-icon">
                <Sparkles size={22} />
              </span>
              <div>
                <span className="download-eyebrow">A LITTLE BETTER, EVERY UPDATE</span>
                <h2 id="update-title">New in Windows {release.windows.version}</h2>
                <ul>
                  {release.windows.notes.map((note) => (
                    <li key={note}>
                      <Check size={16} />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
          <section className="download-features" aria-labelledby="features-title">
            <div className="download-section-heading">
              <span className="download-eyebrow">FEELS LIKE YOUR CLOUDDER</span>
              <h2 id="features-title">Everything you came for.</h2>
              <p>A familiar place for your people, wherever you open it.</p>
            </div>
            <div className="download-feature-grid">
              {[
                [
                  MessagesSquare,
                  'Your community, together',
                  'Post, reply and follow the people and hashtags you care about. One account keeps it all together.',
                ],
                [
                  Bell,
                  'Stay in the loop',
                  'Find replies, follows and new app releases in Notifications. Choose the categories that matter to you.',
                ],
                [
                  ShieldCheck,
                  'A feed that feels right',
                  'Manage connected accounts, filter hidden words and review your active sessions from Settings.',
                ],
              ].map(([Icon, title, body]) => (
                <article key={title}>
                  <Icon size={24} />
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              ))}
            </div>
          </section>
          <section className="download-install" aria-labelledby="install-title">
            <div className="download-install-header">
              <div>
                <span className="download-eyebrow">A FEW EASY STEPS</span>
                <h2 id="install-title">Make yourself at home.</h2>
              </div>
              <div className="download-platform-picker" role="group" aria-label="Installation platform">
                <button
                  type="button"
                  aria-pressed={installFor === 'windows'}
                  onClick={() => setInstallFor('windows')}
                >
                  <Monitor size={16} />
                  Windows
                </button>
                <button
                  type="button"
                  aria-pressed={installFor === 'android'}
                  onClick={() => setInstallFor('android')}
                >
                  <Smartphone size={16} />
                  Android
                </button>
              </div>
            </div>
            <ol className="download-steps">
              {installSteps.map(([title, body], i) => (
                <li key={title}>
                  <span className="download-step-number">0{i + 1}</span>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </li>
              ))}
            </ol>
            <p className="download-install-note">
              {installFor === 'windows'
                ? 'This Windows build is unsigned, so Windows may show a publisher notice. Cloudder uses Microsoft Edge WebView2; if it is missing, the app links to Microsoft’s official download.'
                : 'The Android APK is a test build signed with the development key. To keep your data, install updates over your existing Cloudder app.'}
            </p>
          </section>
          <section className="download-faq" aria-labelledby="faq-title">
            <h2 id="faq-title">A few things you might wonder.</h2>
            {[
              [
                'Can I use my existing account?',
                'Yes. Sign in with the same Cloudder account on Windows, Android and the web. Your profile, posts and follows stay with you.',
              ],
              [
                'What happens when I close the Windows window?',
                'The X button keeps Cloudder running in the notification area and sends a background notice. Click its tray icon to reopen it, or right-click the icon and choose Exit to close Cloudder completely.',
              ],
              [
                'Why does sign-in open my browser?',
                'Google and Discord open their sign-in page in your browser. Start from the Cloudder app and accept the prompt to return to Cloudder after signing in.',
              ],
              [
                'How do I control Discord activity?',
                'Keep the Discord desktop app running. In Cloudder for Windows, press Alt + Space or right-click the title bar and choose Share activity on Discord. The timer starts when Cloudder launches.',
              ],
              [
                'How do I get the next update?',
                'Windows and Android check for newer stable GitHub Releases while the app is running. Find the release in Notifications, then download and install the update.',
              ],
            ].map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <ChevronDown size={18} />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </section>
          <a className="download-web" href="/home">
            <Globe size={18} />
            Prefer your browser? Open Cloudder
            <ArrowRight size={16} />
          </a>
        </main>
        <footer>
          <a href="/terms">Terms</a>
          <a href="/privacy-policy">Privacy</a>
          <a href="/community-guidelines">Community guidelines</a>
          <a href="/status">Status</a>
        </footer>
      </div>
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')).render(<Downloads />)
