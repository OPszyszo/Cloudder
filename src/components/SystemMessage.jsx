import { Megaphone } from 'lucide-react'
import { useRead } from '../hooks/usePage'
import { Modal, Result } from './Base'
import { stamp } from '../utils/dates'

export default function SystemMessage({ id, close }) {
  const message = useRead('system_message', { id })
  return (
    <Modal title="System notification" close={close}>
      <Result query={message}>
        {(data) =>
          data ? (
            <div className="stack system-message">
              <div className="system-message-source row">
                <span className="setup-icon">
                  <Megaphone size={25} />
                </span>
                <div>
                  <strong>{data.source}</strong>
                  <small>{stamp(data.created_at)}</small>
                </div>
              </div>
              <h3>{data.title}</h3>
              <p className="body-text">{data.body}</p>
              <button className="primary" onClick={close}>
                Got it
              </button>
            </div>
          ) : (
            <div className="stack">
              <p>This message is unavailable.</p>
              <button className="outline" onClick={close}>
                Close message
              </button>
            </div>
          )
        }
      </Result>
    </Modal>
  )
}
