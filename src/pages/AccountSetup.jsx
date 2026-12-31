import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check, UserPlus, UserRound } from 'lucide-react'
import { useApp, useTask } from '../hooks/useData'
import { useRead } from '../hooks/usePage'
import { action, signOut } from '../services/api'
import { Brand, ErrorText, Result, Submit } from '../components/Base'
import { Person } from '../components/People'
import ProfileEditor from '../components/ProfileEditor'

export default function AccountSetup() {
  const { me, refreshMe } = useApp(),
    profile = useRead('profile', { username: me.username }),
    suggestions = useRead('suggested'),
    task = useTask(),
    navigate = useNavigate(),
    [step, setStep] = useState(0),
    [followed, setFollowed] = useState(new Set())
  const finish = () =>
    task.run(async () => {
      await action('complete_setup')
      refreshMe()
      navigate('/home', { replace: true })
    })
  return (
    <div className="app-bg setup-page">
      <header className="setup-header">
        <Brand />
        <button onClick={() => task.run(signOut)}>Sign out</button>
      </header>
      <main className="setup-card panel">
        <div className="setup-intro">
          <span className="setup-icon">{step === 0 ? <UserRound /> : <UserPlus />}</span>
          <small>YOUR SPACE ON CLOUDDER · {step + 1} OF 2</small>
          <h1>{step === 0 ? 'Make yourself at home' : 'Find your first people'}</h1>
          <p>
            {step === 0
              ? 'Add a photo, choose your name and tell people a little about yourself.'
              : 'A few people to get you started. Follow the profiles you would like to see in Home.'}
          </p>
          <progress aria-label="Account setup progress" value={step + 1} max={2} />
        </div>
        {step === 0 ? (
          <>
            <Result query={profile}>
              {(user) => (
                <ProfileEditor
                  user={user}
                  setup
                  submitLabel="Save and continue"
                  onSaved={() => {
                    profile.refresh()
                    setStep(1)
                  }}
                />
              )}
            </Result>
            <button className="setup-skip" onClick={() => setStep(1)}>
              Skip for now
            </button>
          </>
        ) : (
          <>
            <Result query={suggestions}>
              {(users) => (
                <div className="setup-people">
                  {users.map((user) => (
                    <div className="row between" key={user.id}>
                      <Person user={user} />
                      <button
                        className={followed.has(user.id) ? 'outline' : 'primary'}
                        disabled={task.busy}
                        aria-label={(followed.has(user.id) ? 'Unfollow @' : 'Follow @') + user.username}
                        onClick={() =>
                          task.run(async () => {
                            const has = followed.has(user.id)
                            await action(has ? 'unfollow' : 'follow', { id: user.id })
                            setFollowed((old) => {
                              const next = new Set(old)
                              has ? next.delete(user.id) : next.add(user.id)
                              return next
                            })
                          })
                        }
                      >
                        {followed.has(user.id) ? <Check size={16} /> : <UserPlus size={16} />}
                        {followed.has(user.id) ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  ))}
                  {!users.length && (
                    <p className="empty">
                      You’re early! Discover will help you find people as the community grows.
                    </p>
                  )}
                </div>
              )}
            </Result>
            <p className="setup-hint">You can change your profile and follows at any time.</p>
            <div className="row between wrap">
              <button className="outline" disabled={task.busy} onClick={() => setStep(0)}>
                Back
              </button>
              <Submit busy={task.busy} onClick={finish}>
                Start exploring <ArrowRight size={18} />
              </Submit>
            </div>
          </>
        )}
        <ErrorText text={task.error} />
      </main>
    </div>
  )
}
