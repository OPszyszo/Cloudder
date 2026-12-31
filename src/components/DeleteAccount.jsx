import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Modal, Field, Submit, ErrorText } from './Base'
import { useApp, useTask } from '../hooks/useData'
import { edge } from '../services/api'

export default function DeleteAccount({ user, refresh }) {
  const { me, notify } = useApp(),
    task = useTask(),
    [open, setOpen] = useState(false)
  if (!me.admin || user.id === me.id || user.roles?.includes('admin')) return null
  return (
    <>
      <button className="outline danger" onClick={() => setOpen(true)}>
        <Trash2 />
        Delete account
      </button>
      {open && (
        <Modal
          title="Delete this account?"
          close={() => {
            if (!task.busy) setOpen(false)
          }}
        >
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault()
              const confirmation = new FormData(event.currentTarget).get('confirmation')
              task.run(async () => {
                await edge({ operation: 'admin_delete', id: user.id, confirmation })
                setOpen(false)
                refresh()
                notify('Account permanently deleted.')
              })
            }}
          >
            <strong>@{user.username}</strong>
            <p>
              This permanently deletes the account, posts, comments, connections and uploaded media. All
              devices lose access. This cannot be undone.
            </p>
            <Field
              label="Type DELETE to confirm"
              name="confirmation"
              pattern="DELETE"
              required
              autoComplete="off"
            />
            <ErrorText text={task.error} />
            <Submit busy={task.busy}>Permanently delete account</Submit>
          </form>
        </Modal>
      )}
    </>
  )
}
