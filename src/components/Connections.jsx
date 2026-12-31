import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { rpc } from '../services/api'
import { ErrorText, Modal } from './Base'

export default function Connections({ user, type, close }) {
  const [cursors, setCursors] = useState([null]),
    [page, setPage] = useState(0)
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let live = true
    setState({ loading: true })
    rpc('read_data', {
      section: type + '_list',
      filters: { username: user.username, cursor: cursors[page] },
    }).then(
      (items) => {
        if (live) setState({ items })
      },
      (error) => {
        if (live) setState({ error: error.message })
      },
    )
    return () => {
      live = false
    }
  }, [user.username, type, page, cursors])
  const items = state.items?.slice(0, 12) || []
  return (
    <Modal title={type === 'followers' ? 'Followers' : 'Following'} close={close}>
      <div className="stack connection-list">
        <p>@{user.username}</p>
        {state.loading && <p role="status">Loading accounts…</p>}
        <ErrorText text={state.error} />
        {items.map((person) => (
          <Link
            key={person.id}
            to={'/@' + person.username}
            onClick={close}
            className="connection-person"
          >
            <strong>{person.display_name}</strong>
            <small>@{person.username}</small>
          </Link>
        ))}
        {state.items && !items.length && <p>No accounts to show.</p>}
        <div className="row between">
          <button
            className="outline"
            disabled={!page || state.loading}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span>Page {page + 1}</span>
          <button
            className="outline"
            disabled={state.loading || !(state.items?.length > 12)}
            onClick={() => {
              setCursors([...cursors.slice(0, page + 1), items.at(-1).id])
              setPage(page + 1)
            }}
          >
            Next
          </button>
        </div>
      </div>
    </Modal>
  )
}
