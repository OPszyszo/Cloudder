import { useState } from 'react'
import { Download, X } from 'lucide-react'
import { native } from '../services/api'
export default function Install() {
  const [hide, set] = useState(localStorage.hideApp === '1')
  const url = import.meta.env.VITE_ANDROID_APK_URL || '/download'
  if (
    native ||
    hide ||
    !/Android/i.test(navigator.userAgent) ||
    !url ||
    !/^(https:\/\/|\/(?!\/))/.test(url)
  )
    return null
  return (
    <aside className="install">
      <div>
        <strong>Get the Cloudder app</strong>
        <p>Open the downloaded APK and follow Android’s installation prompts.</p>
      </div>
      <a className="primary" href={url}>
        <Download />
        Download
      </a>
      <button
        className="icon"
        aria-label="Dismiss"
        onClick={() => {
          set(true)
          localStorage.hideApp = '1'
        }}
      >
        <X />
      </button>
    </aside>
  )
}
