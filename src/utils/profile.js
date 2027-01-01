const hosts = {
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
  twitch: ['twitch.tv', 'www.twitch.tv'],
}
export const characterCount = (text) => Array.from(text || '').length
export function socialURL(value, platform) {
  const text = value.trim()
  if (!text) return ''
  let url
  try {
    url = new URL(text)
  } catch {
    throw Error('Enter a complete ' + (platform === 'youtube' ? 'YouTube' : 'Twitch') + ' URL.')
  }
  const authority = text
    .replace(/^https?:\/\//i, '')
    .split(/[/?#]/)[0]
    .toLowerCase()
  if (
    text.length > 2048 ||
    !/^https?:\/\//i.test(text) ||
    /[\s\\\u0000-\u001f\u007f]/.test(text) ||
    /%(?![0-9a-f]{2})/i.test(text) ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !hosts[platform]?.includes(url.hostname) ||
    !hosts[platform].includes(authority)
  ) {
    throw Error(
      'Use a valid ' +
        (platform === 'youtube' ? 'YouTube' : 'Twitch') +
        ' HTTP(S) URL from the supported platform.',
    )
  }
  return url.href
}
