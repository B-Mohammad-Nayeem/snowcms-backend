import React, { useState, useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { Sun, Moon, Activity, LayoutDashboard, Settings as SettingsIcon, Link as LinkIcon, LogOut, Clock, Menu, X, Network, Shield, GitMerge, Sparkles } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import GlobalObserver from './GlobalObserver';
import CopilotSidebar from './CopilotSidebar';

import useTheme from '../hooks/useTheme';
import CommandPalette from './CommandPalette';
import { signOut, onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { useInstanceStore } from '../store/instanceStore';

export default function Layout() {
  const { config, isConnected, disconnect, setConfig } = useInstanceStore();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isGlobalCopilotOpen, setIsGlobalCopilotOpen] = useState(false);
  const [globalCopilotContext, setGlobalCopilotContext] = useState(null);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userTier, setUserTier] = useState('free');
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setUserName(user.displayName || user.email.split('@')[0]);
        setUserEmail(user.email);
        try {
          const userDocRef = doc(db, 'users', user.uid);
          const userSnap = await getDoc(userDocRef);
          if (userSnap.exists()) {
            setUserTier(userSnap.data()?.tier || 'free');
          } else {
            const newProfile = {
              displayName: user.displayName || user.email.split('@')[0],
              email: user.email,
              tier: 'free',
              createdAt: new Date().toISOString()
            };
            await setDoc(userDocRef, newProfile);
            setUserTier('free');
          }
        } catch (e) {
          console.warn('Failed to load user tier in layout:', e);
          setUserTier('free');
        }
      } else {
        setUserName('');
        setUserEmail('');
        setUserTier('free');
      }
    });
    return () => unsubscribe();
  }, [location.pathname]);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem('snow_config') || localStorage.getItem('snow_config');
      if (stored && !config) {
        setConfig(JSON.parse(stored));
      }
    } catch {
      // ignore
    }
  }, [location.pathname, config, setConfig]);

  // Global Copilot listener
  useEffect(() => {
    const handleOpenCopilot = (e) => {
      setGlobalCopilotContext(e.detail || null);
      setIsGlobalCopilotOpen(true);
    };
    window.addEventListener('open-copilot', handleOpenCopilot);
    return () => window.removeEventListener('open-copilot', handleOpenCopilot);
  }, []);

  // Command palette listener
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsPaletteOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleClearCache = async () => {
    if (window.confirm('Clear ServiceNow script cache? Next scans will fetch fresh records.')) {
      try {
        const req = await fetch('/api/analysis/clear-cache', { method: 'POST' });
        const res = await req.json();
        if (res.success) {
          alert('Cache file cleared successfully!');
        }
      } catch (e) {
        console.error('Failed to clear cache:', e);
      }
    }
  };

  // Close sidebar when route changes on mobile
  useEffect(() => {
    setIsSidebarOpen(false);
  }, [location]);

  const handleDisconnect = async () => {
    if (window.confirm('Are you sure you want to disconnect this ServiceNow instance connection?')) {
      try {
        disconnect();
        
        const user = auth.currentUser;
        if (user) {
          const instanceDocRef = doc(db, 'instances', user.uid);
          await deleteDoc(instanceDocRef);
        }
        navigate('/app/connect');
      } catch (err) {
        console.error('Failed to unlink instance from Firestore:', err);
      }
    }
  };

  const handleSignOut = async () => {
    if (window.confirm('Are you sure you want to sign out of your account?')) {
      try {
        await signOut(auth);
        disconnect();
        navigate('/');
      } catch (err) {
        console.error('Sign out error:', err);
      }
    }
  };

  const navItems = isConnected ? [
    { label: 'Project Overview', path: '/app', icon: LayoutDashboard },
    { label: 'Instance Scan', path: '/app/sentinel', icon: Activity },
    { label: 'Impact Radius', path: '/app/radius', icon: Network },
    { label: 'Execution Pipeline', path: '/app/pipeline', icon: GitMerge },
    { label: 'Update Set Analyzer', path: '/app/update-sets', icon: Shield },
    { label: 'History', path: '/app/history', icon: Clock },
    ((userTier === 'pro' || userTier === 'enterprise') && { label: 'Integrations', path: '/app/integrations', icon: Network }),
    (userTier === 'enterprise' && { label: 'Admin Panel', path: '/app/admin', icon: Shield }),
    { label: 'Settings', path: '/app/settings', icon: SettingsIcon },
  ].filter(Boolean) : [
    { label: 'Overview', path: '/app', icon: LayoutDashboard },
    { label: 'Instance Scan', path: '/app/sentinel', icon: Activity },
    { label: 'Connect Instance', path: '/app/connect', icon: LinkIcon },
    { label: 'Settings', path: '/app/settings', icon: SettingsIcon },
  ];
  return (
    <div className="flex flex-col md:flex-row h-screen w-screen overflow-hidden bg-black text-[#ededed] selection:bg-white selection:text-black font-sans relative">
      <GlobalObserver />
      <Toaster position="bottom-right" toastOptions={{
        style: {
          background: 'rgba(0, 0, 0, 0.8)',
          color: '#fff',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderRadius: '12px',
          fontSize: '12px',
          fontFamily: 'monospace'
        },
        success: { iconTheme: { primary: '#10b981', secondary: '#fff' } },
        error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } }
      }} />
      <CommandPalette 
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        onClearCache={handleClearCache}
        onDisconnect={handleDisconnect}
        isConnected={!!config}
      />
      {/* Mobile Header Nav */}
      <header className="flex md:hidden items-center justify-between p-4 bg-[#111] m-2 mb-0 rounded-2xl border border-[#2a2a2a] z-30 shadow-lg">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/app')}>
          <div className="w-3 h-3 rounded-full bg-white"></div>
          <h1 className="text-xl font-medium tracking-wide text-white">SNOW</h1>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)} 
            className="p-2 rounded-xl bg-[#222] border border-[#333] text-[#ededed] shadow"
            aria-label="Toggle Sidebar"
          >
            {isSidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>

      {/* Sidebar Backdrop Overlay for Mobile */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden transition-opacity"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar - Apple Pro / Vercel style */}
      <aside className={`
        fixed inset-y-0 left-0 w-64 z-50 transform transition-transform duration-300 ease-in-out 
        md:relative md:translate-x-0 md:flex md:m-4 md:mr-2 
        bg-[#111] flex flex-col m-2 rounded-2xl overflow-hidden shrink-0 border border-[#2a2a2a]
        ${isSidebarOpen ? 'translate-x-2 my-2 translate-y-2 !h-[calc(100vh-24px)] shadow-2xl' : '-translate-x-full md:translate-x-0'}
      `}>
        <div className="p-6 border-b border-[#2a2a2a] hidden md:block">
          {isConnected ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] uppercase tracking-widest font-bold text-[#888] font-mono">Environment</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-[#0a0a0a] border border-[#2a2a2a]">
                <div className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.5)]"></div>
                <span className="text-xs font-mono text-[#ededed] truncate" title={config?.url}>
                  {config?.url?.replace('https://', '')}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/app')}>
                <div className="w-3 h-3 rounded-full bg-white"></div>
                <h1 className="text-xl font-medium tracking-wide text-white">SNOW</h1>
              </div>
            </div>
          )}
        </div>

        {/* Mobile sidebar header close row */}
        <div className="md:hidden p-5 border-b border-[#2a2a2a] flex justify-between items-center bg-[#0a0a0a]">
          <span className="font-semibold text-sm uppercase tracking-widest text-[#888]">Navigation</span>
          <button onClick={() => setIsSidebarOpen(false)} className="p-1.5 rounded-lg hover:bg-[#222] text-[#888]"><X size={18} /></button>
        </div>

        <nav className="flex-1 px-4 space-y-2 mt-6 md:mt-4 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex items-center gap-3 px-4 py-3 md:py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                  isActive 
                    ? 'bg-[#222] text-white shadow-lg border border-[#333]' 
                    : 'text-[#888] hover:bg-[#1a1a1a] hover:text-[#ededed] hover:translate-x-0.5 border border-transparent'
                }`}
              >
                <Icon size={18} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Logged in User Profile Card */}
        {userEmail && (
          <div className="mx-4 mb-2 p-3 bg-[#0a0a0a] border border-[#2a2a2a] rounded-xl flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-medium text-white truncate">{userName || 'Auditor'}</span>
                <span className={`text-[8px] uppercase tracking-widest font-mono font-bold px-1.5 py-0.5 rounded border ${
                  userTier === 'enterprise' 
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
                    : userTier === 'pro' 
                    ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                    : 'bg-[#222] text-[#888] border-[#333]'
                }`}>
                  {userTier}
                </span>
              </div>
              <span className="block text-[10px] text-[#888] truncate mt-0.5">{userEmail}</span>
            </div>
            <button 
              onClick={handleSignOut}
              className="p-2 hover:bg-red-500/10 text-[#888] hover:text-red-400 rounded-lg transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut size={14} />
            </button>
          </div>
        )}

        <div className="p-4 border-t border-[#2a2a2a] space-y-3 bg-[#0a0a0a] mt-auto">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.1em] text-[#888] font-semibold">Status</span>
            <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] uppercase font-bold tracking-wider border ${
              config ? 'bg-[#10b981]/10 text-[#34d399] border-[#10b981]/30' : 'bg-red-500/10 text-red-400 border-red-500/30'
            }`}>
              <div className={`w-1.5 h-1.5 rounded-full ${config ? 'bg-[#34d399] animate-pulse' : 'bg-red-400 animate-pulse'}`}></div>
              {config ? 'Connected' : 'Offline'}
            </div>
          </div>
          
          {config ? (
            <button 
              onClick={handleDisconnect}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-[#2a2a2a] text-xs text-[#888] hover:bg-[#222] hover:text-[#ededed] transition-colors"
            >
              <LogOut size={14} /> Disconnect
            </button>
          ) : (
            <Link 
              to="/app/connect"
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-white text-black hover:bg-[#eaeaea] rounded-xl text-xs font-medium transition-colors"
            >
              <span>Connect Instance</span>
              <LinkIcon size={14} />
            </Link>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto relative p-3 md:p-4 md:pl-2">
        <Outlet />
      </main>

      {/* Global SNOW Copilot FAB */}
      <button 
        onClick={() => {
          setGlobalCopilotContext(null);
          setIsGlobalCopilotOpen(true);
        }}
        className="fixed bottom-6 right-6 p-4 rounded-full bg-primary text-white shadow-[0_0_20px_rgba(139,92,246,0.3)] hover:shadow-[0_0_30px_rgba(139,92,246,0.5)] transition-all hover:-translate-y-1 z-40 group"
      >
        <Sparkles size={24} className="group-hover:animate-pulse" />
      </button>

      {/* Global SNOW Copilot Sidebar */}
      <CopilotSidebar 
        isOpen={isGlobalCopilotOpen} 
        onClose={() => setIsGlobalCopilotOpen(false)} 
        conflictContext={globalCopilotContext} 
      />
    </div>
  );
}
