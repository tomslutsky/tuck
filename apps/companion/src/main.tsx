import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { DirectionProvider } from '~/components/ui/direction'
import { SyncActivityProvider } from '~/lib/SyncActivityContext'
import { createCompanionRouter } from '~/router'
import '~/styles/app.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

const router = createCompanionRouter(queryClient)

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element #root not found')
}

createRoot(rootElement).render(
  <StrictMode>
    <DirectionProvider direction="rtl">
      <QueryClientProvider client={queryClient}>
        <SyncActivityProvider>
          <RouterProvider router={router} />
        </SyncActivityProvider>
      </QueryClientProvider>
    </DirectionProvider>
  </StrictMode>,
)
