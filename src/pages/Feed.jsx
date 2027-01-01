import { Fragment, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Compass, Hash, ImagePlus, Search, Send, X } from 'lucide-react'
import { ErrorText, Pager, Result, Submit } from '../components/Base'
import { Avatar, Follow, Person } from '../components/People'
import { Post, Comment } from '../components/Post'
import { categories } from '../components/Composer'
import { action } from '../services/api'
import { useApp, useDelay, useTask } from '../hooks/useData'
import { usePage, useRead } from '../hooks/usePage'
import { Suggestions, FollowedHashtags, HashtagFollow } from '../components/Discovery'
import { Trending } from '../components/Features'
import { dateBounds } from '../utils/dates'

function DiscoveryLayout({ children }) {
  return (
    <div className="discovery-layout">
      <div className="feed-main">{children}</div>
      <aside className="discovery-side" aria-label="Discover your community">
        <Trending />
        <FollowedHashtags />
        <Suggestions />
      </aside>
    </div>
  )
}

export function Home({ create }) {
  const { me } = useApp()
  return (
    <DiscoveryLayout>
      <div className="heading">
        <h1>Home</h1>
        <p>Following · Newest first</p>
      </div>
      <button className="compose-bar panel" onClick={create}>
        <Avatar user={me} />
        What would you like to share?
        <ImagePlus />
      </button>
      <Feed section="following" />
    </DiscoveryLayout>
  )
}
export function Feed({ section, filters }) {
  const query = usePage(section, filters),
    following = section === 'following'
  return (
    <Result query={query}>
      {() => (
        <>
          <div
            className={
              ['following', 'discover', 'search', 'profile_posts', 'hashtag_feed'].includes(section)
                ? 'post-feed'
                : 'panel list'
            }
          >
            {query.items.map((item) =>
              section === 'people' ? (
                <div key={item.id} className="row between cell">
                  <Person user={item} />
                  <Follow user={item} refresh={query.refresh} />
                </div>
              ) : section === 'hashtags' ? (
                <Link
                  key={item.tag}
                  className="row cell"
                  to={'/search?q=' + encodeURIComponent('#' + item.tag)}
                >
                  <Hash />
                  {item.tag}
                  <small>
                    {item.posts} {item.posts === 1 ? 'post' : 'posts'}
                  </small>
                </Link>
              ) : (
                <Post post={item} key={item.id} refresh={query.refresh} />
              ),
            )}
            {following && !query.pager.more ? (
              <div className="empty">
                <CheckCircle2 />
                <h3>You’re all caught up</h3>
                <p>
                  {query.items.length
                    ? 'You’ve seen all the posts from people you follow.'
                    : 'Follow people to see their latest posts here.'}
                </p>
                <Link to="/discover" className="outline">
                  <Compass />
                  Discover people and posts
                </Link>
              </div>
            ) : (
              !query.items.length && (
                <div className="empty">
                  <Search />
                  <h3>{section === 'profile_posts' ? 'No posts yet' : 'Nothing here yet'}</h3>
                  <p>
                    {filters?.q ? 'Try a different search or filter.' : 'New results will appear here.'}
                  </p>
                </div>
              )
            )}
          </div>
          <Pager {...query.pager} />
        </>
      )}
    </Result>
  )
}
export function Explore({ discover = false }) {
  const [params, setParams] = useSearchParams(),
    tab = ['people', 'hashtags'].includes(params.get('tab')) ? params.get('tab') : 'posts',
    setTab = (t) => setParams({ ...Object.fromEntries(params), tab: t }, { replace: true }),
    [category, setCategory] = useState(''),
    [order, setOrder] = useState('latest'),
    [format, setFormat] = useState(''),
    [dateMode, setDateMode] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  let dates = {},
    dateError = ''
  if (dateMode && tab === 'posts') {
    try {
      dates = dateBounds(from, dateMode === 'range' ? to : from)
    } catch (error) {
      dateError = error.message
    }
  }
  const text = params.get('q') || '',
    q = useDelay(text.trim()),
    filters = { q, category, order, format, discover, ...dates }
  const section = tab === 'posts' ? (discover ? 'discover' : 'search') : tab
  const Layout = discover ? DiscoveryLayout : Fragment
  return (
    <Layout>
      <div className="heading">
        <h1>{discover ? 'Discover' : 'Search'}</h1>
      </div>
      {!discover && /^#[a-z0-9_]{1,64}$/i.test(q) && (
        <HashtagFollow key={q.toLowerCase()} tag={q.slice(1).toLowerCase()} />
      )}
      {!discover && (
        <div className="input">
          <Search />
          <input
            aria-label="Search"
            autoFocus
            placeholder="Search posts, people or hashtags"
            maxLength={120}
            value={text}
            onChange={(e) => setParams({ tab, q: e.target.value }, { replace: true })}
          />
          {text && (
            <button className="icon" aria-label="Clear" onClick={() => setParams({})}>
              <X />
            </button>
          )}
        </div>
      )}
      <div className="tabs">
        {['posts', 'people', 'hashtags'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'posts' && (
        <>
          <div className="filters">
            <select aria-label="Sort" value={order} onChange={(e) => setOrder(e.target.value)}>
              <option value="latest">Latest</option>
              <option value="popular">Popular</option>
            </select>
            <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="">All posts</option>
              <option value="images">Images</option>
              <option value="text">Text only</option>
            </select>
          </div>
          <div className="date-filters">
            <label className="field">
              Date
              <select
                aria-label="Date filter"
                value={dateMode}
                onChange={(e) => setDateMode(e.target.value)}
              >
                <option value="">Any date</option>
                <option value="date">Specific date</option>
                <option value="range">Date range</option>
              </select>
            </label>
            {dateMode && (
              <label className="field">
                {dateMode === 'range' ? 'From' : 'On'}
                <input
                  aria-label={dateMode === 'range' ? 'From date' : 'On date'}
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
            )}
            {dateMode === 'range' && (
              <label className="field">
                To
                <input
                  aria-label="To date"
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
            )}
            {dateMode && (
              <button
                onClick={() => {
                  setDateMode('')
                  setFrom('')
                  setTo('')
                }}
              >
                Clear dates
              </button>
            )}
          </div>
          {dateMode && !dateError && (
            <small role="status">
              {dateMode === 'range' ? from + ' – ' + to : 'On ' + from} ·{' '}
              {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </small>
          )}
          <ErrorText text={dateError} />
          {order === 'popular' && (
            <small>Sorted by positive reactions plus comments. Newest first for ties.</small>
          )}
        </>
      )}
      {dateError ? null : !discover && !q && !dates.date_from ? (
        <div className="panel empty">
          <Search />
          <h3>Search Cloudder</h3>
          <p>Enter a keyword, @username or #hashtag.</p>
        </div>
      ) : (
        <Feed key={section + JSON.stringify(filters)} section={section} filters={filters} />
      )}
    </Layout>
  )
}
export function Detail() {
  const { postId: post } = useParams(),
    query = useRead('post', { post })
  return (
    <Result query={query}>
      {(item) =>
        item ? (
          <>
            <div className="heading">
              <h1>Post</h1>
            </div>
            <div className="panel">
              <Post post={item} detail refresh={query.refresh} />
            </div>
            <Discussion post={item} refresh={query.refresh} />
          </>
        ) : (
          <div className="empty">This post is unavailable.</div>
        )
      }
    </Result>
  )
}
function Discussion({ post, refresh }) {
  const comments = usePage('comments', { post: post.id }),
    task = useTask(),
    [text, set] = useState('')
  const reload = () => {
    comments.refresh()
    refresh()
  }
  return (
    <section className="panel list">
      <div className="stack cell">
        <h2>Comments</h2>
        {post.can_comment ? (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              task.run(async () => {
                await action('comment', { id: post.id, body: text.trim() })
                set('')
                comments.pager.setPage(0)
                reload()
              })
            }}
          >
            <input
              aria-label="Comment"
              placeholder="Write a comment"
              maxLength={1500}
              required
              value={text}
              onChange={(e) => set(e.target.value)}
            />
            <Submit aria-label="Send comment" busy={task.busy} disabled={task.busy || !text.trim()}>
              <Send />
            </Submit>
          </form>
        ) : (
          <p>{post.comments_mode === 'off' ? 'Comments are off.' : 'Only followers can comment.'}</p>
        )}
        <ErrorText text={task.error} />
      </div>
      <Result query={comments}>
        {() => (
          <>
            {comments.items.map((c) => (
              <Comment key={c.id} item={c} owner={post.author} post={post} refresh={reload} />
            ))}
            {!comments.items.length && <p className="cell">No comments yet.</p>}
            <Pager {...comments.pager} />
          </>
        )}
      </Result>
    </section>
  )
}
