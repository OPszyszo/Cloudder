import { useState } from 'react'
import { EyeOff } from 'lucide-react'
import { useApp } from '../hooks/useData'

export function matchesHidden(text, config, type, now = Date.now()) {
  if (!config?.preferences?.[type]) return false
  return (
    config.words?.some(
      (word) =>
        (!word.expires_at || Date.parse(word.expires_at) > now) &&
        text.toLocaleLowerCase().includes(word.phrase.toLocaleLowerCase()),
    ) || false
  )
}
export default function ContentFilter({ text, type = 'posts', children }) {
  const { hiddenWords } = useApp(),
    [revealed, setRevealed] = useState(false)
  if (revealed || !matchesHidden(text || '', hiddenWords, type)) return children
  return (
    <div className={'hidden-content ' + (hiddenWords.preferences.mode === 'hide' ? 'collapsed' : '')}>
      <EyeOff size={18} />
      <span>
        {hiddenWords.preferences.mode === 'hide'
          ? 'Filtered ' + (type === 'comments' ? 'comment' : 'post')
          : 'Hidden content'}
      </span>
      <button className="outline" onClick={() => setRevealed(true)}>
        Reveal
      </button>
    </div>
  )
}
