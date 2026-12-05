import { Outlet } from 'react-router'
import { NotificationSync } from '@/features/notifications/NotificationBell'
import { SyncStatus } from '@/features/offline/SyncStatus'
import { Sidebar } from './Sidebar'
import { BottomNav } from './BottomNav'
import { TopBar } from './TopBar'

export function AppShell() {
  return (
    <div className="flex min-h-dvh">
      <NotificationSync />
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <SyncStatus />
        <main
          id="main"
          className="mx-auto w-full max-w-5xl flex-1 pt-5 px-gutter pb-28 lg:pt-10 lg:pb-12"
        >
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  )
}
