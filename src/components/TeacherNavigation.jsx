import { useEffect } from 'react'
import { BookOpen, ClipboardCheck, ClipboardList, KeyRound, Layers, ListChecks, LogOut, Megaphone, MessageCircle, UserRound, Users, Video, X } from 'lucide-react'

const navigationItems = [
  { id: 'materials', label: 'Course Material', icon: BookOpen },
  { id: 'assignments', label: 'Assignments', icon: ClipboardList },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'exam', label: 'Exam Dashboard', icon: ClipboardCheck },
  { id: 'batchConfig', label: 'Batch Configuration', icon: Layers },
  { id: 'questions', label: 'Question Management', icon: ListChecks },
  { id: 'attendance', label: 'Attendance', icon: KeyRound },
  { id: 'liveClasses', label: 'Live classes', icon: Video },
  { id: 'contact', label: 'My Contact', icon: MessageCircle },
  { id: 'users', label: 'User Management', icon: Users },
]

function TeacherNavigation({ activePage, onPageChange, userName, userRole, pages = navigationItems.map(({ id }) => id), isCollapsed = false, isDrawerOpen = false, onDrawerClose, onLogout, onLogoutOtherSessions, isRevokingOtherSessions }) {
  const visibleItems = navigationItems.filter(({ id }) => pages.includes(id))

  useEffect(() => {
    if (!isDrawerOpen) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') onDrawerClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isDrawerOpen, onDrawerClose])

  const selectPage = (id) => {
    onPageChange(id)
    onDrawerClose()
  }

  return (
    <>
      <aside className={`sticky top-24 hidden max-h-[calc(100vh-7rem)] overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-sm lg:block ${isCollapsed ? 'p-2' : 'p-4'}`}>
        <div className={`relative rounded-2xl bg-gradient-to-br from-emerald-950 to-teal-800 text-white ${isCollapsed ? 'mb-2 flex justify-center p-2' : 'p-4'}`}>
          {isCollapsed ? (
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-emerald-100" title={userName || (userRole === 'admin' ? 'Administrator' : 'Teacher')}>
              <UserRound className="h-5 w-5" />
            </div>
          ) : (
            <>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-emerald-100">
                <UserRound className="h-5 w-5" />
              </div>
              <p className="mt-3 truncate text-sm font-black">{userName || (userRole === 'admin' ? 'Administrator' : 'Teacher')}</p>
              <p className="mt-1 text-[11px] font-bold text-emerald-200">
                {userRole === 'admin' ? 'Admin Dashboard' : 'Teacher Dashboard'}
              </p>
            </>
          )}
        </div>
        {!isCollapsed && (
          <p className="mb-2 mt-5 px-3 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
            Workspace
          </p>
        )}
        <nav className="space-y-1" aria-label="Teacher pages">
          {visibleItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => selectPage(id)}
              className={`flex w-full items-center rounded-xl text-sm font-bold transition-colors ${
                activePage === id
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-900'
              } ${isCollapsed ? 'justify-center px-2 py-3' : 'gap-3 px-3 py-3 text-left'}`}
              aria-current={activePage === id ? 'page' : undefined}
              title={isCollapsed ? label : undefined}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!isCollapsed && <span>{label}</span>}
            </button>
          ))}
        </nav>
        {!isCollapsed && (
          <button
            type="button"
            onClick={onLogoutOtherSessions}
            disabled={isRevokingOtherSessions}
            aria-label="Log out of all other sessions"
            title={isRevokingOtherSessions ? 'Ending other sessions…' : 'Log out other sessions'}
            className="mt-4 flex w-full items-center gap-3 rounded-xl border border-amber-200 px-3 py-3 text-left text-sm font-bold text-amber-700 transition hover:border-transparent hover:bg-amber-700 hover:text-white disabled:cursor-wait disabled:opacity-60"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {isRevokingOtherSessions ? 'Ending other sessions…' : 'Log out other sessions'}
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          aria-label="Log out"
          title="Log out"
          className={`mt-2 flex w-full items-center rounded-xl border border-rose-200 text-sm font-bold text-rose-600 transition hover:border-transparent hover:bg-rose-600 hover:text-white ${isCollapsed ? 'justify-center px-2 py-3' : 'gap-3 px-3 py-3 text-left'}`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!isCollapsed && 'Log out'}
        </button>
      </aside>
      {isDrawerOpen && (
        <div className="fixed inset-0 z-[90] lg:hidden">
          <button
            type="button"
            onClick={onDrawerClose}
            className="absolute inset-0 bg-slate-950/50"
            aria-label="Close navigation menu"
          />
          <nav
            id="teacher-mobile-navigation"
            aria-label="Teacher pages"
            className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col gap-2 overflow-y-auto bg-white p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-4">
              <span className="text-sm font-black text-slate-900">Teacher menu</span>
              <button
                type="button"
                onClick={onDrawerClose}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {visibleItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => selectPage(id)}
                className={`flex items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-bold ${
                  activePage === id ? 'bg-emerald-800 text-white' : 'text-slate-700 hover:bg-emerald-50'
                }`}
                aria-current={activePage === id ? 'page' : undefined}
              >
                <Icon className="h-5 w-5" />
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onDrawerClose()
                onLogoutOtherSessions()
              }}
              disabled={isRevokingOtherSessions}
              className="mt-auto flex w-full items-center gap-3 rounded-xl border border-amber-200 px-4 py-3 text-left text-sm font-bold text-amber-700 transition hover:border-transparent hover:bg-amber-700 hover:text-white disabled:cursor-wait disabled:opacity-60"
            >
              <LogOut className="h-5 w-5 shrink-0" />
              {isRevokingOtherSessions ? 'Ending other sessions…' : 'Log out other sessions'}
            </button>
            <button
              type="button"
              onClick={() => {
                onDrawerClose()
                onLogout()
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-rose-200 px-4 py-3 text-left text-sm font-bold text-rose-600 transition hover:border-transparent hover:bg-rose-600 hover:text-white"
            >
              <LogOut className="h-5 w-5 shrink-0" />
              Log out
            </button>
          </nav>
        </div>
      )}
    </>
  )
}

export default TeacherNavigation
