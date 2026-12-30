import { Globe, MessageSquare, Users, Settings } from "lucide-react"
import { useShallow } from "zustand/react/shallow"
import { useStore, selectUnreadCounts } from "@/store/useStore"
import { motion } from "framer-motion"
import { useT } from "@/store/useLocale"
import { useAuth } from "@/store/useAuth"
import { isAdmin } from "@/hooks/useModeration"
import OpenReportBadge from "@/components/dashboard/OpenReportBadge"

type View = 'globe' | 'community' | 'chat' | 'settings'

export default function MobileNav() {
  const t = useT()
  const { isSidebarOpen, isChatOpen, isSettingsOpen, setActiveView } = useStore(
    useShallow((s) => ({ isSidebarOpen: s.isSidebarOpen, isChatOpen: s.isChatOpen, isSettingsOpen: s.isSettingsOpen, setActiveView: s.setActiveView })),
  )
  const totalUnread = useStore((s) => selectUnreadCounts(s).total)
  const admin = useAuth((s) => isAdmin(s.user))
  
  // 현재 어떤 뷰가 활성화되어 있는지 판단
  let activeView: View = 'globe'
  if (isSettingsOpen) activeView = 'settings'
  else if (isChatOpen) activeView = 'chat'
  else if (isSidebarOpen) activeView = 'community'

  const navItems: { id: View; icon: typeof Globe; label: string; badge?: number }[] = [
    { id: 'globe', icon: Globe, label: t.dashboard.nav.globe },
    { id: 'community', icon: Users, label: t.dashboard.nav.community },
    { id: 'chat', icon: MessageSquare, label: t.dashboard.nav.chat, badge: totalUnread },
    { id: 'settings', icon: Settings, label: t.dashboard.nav.settings },
  ]

  return (
    <nav className="fixed bottom-0 left-0 right-0 h-[calc(72px+env(safe-area-inset-bottom))] bg-slate-900/95 border-t border-white/10 z-[100] flex items-center justify-around px-2 pb-[env(safe-area-inset-bottom)]">
      {navItems.map((item) => {
        const Icon = item.icon
        const isActive = activeView === item.id

        return (
          <button
            type="button"
            key={item.id}
            onClick={() => setActiveView(item.id)}
            // 색·밑줄만으로는 스크린리더가 지금 화면을 모름
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex flex-col items-center gap-1 p-2 transition-all ${
              isActive ? "text-cyan-400" : "text-white/60"
            }`}
          >
            <div className="relative">
              <Icon className={`w-6 h-6 ${isActive ? "drop-shadow-[0_0_8px_rgba(34,211,238,0.5)]" : ""}`} />
              {item.badge && item.badge > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-red-500 text-white text-[11px] leading-none font-bold flex items-center justify-center rounded-full px-1 border border-slate-900">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              ) : null}
              {item.id === 'settings' && admin && <OpenReportBadge className="absolute -top-1 -right-1" />}
            </div>
            <span className="text-xs font-bold uppercase tracking-tighter">
              {item.label}
            </span>
            
            {isActive && (
              <motion.div
                layoutId="activeTab"
                className="absolute -top-[2px] w-12 h-[3px] bg-cyan-400 rounded-full"
                transition={{ type: "spring", damping: 20, stiffness: 300 }}
              />
            )}
          </button>
        )
      })}
    </nav>
  )
}
