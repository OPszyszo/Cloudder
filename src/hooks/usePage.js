import { useState } from 'react'
import { useData } from './useData'
export const useRead = (section, filters = {}, enabled = true) =>
  useData('read_data', { section, filters }, enabled)
export function usePage(section, filters = {}) {
  const [page, set] = useState(0)
  const result = useRead(section, { ...filters, page })
  const setPage = (value) => {
    set(value)
    window.scrollTo(0, 0)
  }
  return {
    ...result,
    items: result.data?.slice(0, 12) || [],
    pager: { page, setPage, more: result.data?.length > 12 },
  }
}
// New lists use keyset pagination: only one bounded page is kept in memory.
export function useCursor(section, filters = {}, field = 'created_at') {
  const [history, setHistory] = useState([{}])
  const page = history.length - 1
  const result = useRead(section, { ...filters, ...history[page] })
  const items = result.data?.slice(0, 12) || []
  return {
    ...result,
    items,
    pager: {
      page,
      more: result.data?.length > 12,
      setPage(next) {
        if (next < page) setHistory(history.slice(0, -1))
        else if (items.length) {
          const last = items.at(-1)
          setHistory([
            ...history,
            field === 'domain'
              ? { after_domain: last.domain }
              : {
                  before_time: last[field],
                  before_id: last.id,
                  ...(field === 'published_on' ? { before_version: last.sort_version } : {}),
                },
          ])
        }
      },
    },
  }
}
