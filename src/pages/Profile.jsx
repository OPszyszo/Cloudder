import { useState, useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CalendarDays, Flag, Ban, LockKeyhole, Pencil, QrCode } from 'lucide-react'
import { PlatformIcon } from '../components/PlatformIcon'
import { ProfileQR } from '../components/Features'
import { Feed } from './Feed'
import { Avatar, Name, Follow, Report, BadgeGroup } from '../components/People'
import Connections from '../components/Connections'
import { Post } from '../components/Post'
import { ErrorText, Result } from '../components/Base'
import { useApp, useTask } from '../hooks/useData'
import { useRead } from '../hooks/usePage'
import { action } from '../services/api'
export default function Profile() {
  const handle = useParams().username,
    username = handle.startsWith('@') ? handle.slice(1).toLowerCase() : '',
    query = useRead('profile', { username }),
    { me, notify } = useApp(),
    task = useTask(),
    navigate = useNavigate(),
    [report, set] = useState(false),
    [qr, setQr] = useState(false),
    [connections, setConnections] = useState(null),
    pinned = useRead('pinned_post', { username })
  useEffect(() => {
    const updatePins = () => {
      pinned.refresh()
      query.refresh()
    }
    window.addEventListener('cloudder-pins', updatePins)
    const timer = setInterval(query.refresh, 30000)
    window.addEventListener('focus', query.refresh)
    return () => {
      window.removeEventListener('cloudder-pins', updatePins)
      clearInterval(timer)
      window.removeEventListener('focus', query.refresh)
    }
  }, [query.refresh])
  return (
    <Result query={query}>
      {(p) =>
        !p ? (
          <div className="empty">
            <h2>Profile unavailable</h2>
            <Link to="/home">Back to Home</Link>
          </div>
        ) : p.banned ? (
          <div className="panel empty closed-profile">
            <LockKeyhole />
            <h2>Profile suspended</h2>
            <p>{p.username}</p>
            <Link to="/home">Back to Home</Link>
          </div>
        ) : (
          <>
            <div className="panel cell stack profile">
              <div className="row between">
                <Avatar user={p} large />
                {p.id === me.id ? (
                  <Link className="outline" to="/settings/profile">
                    <Pencil />
                    Edit profile
                  </Link>
                ) : (
                  <Follow user={p} refresh={query.refresh} />
                )}
              </div>
              <div>
                <h1>
                  <Name user={p} compact />
                </h1>
                {p.profile_status && <p className="profile-status">{p.profile_status}</p>}
                <div className="profile-handle row">
                  <p>@{p.username}</p>
                  <button
                    className="icon profile-qr-button"
                    aria-label="Share profile QR code"
                    title="Profile QR code"
                    onClick={() => setQr(true)}
                  >
                    <QrCode size={18} />
                  </button>
                </div>
              </div>
              <div className="row wrap">
                <BadgeGroup user={p} full />
              </div>
              {p.bio && (
                <section className="profile-about">
                  <h2>About Me</h2>
                  <div className="body-text">{p.bio}</div>
                </section>
              )}
              {(p.youtube_url || p.twitch_url) && (
                <div className="row wrap profile-socials">
                  {p.youtube_url && (
                    <a href={p.youtube_url} target="_blank" rel="noopener noreferrer">
                      <PlatformIcon platform="youtube" />
                      YouTube
                    </a>
                  )}
                  {p.twitch_url && (
                    <a href={p.twitch_url} target="_blank" rel="noopener noreferrer">
                      <PlatformIcon platform="twitch" />
                      Twitch
                    </a>
                  )}
                </div>
              )}
              <small className="row">
                <CalendarDays size={16} />
                Joined {new Date(p.created_at).toLocaleDateString('en', { dateStyle: 'long' })}
              </small>
              <div className="row wrap">
                <button
                  className="count-link"
                  disabled={!p.can_read}
                  onClick={() => setConnections('followers')}
                >
                  <b>{p.followers_count}</b> followers
                </button>
                <button
                  className="count-link"
                  disabled={!p.can_read}
                  onClick={() => setConnections('following')}
                >
                  <b>{p.following_count}</b> following
                </button>
              </div>
              {p.id !== me.id && (
                <div className="row wrap">
                  <button onClick={() => set(true)}>
                    <Flag />
                    Report
                  </button>
                  <button
                    disabled={task.busy}
                    className="danger"
                    onClick={() =>
                      task.run(async () => {
                        if (confirm('Block @' + p.username + ' and remove follow relationships?')) {
                          await action('block', { id: p.id })
                          navigate('/home')
                          notify('Account blocked.')
                        }
                      })
                    }
                  >
                    <Ban />
                    Block
                  </button>
                </div>
              )}
              <ErrorText text={task.error} />
            </div>
            {report && <Report id={p.id} type="profile" close={() => set(false)} />}
            {qr && <ProfileQR user={p} close={() => setQr(false)} />}
            {connections && (
              <Connections user={p} type={connections} close={() => setConnections(null)} />
            )}
            {p.can_read && pinned.data && (
              <div className="panel">
                <Post
                  showPin
                  post={pinned.data}
                  refresh={() => {
                    pinned.refresh()
                    query.refresh()
                  }}
                />
              </div>
            )}
            {p.can_read ? (
              <Feed section="profile_posts" filters={{ username }} />
            ) : (
              <div className="panel empty">
                <LockKeyhole />
                <h3>This profile is private</h3>
                <p>Only approved followers can see these posts.</p>
              </div>
            )}
          </>
        )
      }
    </Result>
  )
}
