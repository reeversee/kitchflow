import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { ToastProvider } from '@/components/ui/Toast'
import { ConnectionStatus } from '@/components/system/ConnectionStatus'
import { UpdatePrompt } from '@/components/system/UpdatePrompt'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { RestaurantProvider } from '@/features/restaurant/RestaurantProvider'
import { queryClient } from './queryClient'
import { router } from './router'

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RestaurantProvider>
          <ToastProvider>
            <ConnectionStatus />
            <RouterProvider router={router} />
            <UpdatePrompt />
          </ToastProvider>
        </RestaurantProvider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
