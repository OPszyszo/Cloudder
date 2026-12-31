import { useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useLocation } from 'react-router-dom'
import {
  House,
  Compass,
  Bell,
  Search,
  UserRound,
  Settings as Gear,
  Plus,
  ShieldCheck,
  LogOut,
  SquarePen,
  CalendarClock,
  Sparkles,
} from 'lucide-react'
import { Brand, Footer } from '../components/Base'
import { Avatar, Name } from '../components/People'
import Composer from '../components/Composer'
import { useApp } from '../hooks/useData'
import { signOut } from '../services/api'
import { Explore, Home, Detail, Feed } from '../pages/Feed'
import Profile from '../pages/Profile'
import Notifications from '../pages/Notifications'
import Settings from '../pages/Settings'
import { MyPosts, WhatsNew } from '../components/Features'
export default function Social() {
  const { me, notify } = useApp(),
    [create, set] = useState(false),
    navigate = useNavigate(),
    { pathname } = useLocation()
  const profile = '/@' + me.username
  const links = [
    ['/home', 'Home', House],
    ['/discover', 'Discover', Compass],
    ['/search', 'Search', Search],
    ['/notifications', 'Notifications', Bell],
    [profile, 'Profile', UserRound],
    ['/settings', 'Settings', Gear],
    ['/scheduled', 'Scheduled', CalendarClock],
    ['/whats-new', 'What’s New', Sparkles],
  ]
  if (me.admin || me.moderator) links.push(['/admin', me.admin ? 'Admin' : 'Reports', ShieldCheck])
  return (
    <div className="app-bg">
      <div
        className={
          ['/home', '/discover'].includes(pathname)
            ? 'shell discovery-shell'
            : pathname.startsWith('/settings')
              ? 'shell settings-shell'
              : 'shell'
        }
      >
        <aside className="side">
          <Brand />
          <nav>
            {links.map(([url, title, Icon]) => (
              <NavLink to={url} key={url}>
                <Icon />
                {title}
                {title === 'Notifications' && me.unread && <i aria-label="Unread" />}
              </NavLink>
            ))}
          </nav>
          <button className="primary" onClick={() => set(true)}>
            <SquarePen />
            Create post
          </button>
          <div className="account">
            <Link className="person" to={profile}>
              <Avatar user={me} />
              <span>
                <Name user={me} compact />
                <small>@{me.username}</small>
              </span>
            </Link>
            <button
              className="icon"
              aria-label="Sign out"
              onClick={() => signOut().catch((e) => notify(e.message))}
            >
              <LogOut />
            </button>
          </div>
        </aside>
        <header className="mobile">
          <Brand />
          <div className="row">
            {(me.admin || me.moderator) && (
              <Link className="icon" aria-label="Administration" to="/admin">
                <ShieldCheck />
              </Link>
            )}
            <Link className="icon" aria-label="Search" to="/search">
              <Search />
            </Link>
            <Link aria-label="Settings" className="icon" to="/settings">
              <Gear />
            </Link>
          </div>
        </header>
        <main className="content" key={pathname}>
          <Routes>
            <Route path="home" element={<Home create={() => set(true)} />} />
            <Route path="discover" element={<Explore discover />} />
            <Route path="search" element={<Explore />} />
            <Route
              path="hashtags"
              element={
                <>
                  <div className="heading">
                    <h1>Followed hashtags</h1>
                  </div>
                  <Feed section="hashtag_feed" />
                </>
              }
            />
            <Route path="notifications" element={<Notifications />} />
            <Route path="scheduled" element={<MyPosts />} />
            <Route path="pending" element={<MyPosts pending />} />
            <Route path="whats-new" element={<WhatsNew />} />
            <Route path="feedback" element={<Navigate to="/settings/feedback" replace />} />
            <Route path="post/:postId" element={<Detail />} />
            <Route path="settings/*" element={<Settings />} />
            <Route path=":username" element={<Profile />} />
            <Route path="*" element={<Navigate to="/home" replace />} />
          </Routes>
          <Footer />
        </main>
        <nav className="bottom">
          {[0, 1, -1, 3, 4].map((i) => {
            if (i < 0)
              return (
                <button
                  key="create"
                  className="primary"
                  aria-label="Create post"
                  onClick={() => set(true)}
                >
                  <Plus />
                </button>
              )
            const [url, name, Icon] = links[i]
            return (
              <NavLink key={url} to={url} aria-label={name}>
                <Icon />
                {name === 'Notifications' && me.unread && <i />}
              </NavLink>
            )
          })}
        </nav>
        {create && (
          <Composer
            close={() => set(false)}
            saved={(id, state) => {
              set(false)
              navigate(
                state === 'scheduled'
                  ? '/scheduled'
                  : state === 'pending' || state === 'rejected'
                    ? '/pending'
                    : '/post/' + id,
              )
              if (state === 'pending') notify('Post sent for moderator review.')
            }}
          />
        )}
      </div>
    </div>
  )
}
