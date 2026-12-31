const endpoint = 'https://api.github.com/repos/OPszyszo/Cloudder/releases/latest'
export function normalizeRelease(data) {
  if (!data || data.draft || data.prerelease) return null
  const version = /^v?([0-9]{1,6})[.]([0-9]{1,6})(?:[.]([0-9]{1,6}))?$/.exec(data.tag_name || '')
  if (
    !version ||
    !Number.isSafeInteger(data.id) ||
    data.id <= 0 ||
    !String(data.html_url || '').startsWith('https://github.com/OPszyszo/Cloudder/releases/tag/')
  )
    return null
  return {
    id: data.id,
    version: [version[1], version[2], version[3] || '0'].map(Number).join('.'),
    name: String(data.name || data.tag_name).slice(0, 160),
    url: data.html_url,
  }
}
export async function checkRelease(admin, uid, platform, version) {
  if (
    !['windows', 'android'].includes(platform) ||
    !/^[0-9]{1,6}[.][0-9]{1,6}[.][0-9]{1,6}$/.test(version || '')
  )
    throw Error('Invalid app version')
  const claim = await admin.rpc('claim_release_check')
  if (claim.error) throw claim.error
  if (claim.data) {
    try {
      const response = await fetch(endpoint, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Cloudder-Release-Check',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(10000),
      })
      if (response.ok || response.status === 404) {
        const item = response.ok ? normalizeRelease(await response.json()) : null
        const saved = await admin.rpc('cache_github_release', { item })
        if (saved.error) throw saved.error
      }
    } catch (error) {
      console.error('Release refresh failed', error.name)
    }
  }
  const notice = await admin.rpc('notify_github_release', {
    recipient_id: uid,
    installed_version: version,
    app_platform: platform,
  })
  if (notice.error) throw notice.error
  return notice.data
}
