import { Link } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useRead } from '../hooks/usePage'
import { Modal, Result } from './Base'
import { stamp } from '../utils/dates'

export default function AccountNotice({ id, close }) {
  const notice = useRead('account_notice', { id })
  return (
    <Modal title="Account warning" close={close}>
      <Result query={notice}>
        {(data) =>
          data ? (
            <div className="stack account-warning">
              <div className="warning-hero">
                <span>
                  <ShieldAlert size={38} />
                </span>
                <h3>Please review this warning</h3>
                <p>Cloudder moderation has issued a warning for your account.</p>
              </div>
              <section className="warning-reason stack" aria-label="Warning details">
                <h3>Reason</h3>
                <p className="body-text">{data.reason}</p>
                <dl>
                  <div>
                    <dt>Issued</dt>
                    <dd>
                      {stamp(data.created_at)} <small>(local time)</small>
                    </dd>
                  </div>
                  <div>
                    <dt>From</dt>
                    <dd>{data.source}</dd>
                  </div>
                </dl>
              </section>
              <p>
                You can continue using Cloudder. Please review our community guidelines before posting
                again.
              </p>
              <div className="row between wrap">
                <Link to="/community-guidelines" onClick={close}>
                  Community guidelines
                </Link>
                <button className="primary" onClick={close}>
                  Understood
                </button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <p>This warning is no longer available.</p>
              <button className="outline" onClick={close}>
                Close notice
              </button>
            </div>
          )
        }
      </Result>
    </Modal>
  )
}
