import { useState } from 'react'
import { Link } from 'react-router-dom'
import { UserPlus, X } from 'lucide-react'
import { action } from '../services/api'
import { useApp, useDelay, useTask } from '../hooks/useData'
import { usePage, useRead } from '../hooks/usePage'
import { ErrorText, Modal, Pager, Result } from './Base'
import { Person } from './People'

export function CollaboratorPicker({ post, selected, onChange, disabled = false, onInvite }) {
  const [text, setText] = useState(''),
    q = useDelay(text.trim()),
    results = useRead('collaboration_candidates', { q, post }, q.length >= 2 && !disabled)
  return (
    <div className="stack collaborator-picker">
      {!!selected?.length && (
        <div className="row wrap">
          {selected.map((user) => (
            <button
              type="button"
              className="outline"
              key={user.id}
              disabled={disabled}
              onClick={() => onChange(selected.filter((u) => u.id !== user.id))}
            >
              @{user.username}
              <X size={14} />
              <span className="sr-only">Remove collaborator</span>
            </button>
          ))}
        </div>
      )}
      <label className="field">
        Find collaborators
        <input
          value={text}
          maxLength={120}
          placeholder="Search by username or name"
          disabled={disabled || selected?.length >= 3}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <small>
        Up to three collaborators. Invitations require acceptance. Private accounts must follow one
        another.
      </small>
      {q.length >= 2 && !disabled && (
        <Result query={results}>
          {() => (
            <div className="stack">
              {(results.data || [])
                .filter((u) => !selected?.some((s) => s.id === u.id))
                .slice(0, 12)
                .map((user) => (
                  <div className="row between" key={user.id}>
                    <Person user={user} />
                    <button
                      type="button"
                      className="outline"
                      disabled={disabled}
                      onClick={() => {
                        if (onInvite) onInvite(user)
                        else {
                          onChange([...selected, user])
                          setText('')
                        }
                      }}
                    >
                      <UserPlus size={16} />
                      {onInvite ? 'Invite' : 'Add'}
                    </button>
                  </div>
                ))}
              {!results.data?.length && (
                <small>No eligible accounts found. Try a more specific name.</small>
              )}
            </div>
          )}
        </Result>
      )}
    </div>
  )
}

export function CollaborationManager({ post, close, refresh }) {
  const members = useRead('collaboration_members', { post: post.id }),
    task = useTask()
  function change(kind, user) {
    task.run(async () => {
      await action(kind, { id: post.id, user_id: user.id })
      members.refresh()
      refresh()
    })
  }
  return (
    <Modal title="Post collaborators" close={close}>
      <div className="stack">
        <Result query={members}>
          {() => (
            <>
              {members.data.map(({ user, status }) => (
                <div className="row between wrap" key={user.id}>
                  <Person user={user}>
                    <small>{status === 'pending' ? 'Invitation pending' : 'Collaborator'}</small>
                  </Person>
                  <button disabled={task.busy} onClick={() => change('remove_collaborator', user)}>
                    Remove
                  </button>
                </div>
              ))}
              {members.data.length < 3 && (
                <CollaboratorPicker
                  key={members.data.length}
                  post={post.id}
                  disabled={task.busy}
                  onInvite={(user) => change('invite_collaborator', user)}
                />
              )}
              {!members.data.length && <small>No collaborators yet.</small>}
            </>
          )}
        </Result>
        <ErrorText text={task.error} />
      </div>
    </Modal>
  )
}

export function CollaborationInvitations() {
  const invitations = usePage('collaboration_invites'),
    task = useTask(),
    { refreshMe } = useApp()
  return (
    <Result query={invitations}>
      {() =>
        !!(invitations.items.length || invitations.pager.page) && (
          <section className="panel list" aria-label="Collaboration invitations">
            <h3 className="cell">Collaboration invitations</h3>
            {invitations.items.map((invite) => (
              <div className="cell stack" key={invite.post_id}>
                <Person user={invite.user} />
                <Link to={'/post/' + invite.post_id}>{invite.body || 'View post with images'}</Link>
                <div className="row wrap">
                  {['decline', 'accept'].map((response) => (
                    <button
                      key={response}
                      className={response === 'accept' ? 'primary' : 'outline'}
                      disabled={task.busy}
                      onClick={() =>
                        task.run(async () => {
                          await action(response + '_collaboration', { id: invite.post_id })
                          invitations.refresh()
                          refreshMe()
                        })
                      }
                    >
                      {response === 'accept' ? 'Accept collaboration' : 'Decline collaboration'}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <ErrorText text={task.error} />
            <Pager {...invitations.pager} />
          </section>
        )
      }
    </Result>
  )
}
