import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  Monitor,
  Smartphone,
  BadgeCheck,
  Globe,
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
                file: 'Cloudder-Windows-x64.exe',
                hint: 'Portable app · No installation needed',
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
                {release?.[key] && (
                  <details>
                    <summary>
                      File information
                      <ChevronDown size={14} />
                    </summary>
                    <div className="file-details">
                      <span>Version {release[key].version}</span>
                      <span>SHA-256</span>
                      <code>{release[key].sha256}</code>
                    </div>
                  </details>
                )}
              </section>
            ))}
          </div>
          <div className="download-reassurance">
            <BadgeCheck size={18} />
            <p>One account. The same Cloudder on every screen.</p>
          </div>
          <section className="download-help">
            <h2>A few things before you start</h2>
            <div>
              <h3>On Windows</h3>
              <p>
                Save and open Cloudder.exe. It uses Microsoft Edge WebView2, included on most Windows
                PCs. If it is missing, the app offers Microsoft's official download page. This build is
                unsigned, so Windows may ask you to confirm the publisher.
              </p>
            </div>
            <div>
              <h3>On Android</h3>
              <p>
                Open the downloaded APK and follow Android's installation prompts. You may need to allow
                installation from your browser. This is a test build, signed with the development key.
              </p>
            </div>
            <div>
              <h3>On Discord</h3>
              <p>
                Keep the Discord desktop app running to show your Cloudder activity. You can turn sharing
                off in the Windows app's Cloudder menu.
              </p>
            </div>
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
