import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X, UserPlus } from 'lucide-react'
import { action } from '../services/api'
import { accepts, prepare, upload, cleanup } from '../services/images'
import { useApp, useTask } from '../hooks/useData'
import { ErrorText, Field, Modal, Submit } from './Base'
import { Person, Photo } from './People'
import { localDate } from '../utils/dates'
import { CollaboratorPicker } from './Collaborators'
export const categories = [
  'General',
  'Art',
  'Photography',
  'Nature',
  'Technology',
  'Culture',
  'Sports',
  'Travel',
  'Food',
  'Science',
]
export const modes = { everyone: 'Everyone', followers: 'Followers only', off: 'Off' }
export function Preview({ blob }) {
  const [src, setSrc] = useState()
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    setSrc(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return <img src={src} alt="Upload preview" />
}
export default function Composer({ post, scheduled = false, close, saved }) {
  const { me } = useApp(),
    task = useTask(),
    [body, setBody] = useState(post?.body || ''),
    [images, setImages] = useState(() =>
      (post?.images || []).map((path) => ({
        id: crypto.randomUUID(),
        path,
        state: 'completed',
        progress: 100,
      })),
    ),
    [plan, setPlan] = useState(scheduled),
    [collaborators, setCollaborators] = useState([]),
    [choosing, setChoosing] = useState(false),
    uploads = useRef(new Map()),
    needsCleanup = useRef(!!post?.images?.length),
    mounted = useRef(true),
    unfinished = images.some((image) => image.state !== 'completed')
  function update(id, values) {
    if (mounted.current)
      setImages((items) => items.map((image) => (image.id === id ? { ...image, ...values } : image)))
  }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const controller of uploads.current.values()) controller.abort()
      if (needsCleanup.current) cleanup()
    }
  }, [])
  useEffect(() => {
    // Bound memory/network use to one upload; progress stays on this device.
    if (uploads.current.size) return
    const image = images.find((item) => item.state === 'waiting')
    if (!image) return
    const controller = new AbortController()
    uploads.current.set(image.id, controller)
    update(image.id, { state: 'uploading', progress: 0, error: '' })
    upload(image.blob, 'post', {
      id: image.id,
      signal: controller.signal,
      onProgress: (progress) => update(image.id, { progress }),
    })
      .then((path) => update(image.id, { path, state: 'completed', progress: 100 }))
      .catch((error) => update(image.id, { state: 'failed', error: error.message }))
      .finally(() => {
        uploads.current.delete(image.id)
      })
  }, [images])
  async function add(files) {
    if (images.length + files.length > 4) throw Error('Choose up to four images.')
    const additions = []
    for (const f of files)
      additions.push({
        id: crypto.randomUUID(),
        blob: await prepare(f, 'post', me.max_mb),
        state: 'waiting',
        progress: 0,
      })
    if (additions.length) needsCleanup.current = true
    setImages((items) => [...items, ...additions])
  }
  function submit(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.target))
    task.run(async () => {
      if (unfinished) throw Error('Complete or remove every image upload before publishing.')
      const paths = images.map((image) => image.path)
      const { id, publication_state } = await action(
        plan ? (post ? 'edit_scheduled' : 'schedule_post') : post ? 'edit' : 'post',
        {
          ...data,
          scheduled_at: plan ? new Date(data.scheduled_at).toISOString() : undefined,
          body: body.trim(),
          images: paths,
          id: post?.id,
          collaborators: !post && !plan ? collaborators.map((user) => user.id) : undefined,
        },
      )
      saved(id, publication_state)
    })
  }
  return (
    <Modal
      title={post ? 'Edit post' : 'Create post'}
      close={() => {
        if (!task.busy) close()
      }}
    >
      <form className="stack" onSubmit={submit}>
        <Person user={me} />
        <textarea
          aria-label="Post text"
          autoFocus
          maxLength={5000}
          rows={5}
          placeholder="What would you like to share?"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {!!images.length && (
          <div className="upload-list">
            {images.map((img, i) => (
              <div className="upload-item" key={img.id}>
                <div className="upload-preview">
                  {img.blob ? <Preview blob={img.blob} /> : <Photo path={img.path} />}
                </div>
                <div className="stack upload-details">
                  <div className="row between wrap">
                    <span>
                      Image {i + 1} ·{' '}
                      {
                        {
                          waiting: 'Waiting',
                          uploading: 'Uploading',
                          completed: 'Completed',
                          failed: 'Failed',
                        }[img.state]
                      }
                    </span>
                    <small>{img.progress}%</small>
                  </div>
                  <progress
                    max="100"
                    value={img.progress}
                    aria-label={'Image ' + (i + 1) + ' upload progress'}
                  />
                  {img.state === 'uploading' && img.progress === 100 && (
                    <small>Finishing and validating image…</small>
                  )}
                  {img.error && <small className="error">{img.error}</small>}
                  {img.state === 'failed' && (
                    <button
                      type="button"
                      className="accent"
                      onClick={() => update(img.id, { state: 'waiting', progress: 0, error: '' })}
                    >
                      Retry image {i + 1}
                    </button>
                  )}
                  {img.state === 'uploading' && (
                    <button type="button" onClick={() => uploads.current.get(img.id)?.abort()}>
                      Cancel upload {i + 1}
                    </button>
                  )}
                </div>
                <button
                  className="icon"
                  type="button"
                  aria-label="Remove image"
                  disabled={task.busy}
                  onClick={() => {
                    uploads.current.get(img.id)?.abort()
                    setImages((items) => items.filter((item) => item.id !== img.id))
                  }}
                >
                  <X />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="row between">
          <label className="outline upload">
            <ImagePlus />
            Add images
            <input
              type="file"
              multiple
              accept={accepts}
              disabled={task.busy || images.length >= 4}
              onChange={(e) => {
                const f = [...e.target.files]
                e.target.value = ''
                task.run(() => add(f))
              }}
            />
          </label>
          <small>{body.length} / 5000</small>
        </div>
        {!post && !plan && (
          <>
            <button
              type="button"
              className="outline"
              disabled={task.busy}
              aria-expanded={choosing}
              onClick={() => setChoosing(!choosing)}
            >
              <UserPlus />
              Add collaborators{collaborators.length ? ' (' + collaborators.length + ')' : ''}
            </button>
            {choosing && (
              <CollaboratorPicker
                selected={collaborators}
                onChange={setCollaborators}
                disabled={task.busy}
              />
            )}
            {!!collaborators.length && (
              <small>
                Invitations are sent when this post is published. If it needs review, invitations wait
                for approval.
              </small>
            )}
          </>
        )}
        <div className="pair">
          <Field label="Category">
            <select name="category" defaultValue={post?.category}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Comments">
            <select name="comments_mode" defaultValue={post?.comments_mode}>
              {Object.entries(modes).map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {(!post || scheduled) && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={plan}
                disabled={scheduled}
                onChange={(e) => setPlan(e.target.checked)}
              />
              Schedule for later
            </label>
            {plan && (
              <Field
                label={'Publish on (' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')'}
                type="datetime-local"
                name="scheduled_at"
                required
                min={localDate(new Date(Date.now() + 120000))}
                defaultValue={localDate(post?.scheduled_at)}
              />
            )}
            {plan && (
              <small>
                Up to five scheduled posts. Choose a time at least two minutes from now. Link and word
                checks also run at publication time.
              </small>
            )}
          </>
        )}
        <small>
          Share your own work. AI-generated content is prohibited. Add up to four images, {me.max_mb} MB
          each.{' '}
          {me.is_private ? 'Only approved followers can see this post.' : 'Your post will be public.'}
        </small>
        <small>
          Unapproved links and filtered words are sent for review before anyone else can see the post.
        </small>
        <ErrorText text={task.error} />
        <Submit busy={task.busy} disabled={task.busy || unfinished || (!body.trim() && !images.length)}>
          {plan ? (post ? 'Save schedule' : 'Schedule post') : post ? 'Save changes' : 'Publish post'}
        </Submit>
      </form>
    </Modal>
  )
}
