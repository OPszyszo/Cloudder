import { Hash, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useRead, usePage } from '../hooks/usePage'
import { useTask } from '../hooks/useData'
import { action } from '../services/api'
import { ErrorText, Pager, Result } from './Base'
import { Person, Follow } from './People'

export function Suggestions() {
  const query = useRead('suggested'),
    task = useTask()
  return (
    <section className="panel list suggestions">
      <div className="cell">
        <h2>Suggested for you</h2>
        <small>People you may know through public connections. No activity tracking.</small>
      </div>
      <Result query={query}>
        {(users) => (
          <>
            {users.map((user) => (
              <div key={user.id} className="cell row between wrap">
                <Person user={user} />
                {!!user.mutual_count && (
                  <small>
                    {user.mutual_count} shared public{' '}
                    {Number(user.mutual_count) === 1 ? 'connection' : 'connections'}
                  </small>
                )}
                <div className="row">
                  <Follow user={user} refresh={query.refresh} />
                  <button
                    className="icon"
                    aria-label={'Not interested in @' + user.username}
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        await action('dismiss_suggestion', { id: user.id })
                        query.refresh()
                      })
                    }
                  >
                    <X />
                  </button>
                </div>
              </div>
            ))}
            {!users.length && <p className="cell">No suggestions right now.</p>}
          </>
        )}
      </Result>
      <ErrorText text={task.error} />
    </section>
  )
}
export function FollowedHashtags() {
  const query = usePage('followed_hashtags')
  return (
    <section className="panel cell stack">
      <div className="row between wrap">
        <h2>Followed hashtags</h2>
        <Link to="/hashtags">View posts</Link>
      </div>
      <Result query={query}>
        {() => (
          <>
            <div className="row wrap">
              {query.items.map(({ tag }) => (
                <Link className="tag-link" key={tag} to={'/search?q=' + encodeURIComponent('#' + tag)}>
                  <Hash size={14} />
                  {tag}
                </Link>
              ))}
            </div>
            {!query.items.length && <p>Follow a hashtag from its search page.</p>}
            <Pager {...query.pager} />
          </>
        )}
      </Result>
    </section>
  )
}
export function HashtagFollow({ tag }) {
  const query = useRead('hashtag', { tag }),
    task = useTask()
  return (
    <Result query={query}>
      {(hashtag) => (
        <div className="panel cell row between wrap hashtag-header">
          <div>
            <strong>#{hashtag.tag}</strong>
            <p>{hashtag.followers} followers</p>
          </div>
          <button
            className={hashtag.following ? 'outline' : 'primary'}
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                await action(hashtag.following ? 'unfollow_hashtag' : 'follow_hashtag', { tag })
                query.refresh()
              })
            }
          >
            {hashtag.following ? 'Unfollow hashtag' : 'Follow hashtag'}
          </button>
          <ErrorText text={task.error} />
        </div>
      )}
    </Result>
  )
}
