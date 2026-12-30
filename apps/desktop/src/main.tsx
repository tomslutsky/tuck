import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { AppErrorBoundary } from '~/components/AppErrorBoundary'
import {
  GlobalErrorToast,
  pushGlobalErrorToast,
} from '~/components/GlobalErrorToast'
import { DirectionProvider } from '~/components/ui/direction'
import { TooltipProvider } from '~/components/ui/tooltip'
import { SyncActivityProvider } from '~/lib/SyncActivityContext'
import { formatFriendlyError } from '~/lib/format'
import { BackendLiveSync } from '~/lib/trpc'
import { ThemeProvider } from '~/lib/theme'
import { createDesktopRouter } from '~/router'
import '~/styles/app.css'

const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError) return
      pushGlobalErrorToast(
        formatFriendlyError(error, 'הפעולה נכשלה. נסו שוב.'),
      )
    },
  }),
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
        <AppErrorBoundary>
          <TooltipProvider>
            <QueryClientProvider client={queryClient}>
              <BackendLiveSync />
              <SyncActivityProvider>
                <RouterProvider router={router} />
              </SyncActivityProvider>
              <GlobalErrorToast />
            </QueryClientProvider>
          </TooltipProvider>
        </AppErrorBoundary>
      </DirectionProvider>
    </ThemeProvider>
  </StrictMode>,
)
