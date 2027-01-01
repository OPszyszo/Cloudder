import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bell, CheckCheck, Settings } from 'lucide-react'
import { Avatar, Person, Name } from '../components/People'
import { stamp } from '../utils/dates'
import { ErrorText, Pager, Result } from '../components/Base'
import { useApp, useTask } from '../hooks/useData'
import { usePage } from '../hooks/usePage'
import { action, native } from '../services/api'
import ContentFilter from '../components/ContentFilter'
import AccountNotice from '../components/AccountNotice'
import SystemMessage from '../components/SystemMessage'
import { CollaborationInvitations } from '../components/Collaborators'
export default function Notifications() {
  const [params, setParams] = useSearchParams(),
    [selected, setSelected] = useState(null),
    [message, setMessage] = useState(null),
    messageId =
      message || (/^[0-9a-f-]{36}$/i.test(params.get('message') || '') ? params.get('message') : null),
    noticeId =
      selected || (/^[0-9a-f-]{36}$/i.test(params.get('notice') || '') ? params.get('notice') : null),
    { refreshMe } = useApp(),
    task = useTask(),
    requests = usePage('requests'),
    notes = usePage('notifications')
  function respond(kind, id) {
    task.run(async () => {
      await action(kind, { id })
      requests.refresh()
      notes.refresh()
      refreshMe()
    })
  }
  return (
    <>
      <div className="heading row between">
        <h1>Notifications</h1>
        <Link to="/settings/notifications" aria-label="Notification preferences" className="icon">
          <Settings />
        </Link>
      </div>
      <ErrorText text={task.error} />
      <CollaborationInvitations />
      <Result query={requests}>
        {() =>
          !!(requests.items.length || requests.pager.page) && (
            <section className="panel list">
              <h3 className="cell">Follow requests</h3>
              {requests.items.map((u) => (
                <div className="cell row between wrap" key={u.id}>
                  <Person user={u} />
                  <div className="row">
                    <button
                      className="outline"
                      disabled={task.busy}
                      onClick={() => respond('decline', u.id)}
                    >
                      Decline
                    </button>
                    <button
                      className="primary"
                      disabled={task.busy}
                      onClick={() => respond('approve', u.id)}
                    >
                      Approve
                    </button>
                  </div>
                </div>
              ))}
              <Pager {...requests.pager} />
            </section>
          )
        }
      </Result>
      <Result query={notes}>
        {() => (
          <section className="panel list">
            {(notes.items.some((n) => !n.seen) || notes.pager.more) && (
              <button className="cell accent" disabled={task.busy} onClick={() => respond('seen')}>
                <CheckCheck />
                Mark all as read
              </button>
            )}
            {notes.items.map((n) => (
              <ContentFilter key={n.id} text={n.details} type="notifications">
                <Link
                  className={'row cell notification' + (n.seen ? '' : ' unread')}
                  key={n.id}
                  target={n.release_url ? '_blank' : undefined}
                  rel={n.release_url ? 'noreferrer' : undefined}
                  onClick={
                    n.admin_message_id
                      ? (event) => {
                          event.preventDefault()
                          setMessage(n.id)
                        }
                      : /^Account warning\. /i.test(n.details)
                        ? (event) => {
                            event.preventDefault()
                            setSelected(n.id)
                          }
                        : n.release_url && native
                          ? (event) => {
                              event.preventDefault()
                              import('@capacitor/browser').then(({ Browser }) =>
                                Browser.open({ url: n.release_url }),
                              )
                            }
                          : undefined
                  }
                  to={
                    n.admin_message_id
                      ? '/notifications?message=' + n.id
                      : /^Account warning\. /i.test(n.details)
                        ? '/notifications?notice=' + n.id
                        : /^https:\/\/github\.com\/OPszyszo\/Cloudder\/releases\/tag\/[^\s]+$/.test(
                              n.release_url || '',
                            )
                          ? n.release_url
                          : n.post_id
                            ? '/post/' + n.post_id
                            : n.user
                              ? '/@' + n.user.username
                              : /sign-in|Security alert:/i.test(n.details)
                                ? '/settings/security'
                                : /^Your post was /i.test(n.details)
                                  ? '/pending'
                                  : '/settings/account'
                  }
                >
                  {n.user ? (
                    <Avatar user={n.user} />
                  ) : (
                    <img src="/cloud.png" width="42" alt="Cloudder" />
                  )}
                  <div>
                    {n.admin_message_id && (
                      <small className="system-message-label">System notification · Cloudder team</small>
                    )}
                    {n.user && <Name user={n.user} compact />} {n.details}
                    <small>{stamp(n.created_at)}</small>
                  </div>
                </Link>
              </ContentFilter>
            ))}
            {!notes.items.length && (
              <div className="empty">
                <Bell />
                <h3>No notifications yet</h3>
              </div>
            )}
            <Pager {...notes.pager} />
          </section>
        )}
      </Result>
      {!messageId && noticeId && (
        <AccountNotice
          id={noticeId}
          close={() => {
            setSelected(null)
            setParams({}, { replace: true })
          }}
        />
      )}
      {messageId && (
        <SystemMessage
          id={messageId}
          close={() => {
            setMessage(null)
            setSelected(null)
            setParams({}, { replace: true })
          }}
        />
      )}
    </>
  )
}
