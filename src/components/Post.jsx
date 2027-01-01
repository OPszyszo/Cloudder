import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ThumbsUp,
  ThumbsDown,
  Heart,
  Lightbulb,
  MessageCircle,
  Ellipsis,
  Flag,
  Pencil,
  Link2,
  Trash2,
  Pin,
  UserPlus,
  LogOut,
  Send,
} from 'lucide-react'
import { action, site } from '../services/api'
import { cleanup } from '../services/images'
import { useApp, useTask } from '../hooks/useData'
import { Person, Photo, Report } from './People'
import Composer from './Composer'
import { ErrorText, Modal } from './Base'
import { stamp } from '../utils/dates'
import ContentFilter from './ContentFilter'
import { CollaborationManager } from './Collaborators'
import { useRead } from '../hooks/usePage'
import { Pager, Result, Submit } from './Base'
export function Body({ text }) {
  return (
    <div className="body-text">
      {text.split(/([#@][a-zA-Z0-9_]+)/g).map((s, i) =>
        i % 2 ? (
          <Link key={i} to={s[0] === '@' ? '/' + s.toLowerCase() : '/search?q=' + encodeURIComponent(s)}>
            {s}
          </Link>
        ) : (
          s
        ),
      )}
    </div>
  )
}
export function Gallery({ images }) {
  const [focus, set] = useState(null)
  if (!images?.length) return null
  return (
    <>
      <div className={'gallery count' + images.length}>
        {images.map((path, i) => (
          <button key={path} aria-label={'Enlarge image ' + (i + 1)} onClick={() => set(path)}>
            <Photo path={path} alt={'Post image ' + (i + 1)} />
          </button>
        ))}
      </div>
      {focus && (
        <Modal title="Image" close={() => set(null)}>
          <Photo className="zoom" path={focus} alt="Post attachment" />
        </Modal>
      )}
    </>
  )
}
const kinds = { like: ThumbsUp, love: Heart, insightful: Lightbulb, dislike: ThumbsDown }
export function Post({ post, refresh, detail = false, showPin = false }) {
  const { me, notify } = useApp(),
    task = useTask(),
    [panel, set] = useState(null),
    navigate = useNavigate(),
    mine = me.id === post.author
  const close = () => set(null)
  async function remove() {
    if (!window.confirm('Permanently delete this post and its comments?')) return
    await action('delete_post', { id: post.id })
    cleanup()
    if (detail) navigate('/@' + me.username, { replace: true })
    else refresh()
  }
  async function copy() {
    await navigator.clipboard.writeText(site + '/post/' + post.id)
    notify('Post link copied.')
    close()
  }
  return (
    <ContentFilter text={post.body}>
      <article className="post">
        {showPin && post.pinned && (
          <small className="row pinned-label">
            <Pin size={14} />
            Pinned
          </small>
        )}
        <div className="row between">
          <Person user={post.user} />
          <button className="icon" aria-label="Post options" onClick={() => set('menu')}>
            <Ellipsis />
          </button>
        </div>
        {!!post.collaborators?.length && (
          <div className="collaborator-byline row wrap">
            <small>With</small>
            {post.collaborators.map((user) => (
              <Link key={user.id} to={'/@' + user.username}>
                @{user.username}
              </Link>
            ))}
          </div>
        )}
        <Link className="meta" to={'/post/' + post.id}>
          {stamp(post.created_at)}
          {post.edited_at ? ' · Edited' : ''} · {post.category}
        </Link>
        {post.body && <Body text={post.body} />}
        <Gallery images={post.images} />
        <div className="reactions">
          {Object.entries(kinds).map(([kind, Icon]) => (
            <button
              title={kind === 'dislike' ? 'Dislike · count is private' : kind}
              aria-label={kind}
              key={kind}
              aria-pressed={post.reaction === kind}
              disabled={task.busy}
              onClick={() =>
                task.run(async () => {
                  await action('reaction', { id: post.id, name: post.reaction === kind ? null : kind })
                  refresh()
                })
              }
            >
              <Icon />
              {post.counts[kind] || ''}
            </button>
          ))}
          <Link aria-label="Comments" to={'/post/' + post.id}>
            <MessageCircle size={19} />
            {post.comments}
          </Link>
        </div>
        {panel !== 'menu' && <ErrorText text={task.error} />}
        {panel === 'menu' && (
          <Modal title="Post options" close={close}>
            <div className="menu">
              {mine && (
                <button onClick={() => set('collaborators')}>
                  <UserPlus />
                  Add collaborators
                </button>
              )}
              {post.collaborators?.some((u) => u.id === me.id) && (
                <button
                  disabled={task.busy}
                  onClick={() =>
                    task.run(async () => {
                      await action('leave_collaboration', { id: post.id })
                      close()
                      refresh()
                    })
                  }
                >
                  <LogOut />
                  Leave collaboration
                </button>
              )}
              {mine && (
                <button
                  disabled={task.busy}
                  onClick={() =>
                    task.run(async () => {
                      await action(post.pinned ? 'unpin' : 'pin', { id: post.id })
                      close()
                      refresh()
                      window.dispatchEvent(new Event('cloudder-pins'))
                    })
                  }
                >
                  <Pin />
                  {post.pinned ? 'Unpin from profile' : 'Pin to profile'}
                </button>
              )}
              <button onClick={() => task.run(copy)}>
                <Link2 />
                Copy post link
              </button>
              {mine ? (
                <button onClick={() => set('edit')}>
                  <Pencil />
                  Edit post
                </button>
              ) : (
                <button onClick={() => set('report')}>
                  <Flag />
                  Report post
                </button>
              )}
              {(mine || me.admin) && (
                <button className="danger" disabled={task.busy} onClick={() => task.run(remove)}>
                  <Trash2 />
                  Delete post
                </button>
              )}
            </div>
            <ErrorText text={task.error} />
          </Modal>
        )}
        {panel === 'edit' && (
          <Composer
            post={post}
            close={close}
            saved={() => {
              close()
              refresh()
            }}
          />
        )}
        {panel === 'report' && <Report type="post" id={post.id} close={close} />}
        {panel === 'collaborators' && (
          <CollaborationManager post={post} close={close} refresh={refresh} />
        )}
      </article>
    </ContentFilter>
  )
}
export function Comment({ item, owner, refresh, post }) {
  const { me } = useApp(),
    task = useTask(),
    [report, set] = useState(false),
    [editing, setEditing] = useState(false),
    [open, setOpen] = useState(false),
    [loaded, setLoaded] = useState(false),
    [reply, setReply] = useState(false),
    isReply = !!item.parent_comment_id
  return (
    <ContentFilter text={item.body} type="comments">
      <article className="comment">
        <div className="row between">
          <Person user={item.user} />
          <div className="row">
            {me.id === item.author && (
              <button
                className="icon"
                aria-label={isReply ? 'Edit reply' : 'Edit comment'}
                onClick={() => setEditing(true)}
              >
                <Pencil />
              </button>
            )}
            {me.id !== item.author && (
              <button className="icon" aria-label="Report comment" onClick={() => set(true)}>
                <Flag />
              </button>
            )}
            {[owner, item.author].includes(me.id) || me.admin ? (
              <button
                className="icon"
                disabled={task.busy}
                aria-label={isReply ? 'Delete reply' : 'Delete comment'}
                onClick={() =>
                  task.run(async () => {
                    if (confirm('Delete this comment?')) {
                      await action('delete_comment', { id: item.id })
                      refresh()
                    }
                  })
                }
              >
                <Trash2 />
              </button>
            ) : null}
          </div>
        </div>
        <small>{stamp(item.created_at)}</small>
        {editing ? (
          <CommentForm
            post={post}
            item={item}
            close={() => setEditing(false)}
            saved={() => {
              setEditing(false)
              refresh()
            }}
          />
        ) : (
          <Body text={item.body} />
        )}
        {!isReply && (
          <div className="row wrap comment-actions">
            {post?.can_comment && (
              <button
                onClick={() => {
                  setReply(true)
                  setOpen(true)
                  setLoaded(true)
                }}
              >
                Reply
              </button>
            )}
            {!!item.reply_count && (
              <button
                aria-expanded={open}
                onClick={() => {
                  setOpen(!open)
                  setLoaded(true)
                }}
              >
                {open ? 'Hide replies' : 'View replies (' + item.reply_count + ')'}
              </button>
            )}
          </div>
        )}
        {!isReply && loaded && (
          <div className="reply-thread" hidden={!open}>
            <ReplyThread
              parent={item}
              post={post}
              refresh={refresh}
              compose={reply}
              closeCompose={() => setReply(false)}
            />
          </div>
        )}
        <ErrorText text={task.error} />
        {report && <Report type="comment" id={item.id} close={() => set(false)} />}
      </article>
    </ContentFilter>
  )
}
function CommentForm({ post, item, parent, close, saved }) {
  const task = useTask(),
    [text, setText] = useState(item?.body || '')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        task.run(async () => {
          await action(
            item ? 'edit_comment' : 'comment',
            item
              ? { id: item.id, body: text.trim() }
              : { id: post.id, parent_comment_id: parent.id, body: text.trim() },
          )
          setText('')
          saved()
        })
      }}
    >
      <label className="field">
        {item
          ? 'Edit ' + (item.parent_comment_id ? 'reply' : 'comment')
          : 'Reply to @' + parent.user.username}
        <textarea
          aria-label={item ? 'Edited comment text' : 'Reply text'}
          autoFocus
          value={text}
          maxLength={1500}
          required
          rows={2}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="row">
        <Submit busy={task.busy} disabled={task.busy || !text.trim()}>
          <Send size={16} />
          {item ? 'Save comment' : 'Send reply'}
        </Submit>
        <button type="button" disabled={task.busy} onClick={close}>
          Cancel
        </button>
      </div>
      <ErrorText text={task.error} />
    </form>
  )
}
function ReplyThread({ parent, post, refresh, compose, closeCompose }) {
  const [page, setPage] = useState(0),
    replies = useRead('replies', { post: parent.post_id, parent: parent.id, page })
  function reload() {
    replies.refresh()
    refresh()
  }
  return (
    <div className="stack">
      <Result query={replies}>
        {() => (
          <>
            {replies.data.slice(0, 12).map((item) => (
              <Comment key={item.id} item={item} owner={post.author} post={post} refresh={reload} />
            ))}
            <Pager page={page} setPage={setPage} more={replies.data.length > 12} />
          </>
        )}
      </Result>
      {compose && (
        <CommentForm
          parent={parent}
          post={post}
          close={closeCompose}
          saved={() => {
            closeCompose()
            reload()
          }}
        />
      )}
    </div>
  )
}
