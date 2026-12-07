import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, Loader2, Megaphone, RefreshCw, X } from 'lucide-react'
import { supabase } from '../supabaseClient'

const formatDate = (value) => new Intl.DateTimeFormat('bn-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(value))

function AnnouncementNotifications({ userId, onNotify }) {
  const [announcements, setAnnouncements] = useState([])
  const [loading, setLoading] = useState(false)
  const [isOpen, setIsOpen] = useState(() => new URLSearchParams(window.location.search).get('showAnnouncements') === 'true')

  const loadAnnouncements = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('announcements')
      .select('id, title, description, teacher_name, created_at, updated_at')
      .order('created_at', { ascending: false })
    if (error) {
      console.error('Could not load student announcements:', error)
      onNotify(`Announcement লোড করা যায়নি: ${error.message}`, 'error')
    } else {
      setAnnouncements(data || [])
    }
    setLoading(false)
  }, [onNotify])

  const closeModal = useCallback(() => {
    setIsOpen(false)
    const url = new URL(window.location.href)
    url.searchParams.delete('showAnnouncements')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  useEffect(() => {
    if (!userId) return undefined
    const timer = window.setTimeout(() => { void loadAnnouncements() }, 0)
    return () => window.clearTimeout(timer)
  }, [userId, loadAnnouncements])

  useEffect(() => {
    if (!isOpen) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') closeModal()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isOpen, closeModal])

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIsOpen(true)
          void loadAnnouncements()
        }}
        aria-label={`Announcements${announcements.length ? ` (${announcements.length})` : ''}`}
        aria-haspopup="dialog"
        title="Announcements"
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-white text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
      >
        <Bell className="h-5 w-5" />
        {announcements.length > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-black leading-5 text-white">
            {announcements.length > 99 ? '99+' : announcements.length}
          </span>
        )}
      </button>
      {isOpen && createPortal(
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/60 p-4" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeModal()
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="student-announcements-title" className="my-auto max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 id="student-announcements-title" className="flex items-center gap-2 text-lg font-black text-slate-900">
                <Megaphone className="h-5 w-5 text-emerald-800" /> Announcement
              </h2>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void loadAnnouncements()} disabled={loading} aria-label="Refresh announcements" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </button>
                <button type="button" onClick={closeModal} aria-label="Close announcements" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </header>
            <div className="max-h-[calc(85vh-4.5rem)] overflow-y-auto p-4 sm:p-5">
              {loading && announcements.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm font-semibold text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> লোড হচ্ছে...</div>
              ) : announcements.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">আপনার batch-এর জন্য কোনো announcement নেই।</p>
              ) : (
                <div className="space-y-3">
                  {announcements.map((announcement) => (
                    <article key={announcement.id} className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4">
                      <h3 className="break-words font-black text-slate-900">{announcement.title}</h3>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{announcement.description}</p>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100 pt-3 text-xs font-semibold text-slate-500">
                        <span>প্রকাশক: {announcement.teacher_name}</span>
                        <time dateTime={announcement.updated_at || announcement.created_at}>{formatDate(announcement.updated_at || announcement.created_at)}</time>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>,
        document.body,
      )}
    </>
  )
}

export default AnnouncementNotifications
