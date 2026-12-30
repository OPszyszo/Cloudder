import { useState } from 'react'
import { useData } from './useData'
export const useRead = (section, filters = {}) => useData('read_data', { section, filters })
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
