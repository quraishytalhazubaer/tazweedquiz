import { Menu, Settings, User } from 'lucide-react'
import AnnouncementNotifications from './AnnouncementNotifications'

function AppHeader({ user, onMenuOpen, onSidebarToggle, currentPageLabel, onOpenAccountSettings, onNotify }) {
  if (!user) return null

  return (
    <nav className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-sm">
      <div className={`${['teacher', 'admin'].includes(user.role) && !user.archived ? 'w-full px-3 sm:px-5 lg:px-6' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'}`}>
        <div className="flex items-center justify-between min-h-[4.5rem] py-2.5 gap-2">
          
          {/* Left Side: Logo & Portal Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  onMenuOpen()
                } else {
                  onSidebarToggle()
                }
              }}
              aria-label="Open navigation menu or toggle sidebar"
              title={currentPageLabel ? `Current page: ${currentPageLabel}` : 'Navigation menu'}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 transition hover:border-emerald-300 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              <Menu className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <div className="min-w-0">
              <h1 className="text-xs sm:text-base md:text-lg font-black text-slate-900 leading-tight tracking-tight truncate sm:whitespace-normal">
                Al Qur'an &amp; Tazweed Evaluation Portal
              </h1>
              <p className="text-[10px] sm:text-[11px] text-[#1B4D1A] font-bold truncate">
                Islami Bank Training and Research Academy
              </p>
              {currentPageLabel && (
                <p className="mt-0.5 truncate text-[10px] font-bold text-emerald-800 lg:hidden">
                  {currentPageLabel}
                </p>
              )}
            </div>
          </div>

          {/* Right Side: Actions & User Details */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {user.role === 'student' && <AnnouncementNotifications userId={user.user?.id} onNotify={onNotify} />}
            {/* User Badge */}
            <div className="hidden md:flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
              <User className="h-4 w-4 text-[#1B4D1A] shrink-0" />
              <span className="text-xs font-extrabold text-slate-700 max-w-[180px] truncate">
                {user.name} ({user.role === 'student' ? 'পরীক্ষার্থী' : user.role === 'admin' ? 'Admin panel' : 'শিক্ষক প্যানেল'})
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenAccountSettings}
              aria-label="Account settings"
              title="Account settings"
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-slate-700 transition hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline text-xs font-bold">Settings</span>
            </button>

          </div>

        </div>
      </div>
    </nav>
  )
}

export default AppHeader