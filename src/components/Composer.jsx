import { useEffect, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { action } from '../services/api'
import { accepts, prepare, upload, cleanup } from '../services/images'
import { useApp, useTask } from '../hooks/useData'
import { ErrorText, Field, Modal, Submit } from './Base'
import { Person, Photo } from './People'
import { localDate } from '../utils/dates'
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
    [images, setImages] = useState(post?.images || []),
    [plan, setPlan] = useState(scheduled)
  async function add(files) {
    if (images.length + files.length > 4) throw Error('Choose up to four images.')
    const additions = []
    for (const f of files) additions.push(await prepare(f, 'post', me.max_mb))
    setImages([...images, ...additions])
  }
  function submit(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.target))
    task.run(async () => {
      const paths = []
      for (const image of images)
        paths.push(typeof image === 'string' ? image : await upload(image, 'post'))
      const { id, publication_state } = await action(
        plan ? (post ? 'edit_scheduled' : 'schedule_post') : post ? 'edit' : 'post',
        {
          ...data,
          scheduled_at: plan ? new Date(data.scheduled_at).toISOString() : undefined,
          body: body.trim(),
          images: paths,
          id: post?.id,
        },
      )
      if (post || images.length) cleanup()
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
          <div className="thumbs">
            {images.map((img, i) => (
              <div key={i}>
                {typeof img === 'string' ? <Photo path={img} /> : <Preview blob={img} />}
                <button
                  className="icon"
                  type="button"
                  aria-label="Remove image"
                  disabled={task.busy}
                  onClick={() => setImages(images.filter((_, j) => j !== i))}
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
        <Submit busy={task.busy} disabled={task.busy || (!body.trim() && !images.length)}>
          {plan ? (post ? 'Save schedule' : 'Schedule post') : post ? 'Save changes' : 'Publish post'}
        </Submit>
      </form>
    </Modal>
  )
}
