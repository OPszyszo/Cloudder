import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, LoaderCircle, Moon, Sun, X } from 'lucide-react'
import { useApp } from '../hooks/useData'
import { native } from '../services/api'

export function Brand() {
  return (
    <Link className="brand" to="/">
      <img src="/cloud.png" alt="" />
      Cloudder
    </Link>
  )
}
export function ThemeButton() {
  const { dark, setTheme } = useApp()
  return (
    <button
      className="icon theme"
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
export function Footer() {
  return (
    <footer>
      <a href={native ? 'https://cloudder.vercel.app/download' : '/download'}>Download</a>
      <Link to="/terms">Terms</Link>
      <Link to="/privacy-policy">Privacy</Link>
      <Link to="/community-guidelines">Community guidelines</Link>
      <Link to="/whats-new">What’s New</Link>
      <Link to="/feedback">Feedback</Link>
      <a href={native ? 'https://cloudder.vercel.app/status' : '/status'}>Status</a>
    </footer>
  )
}
export function ErrorText({ text }) {
  return text ? (
    <div role="alert" className="error">
      {text}
    </div>
  ) : null
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <img className="cloud" src="/cloud.png" alt="Loading Cloudder" />
    </div>
  )
}
export function Submit({ busy, children, ...props }) {
  return (
    <button className="primary" disabled={busy} {...props}>
      {children}
      {busy && <LoaderCircle className="spin" size={17} />}
    </button>
  )
}
export function Result({ query, children }) {
  if (query.error)
    return (
      <div className="empty">
        <ErrorText text={query.error} />
        <button className="outline" onClick={query.refresh}>
          Try again
        </button>
      </div>
    )
  if (query.loading || query.data === undefined) return <Loading />
  return children(query.data)
}
export function Pager({ page, setPage, more }) {
  return page === 0 && !more ? null : (
    <div className="pager">
      <button disabled={!page} onClick={() => setPage(page - 1)}>
        <ArrowLeft />
        Previous
      </button>
      <span>Page {page + 1}</span>
      <button disabled={!more} onClick={() => setPage(page + 1)}>
        Next
        <ArrowRight />
      </button>
    </div>
  )
}
export function Modal({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const n = ref.current
    n.showModal()
    return () => n.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <div className="row between">
          <h2>{title}</h2>
          <button type="button" className="icon" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Field({ label, children, ...props }) {
  return (
    <label className="field">
      {label}
      {children || <input {...props} />}
    </label>
  )
}
