import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { ToastProvider } from '@/components/ui/Toast'
import { UpdateProvider } from '@/components/system/AppUpdates'
import { ConnectionStatus } from '@/components/system/ConnectionStatus'
import { UpdatePrompt } from '@/components/system/UpdatePrompt'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { OfflineProvider } from '@/features/offline/OfflineProvider'
import { RestaurantProvider } from '@/features/restaurant/RestaurantProvider'
import { queryClient } from './queryClient'
import { router } from './router'

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <OfflineProvider>
          <RestaurantProvider>
            <ToastProvider>
              <UpdateProvider>
                <ConnectionStatus />
                <RouterProvider router={router} />
                <UpdatePrompt />
              </UpdateProvider>
            </ToastProvider>
          </RestaurantProvider>
        </OfflineProvider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
