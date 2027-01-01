import { createLucideIcon } from 'lucide-react'
// Brand marks use Lucide's custom icon renderer to match the interface.
const Youtube = createLucideIcon('CloudderYoutube', [
  ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 4, key: 'frame' }],
  ['path', { d: 'm10 9 5 3-5 3z', key: 'play' }],
])
const Twitch = createLucideIcon('CloudderTwitch', [
  ['path', { d: 'M4 3h17v12l-5 5h-5l-4 3v-3H3V7z', key: 'frame' }],
  ['path', { d: 'M10 7v6m6-6v6', key: 'bars' }],
])
export function PlatformIcon({ platform }) {
  const Icon = platform === 'youtube' ? Youtube : Twitch
  return <Icon size={18} aria-hidden="true" />
}
