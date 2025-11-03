import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { DesktopPage } from '@/features/desktop/DesktopPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { AuthProvider, RequireAuth } from '@/shared/auth/AuthProvider'
import '@/styles/globals.css'

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route index element={<Navigate to="/desktop" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/desktop"
            element={
              <RequireAuth>
                <DesktopPage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/desktop" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

const root = document.getElementById('root')!
createRoot(root).render(<App />)
