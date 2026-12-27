import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { DirectionProvider } from '~/components/ui/direction'
import { TooltipProvider } from '~/components/ui/tooltip'
import { SyncActivityProvider } from '~/lib/SyncActivityContext'
import { BackendLiveSync } from '~/lib/trpc'
import { ThemeProvider } from '~/lib/theme'
import { createDesktopRouter } from '~/router'
import '~/styles/app.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

const router = createDesktopRouter(queryClient)

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element #root not found')
}

createRoot(rootElement).render(
  <StrictMode>
    <ThemeProvider>
      <DirectionProvider direction="rtl">
        <TooltipProvider>
          <QueryClientProvider client={queryClient}>
            <BackendLiveSync />
            <SyncActivityProvider>
              <RouterProvider router={router} />
            </SyncActivityProvider>
          </QueryClientProvider>
        </TooltipProvider>
      </DirectionProvider>
    </ThemeProvider>
  </StrictMode>,
)
