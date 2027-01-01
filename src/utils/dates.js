const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
export function stamp(value) {
  return dateFormat.format(new Date(value))
}
export function localDate(value) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
// Build each local midnight independently: a daylight-saving day need not be 24h.
export function dateBounds(from, to = from) {
  function parse(value) {
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value || ''))
      throw Error('Choose a complete date or range.')
    const [year, month, day] = value.split('-').map(Number)
    const date = new Date(0)
    date.setFullYear(year, month - 1, day)
    date.setHours(0, 0, 0, 0)
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day)
      throw Error('Choose a valid date.')
    return date
  }
  const start = parse(from),
    end = parse(to)
  if (end < start) throw Error('The end date must be on or after the start date.')
  end.setDate(end.getDate() + 1)
  return { date_from: start.toISOString(), date_until: end.toISOString() }
}
