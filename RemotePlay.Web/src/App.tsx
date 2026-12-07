import { HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import Devices from './pages/device'
import Settings from './pages/setting/Settings'
import OAuthCallback from './pages/auth/OAuthCallback'
import Streaming from './pages/streaming'
import { useAuth } from './hooks/use-auth'
import { AuthProvider } from './hooks/use-auth'
import { ThemeProvider } from './hooks/use-theme'
import { GamepadProvider } from './hooks/use-gamepad'
import { captureBackendUrlFromLocation } from './utils/backend-url'
import { ErrorBoundary } from './components/ErrorBoundary'

// Capture ?backend=https://... before initial API calls
captureBackendUrlFromLocation()

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth()
  
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }
  
  return <>{children}</>
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <GamepadProvider>
            <HashRouter>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/oauth/callback" element={<OAuthCallback />} />
                <Route
                  path="/devices"
                  element={
                    <ProtectedRoute>
                      <Devices />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute>
                      <Settings />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/streaming"
                  element={
                    <ProtectedRoute>
                      <Streaming />
                    </ProtectedRoute>
                  }
                />
                <Route path="/" element={<Navigate to="/devices" replace />} />
              </Routes>
              <Toaster />
            </HashRouter>
          </GamepadProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}

export default App
