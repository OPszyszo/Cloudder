import { useState } from 'react'
import { Upload } from 'lucide-react'
import { useApp, useTask } from '../hooks/useData'
import { action } from '../services/api'
import { accepts, prepare, upload, cleanup } from '../services/images'
import { Avatar } from './People'
import { Preview } from './Composer'
import { Field, ErrorText, Submit } from './Base'
export default function ProfileEditor({ user, onSaved, submitLabel = 'Save changes', setup = false }) {
  const { me, refreshMe, notify } = useApp(),
    task = useTask(),
    [avatar, set] = useState(user.avatar)
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const values = Object.fromEntries(new FormData(e.target))
        task.run(async () => {
          const path = avatar instanceof Blob ? await upload(avatar, 'avatar') : avatar
          await action('profile', { ...values, path })
          set(path)
          refreshMe()
          if (!setup) notify('Profile updated.')
          onSaved?.()
          cleanup()
        })
      }}
    >
      {!setup && <h2>Edit profile</h2>}
      <div className="row wrap">
        {avatar instanceof Blob ? (
          <span className="avatar large">
            <Preview blob={avatar} />
          </span>
        ) : (
          <Avatar user={{ ...user, avatar }} large />
        )}
        <label className="outline upload">
          <Upload />
          Choose image
          <input
            type="file"
            accept={accepts}
            disabled={task.busy}
            onChange={(e) => {
              const f = e.target.files[0]
              e.target.value = ''
              if (f) task.run(async () => set(await prepare(f, 'avatar', me.max_mb)))
            }}
          />
        </label>
        {avatar && (
          <button type="button" disabled={task.busy} onClick={() => set(null)}>
            Remove
          </button>
        )}
      </div>
      {avatar instanceof Blob && (
        <small role="status">Your photo is ready. Save to update your profile.</small>
      )}
      <Field
        label="Username"
        defaultValue={user.username}
        name="username"
        pattern="[a-zA-Z0-9_]{3,24}"
        title="3–24 letters, numbers or underscores"
        required
      />
      <Field
        label="Display name"
        defaultValue={user.display_name}
        name="display_name"
        maxLength={64}
        required
        pattern=".*\S.*"
      />
      <Field label="Bio">
        <textarea
          aria-label="Bio"
          name="bio"
          maxLength={300}
          defaultValue={user.bio}
          placeholder="Up to 300 characters"
        />
      </Field>
      <ErrorText text={task.error} />
      <Submit busy={task.busy}>{submitLabel}</Submit>
    </form>
  )
}
