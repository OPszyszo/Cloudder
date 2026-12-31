import { useState } from 'react'
import { Ban, History, TriangleAlert, ShieldCheck } from 'lucide-react'
import { Modal, Field, Submit, ErrorText, Pager, Result } from './Base'
import { action } from '../services/api'
import { useApp, useTask } from '../hooks/useData'
import { usePage } from '../hooks/usePage'
import { localDate, stamp } from '../utils/dates'

const titles = { warn: 'Send warning', ban: 'Ban account', unban: 'Lift ban' }
const saved = { warn: 'Warning sent.', ban: 'Account suspended.', unban: 'Ban lifted.' }
const events = { warn: 'Warning sent', ban: 'Account suspended', unban: 'Ban lifted' }

export default function Moderation({ user, refresh }) {
  const [active, open] = useState(null)
  const close = () => open(null)
  const protectedUser = user.roles.includes('admin')
  return (
    <>
      {user.banned && (
        <small className="danger">
          {user.ban_until ? 'Banned until ' + stamp(user.ban_until) : 'Banned indefinitely'}
        </small>
      )}
      <div className="row wrap">
        {!protectedUser &&
          (user.banned ? (
            <button className="outline" onClick={() => open('unban')}>
              <ShieldCheck />
              Unban
            </button>
          ) : (
            <>
              <button className="outline" onClick={() => open('warn')}>
                <TriangleAlert />
                Warn
              </button>
              <button className="outline danger" onClick={() => open('ban')}>
                <Ban />
                Ban
              </button>
            </>
          ))}
        <button className="outline" onClick={() => open('history')}>
          <History />
          History · {user.warnings} {user.warnings === 1 ? 'warning' : 'warnings'}
        </button>
      </div>
      {active === 'history' ? (
        <HistoryDialog user={user} close={close} />
      ) : (
        active && <Decision kind={active} user={user} close={close} refresh={refresh} />
      )}
    </>
  )
}

function HistoryDialog({ user, close }) {
  const q = usePage('admin_history', { user: user.id })
  return (
    <Modal title="Moderation history" close={close}>
      <strong>@{user.username}</strong>
      <Result query={q}>
        {() => (
          <div className="stack">
            {q.items.map((entry) => (
              <div key={entry.id}>
                <small>{stamp(entry.created_at)}</small>
                <h3>{events[entry.action]}</h3>
                {entry.action === 'ban' && (
                  <small>
                    {entry.ends_at ? 'Scheduled end · ' + stamp(entry.ends_at) : 'Indefinite'}
                  </small>
                )}
                {entry.reason && <p className="body-text">{entry.reason}</p>}
              </div>
            ))}
            {!q.items.length && <p>No past actions.</p>}
            <Pager {...q.pager} />
          </div>
        )}
      </Result>
    </Modal>
  )
}

function Decision({ kind, user, close, refresh }) {
  const [duration, setDuration] = useState('24'),
    task = useTask(),
    { notify } = useApp()
  const submit = (e) => {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    task.run(async () => {
      const payload = { id: user.id }
      if (kind !== 'unban') {
        payload.reason = values.get('reason').trim()
        if (!payload.reason) throw Error('Enter a reason for this action.')
      }
      if (kind === 'ban') {
        payload.duration = duration
        if (duration === 'custom') {
          const end = new Date(values.get('until'))
          if (!(end.getTime() > Date.now())) throw Error('Choose a future end time.')
          payload.until = end.toISOString()
        }
      }
      if (kind !== 'warn') payload.enabled = kind === 'ban'
      await action(kind === 'warn' ? 'warn' : 'ban', payload)
      refresh()
      close()
      notify(saved[kind])
    })
  }
  return (
    <Modal
      title={titles[kind]}
      close={() => {
        if (!task.busy) close()
      }}
    >
      <form className="stack" onSubmit={submit}>
        <strong>@{user.username}</strong>
        {kind === 'ban' && (
          <>
            <p>
              The profile and posts will be hidden. The account holder will see the reason and the end
              time.
            </p>
            <Field label="Duration">
              <select value={duration} onChange={(e) => setDuration(e.target.value)}>
                <option value="1">1 hour</option>
                <option value="24">24 hours</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
                <option value="custom">Choose an end time</option>
                <option value="permanent">Until manually lifted</option>
              </select>
            </Field>
            {duration === 'custom' && (
              <Field
                label="End (local time)"
                type="datetime-local"
                name="until"
                required
                min={localDate(new Date())}
              />
            )}
          </>
        )}
        {kind === 'warn' && <p>This sends a private notification. The account stays active.</p>}
        {kind === 'unban' ? (
          <p>
            This restores the original username, profile and access immediately. The account holder will
            be notified.
          </p>
        ) : (
          <Field label="Reason shown to the account holder">
            <textarea
              rows={4}
              maxLength={500}
              name="reason"
              required
              placeholder="Describe what happened and which rule applies."
            />
          </Field>
        )}
        <ErrorText text={task.error} />
        <Submit busy={task.busy}>{titles[kind]}</Submit>
      </form>
    </Modal>
  )
}
