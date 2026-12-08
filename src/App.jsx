import { useLayoutEffect, useState } from 'react';
import { takeZoomFlag } from './utils/authZoom';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SettingsProvider } from './context/SettingsContext';
import ProtectedRoute from './components/ProtectedRoute';
import StaffRoute from './components/StaffRoute';
import ErrorBoundary from './components/ErrorBoundary';
import Sidebar from './components/Sidebar';
import BackgroundLayer from './components/BackgroundLayer';
import ModerationNotice from './components/ModerationNotice';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';
import Signup from './pages/Signup';
import Home from './pages/Home';
import ClubDetail from './pages/ClubDetail';
import CreateClub from './pages/CreateClub';
import RequestTrip from './pages/RequestTrip';
import Events from './pages/Events';
import Profile from './pages/Profile';
import News from './pages/News';
import AdminDashboard from './pages/AdminDashboard';
import Settings from './pages/Settings';
import CheckIn from './pages/CheckIn';
import './styles/app.css';

// The sidebar only makes sense once someone's signed in - Login/Signup
function AppShell() {
  const { currentUser, profile } = useAuth();
  const location = useLocation();
  const isAuthPage = location.pathname === '/login' || location.pathname === '/signup';
  // Scanning an event's check-in QR code while signed out: remember the link so Login can
  // send them straight back to it after they sign in.
  if (!currentUser && location.pathname.startsWith('/checkin/')) {
    try {
      sessionStorage.setItem('rc-after-login', location.pathname + location.search);
    } catch {
      // storage blocked - they'll just land on the home page after signing in
    }
  }
  // After a successful sign-in/sign-up the auth page zooms out; the app then
  // zooms in once (see utils/authZoom.js). Layout effect so there's no flash.
  const [zoomIn, setZoomIn] = useState(false);
  const signedInView = Boolean(currentUser) && !isAuthPage;
  useLayoutEffect(() => {
    if (!signedInView) setZoomIn(false);
    else if (takeZoomFlag()) setZoomIn(true);
  }, [signedInView]);

  if (!currentUser || isAuthPage) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        {/* Send signed-out visitors to /login so the page stays mounted
            long enough to play its zoom after a successful sign-in. */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  // Students who haven't answered the new-account questions are held on /welcome with no sidebar.
  // Staff/faculty skip this, and profile is null for a moment on first load.
  // A pending Staff request skips the student questions; if it's denied the account is a student and gets them then.
  const needsOnboarding =
    profile && profile.role === 'student' && !profile.onboardingComplete && profile.staffRequest !== 'pending';
  if (needsOnboarding) {
    return (
      <Routes>
        <Route path="/welcome" element={<Onboarding />} />
        <Route path="*" element={<Navigate to="/welcome" replace />} />
      </Routes>
    );
  }

  return (
    <>
      {/* Fixed behind the app; renders nothing unless the user turned on a background in Settings. */}
      <BackgroundLayer />
      {/* A removed message, warning or mute from Staff the person hasn't seen yet. */}
      <ModerationNotice />
      <div className={`app-shell${zoomIn ? ' app-zoom-in' : ''}`}>
      <Sidebar />
      <div className="app-main">
        <Routes>

             <Route
               path="/"
               element={
                 <ProtectedRoute>
                    <Home />
                 </ProtectedRoute>
               }
             />
             <Route
               path="/clubs/:clubId"
               element={
                 <ProtectedRoute>
                    <ClubDetail />
                 </ProtectedRoute>
               }
             />
             <Route
               path="/clubs/:clubId/trip"
               element={
                 <ProtectedRoute>
                    <RequestTrip />
                 </ProtectedRoute>
               }
             />
             <Route
               path="/create-club"
               element={
                 <ProtectedRoute>
                    <CreateClub />
                 </ProtectedRoute>
               }
             />
             <Route
               path="/events"
               element={
                 <ProtectedRoute>
                    <Events />
                 </ProtectedRoute>
               }
             />
             <Route
               path="/news"
               element={
                 <ProtectedRoute>
                    <News />
                 </ProtectedRoute>
               }
             />
 <Route path="/welcome" element={<Navigate to="/" replace />} />
 <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            {/* Appearance (theme/accent/font size) + Home layout reorder -
                open to any signed-in user, same as Profile. */}
          <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
          {/* Where an event's check-in QR code leads (pages/CheckIn.jsx). */}
          <Route path="/checkin/:eventId" element={<ProtectedRoute><CheckIn /></ProtectedRoute>} />
          {/* Staff/Super Admin Command Center - StaffRoute redirects any
             signed-in non-faculty account back to / rather than /login,
             since they ARE authenticated, just not authorized here. */}
          <Route path="/admin" element={<StaffRoute><AdminDashboard /></StaffRoute>} />
        </Routes>
      </div>
    </div>
    </>
  );
}
export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          {/* Wraps the whole shell (including Login/Signup) rather than
             just the signed-in branch, so the hook is always available;
             with nobody signed in, profile is null and settings just sit
             at DEFAULT_SETTINGS (light/forest/default) - see
             SettingsContext.jsx. */}
          <SettingsProvider>
            <AppShell />
          </SettingsProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}