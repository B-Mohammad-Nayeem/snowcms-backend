import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import Connect from './pages/Connect';
import Sentinel from './pages/Sentinel';
import ImpactRadius from './pages/ImpactRadius';
import UpdateSetAnalyzer from './pages/UpdateSetAnalyzer';
import PipelineVisualizer from './pages/PipelineVisualizer';
import History from './pages/History';
import Settings from './pages/Settings';
import Integrations from './pages/Integrations';
import Admin from './pages/Admin';
import Auth from './pages/Auth';
import InviteAccept from './pages/InviteAccept';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';
import Refund from './pages/Refund';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import NotFound from './pages/NotFound';

export default function App() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/auth" element={<Auth />} />
        
        {/* Guard all app routes behind verification */}
        <Route path="/app" element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="connect" element={<Connect />} />
            <Route path="sentinel" element={<Sentinel />} />
            <Route path="radius" element={<ImpactRadius />} />
            <Route path="pipeline" element={<PipelineVisualizer />} />
            <Route path="update-sets" element={<UpdateSetAnalyzer />} />
            <Route path="history" element={<History />} />
            <Route path="settings" element={<Settings />} />
            <Route path="integrations" element={<Integrations />} />
            <Route path="admin" element={<Admin />} />
          </Route>
        </Route>

        {/* Invite accept — public route, auth handled inside the page */}
        <Route path="/app/invite/accept" element={<InviteAccept />} />

        {/* Legal Pages */}
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/refund" element={<Refund />} />

        <Route path="*" element={<NotFound />} />
      </Routes>
    </ErrorBoundary>
  );
}
