import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { DesktopPage } from '@/features/desktop/DesktopPage'
import '@/styles/globals.css'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route index element={<Navigate to="/desktop" replace />} />
        <Route path="/desktop" element={<DesktopPage />} />
        <Route path="*" element={<Navigate to="/desktop" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

const root = document.getElementById('root')!
createRoot(root).render(<App />)

