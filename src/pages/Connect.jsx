import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Server, Lock, User, Loader2, Check } from 'lucide-react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { useInstanceStore } from '../store/instanceStore';

export default function Connect() {
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [handshakeStep, setHandshakeStep] = useState(0);
  const navigate = useNavigate();
  const setConfig = useInstanceStore((state) => state.setConfig);

  useEffect(() => {
    let interval;
    if (loading) {
      setHandshakeStep(0);
      interval = setInterval(() => {
        setHandshakeStep(prev => (prev < 2 ? prev + 1 : prev));
      }, 1400);
    } else {
      setHandshakeStep(0);
    }
    return () => clearInterval(interval);
  }, [loading]);

  const handleConnect = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const formattedUrl = url.startsWith('http') ? url : `https://${url}`;
      
      const req = await fetch('/api/analysis/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: formattedUrl, username, password })
      });
      const res = await req.json();

      if (!req.ok || !res.success) {
        throw new Error(res.error || 'Failed to connect with instance');
      }

      // Save config metadata to Firestore
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Authentication session lost. Please log in again.');
      }

      const instanceRef = doc(db, 'instances', user.uid);
      await setDoc(instanceRef, {
        url: formattedUrl,
        username,
        userId: user.uid,
        createdAt: serverTimestamp()
      });

      const config = { url: formattedUrl, username, password };
      setConfig(config); // Save to Zustand global state

      // Clear any previous offline scan data so the scanner starts at Step 1
      import('../store/scanStore').then(({ useScanStore }) => {
        useScanStore.getState().resetScan();
      });

      navigate('/app/sentinel');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center p-6 relative overflow-hidden animate-fade-in-up">
      {/* Removed floating background blobs for clean enterprise look */}

      <div className="w-full max-w-md relative z-10 clay-card p-8 shadow-glow-primary">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary mb-4 mx-auto border border-primary/20 shadow-[0_0_15px_rgba(139,92,246,0.15)] animate-float-slow">
            <Server size={24} />
          </div>
          <h2 className="text-2xl font-light tracking-tight mb-2 text-text-h">Connect Instance</h2>
          <p className="text-text-2 text-sm max-w-sm mx-auto font-light">Link your ServiceNow instance to begin AI-powered deep scanning.</p>
        </div>

        <div className="relative">
             {loading ? (
               <div className="space-y-6 py-4 animate-fade-in-up">
                 {/* SVG Pipeline */}
                 <div className="w-full h-40 bg-black/10 dark:bg-black/35 rounded-2xl border border-glass-border overflow-hidden relative">
                   <svg viewBox="0 0 400 160" className="w-full h-full">
                     <defs>
                       <linearGradient id="laserGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                         <stop offset="0%" stopColor="var(--color-primary)" />
                         <stop offset="100%" stopColor="var(--color-accent-2)" />
                       </linearGradient>
                       <filter id="svgGlow">
                         <feGaussianBlur stdDeviation="3" result="coloredBlur"/>
                         <feMerge>
                           <feMergeNode in="coloredBlur"/>
                           <feMergeNode in="SourceGraphic"/>
                         </feMerge>
                       </filter>
                     </defs>
                     
                     {/* Paths */}
                     <path d="M 60 100 Q 130 50 200 80" fill="none" stroke="var(--color-glass-border-strong)" strokeWidth="2" />
                     <path d="M 200 80 Q 270 110 340 60" fill="none" stroke="var(--color-glass-border-strong)" strokeWidth="2" />
                     
                     {/* Animated Active Dashes */}
                     <path d="M 60 100 Q 130 50 200 80" fill="none" stroke="url(#laserGrad)" strokeWidth="2.5" className="handshake-pulse-line" filter="url(#svgGlow)" />
                     <path d="M 200 80 Q 270 110 340 60" fill="none" stroke="url(#laserGrad)" strokeWidth="2.5" className="handshake-pulse-line" filter="url(#svgGlow)" />
                     
                     {/* Nodes */}
                     {/* Node 1: Local */}
                     <circle cx="60" cy="100" r="10" fill="var(--color-bg)" stroke="var(--color-primary)" strokeWidth="3" filter="url(#svgGlow)" />
                     <circle cx="60" cy="100" r="4" fill="var(--color-primary)" />
                     <text x="60" y="125" textAnchor="middle" className="fill-text-3 font-mono text-[9px] uppercase font-bold tracking-wider">Local Host</text>
                     
                     {/* Node 2: Gemini */}
                     <circle cx="200" cy="80" r="12" fill="var(--color-bg)" stroke="var(--color-accent-2)" strokeWidth="3" filter="url(#svgGlow)" className="animate-pulse" />
                     <circle cx="200" cy="80" r="5" fill="var(--color-accent-2)" />
                     <text x="200" y="105" textAnchor="middle" className="fill-text-2 font-mono text-[9px] uppercase font-bold tracking-wider">Gemini Proxy</text>
                     
                     {/* Node 3: ServiceNow */}
                     <circle cx="340" cy="60" r="10" fill="var(--color-bg)" stroke="var(--color-success)" strokeWidth="3" filter="url(#svgGlow)" />
                     <circle cx="340" cy="60" r="4" fill="var(--color-success)" />
                     <text x="340" y="85" textAnchor="middle" className="fill-text-3 font-mono text-[9px] uppercase font-bold tracking-wider">ServiceNow</text>
                   </svg>
                 </div>
                 
                 {/* Connection Status Text */}
                 <div className="text-center space-y-2">
                     <div className="text-sm font-semibold text-text-h animate-pulse font-mono">
                       {handshakeStep === 0 && "Resolving Instance URL DNS..."}
                       {handshakeStep === 1 && "Performing TLS/SSL Handshake..."}
                       {handshakeStep === 2 && "Authorizing API Access & Handshake..."}
                     </div>
                   <p className="text-[10px] text-text-3 uppercase tracking-widest font-mono">Do not close this window</p>
                 </div>
               </div>
             ) : (
               <form onSubmit={handleConnect} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-[10px] uppercase tracking-widest font-semibold text-text-3">Instance URL</label>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-text-3 group-focus-within:text-primary transition-colors">
                      <Server size={14} />
                    </div>
                    <input 
                      type="url" 
                      required
                      value={url}
                      onChange={e => setUrl(e.target.value)}
                      placeholder="https://dev12345.service-now.com"
                      className="w-full pl-10 pr-4 py-3 clay-input text-sm font-mono text-text-1 focus:outline-none focus:border-primary/50 transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] uppercase tracking-widest font-semibold text-text-3">Username</label>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-text-3 group-focus-within:text-primary transition-colors">
                      <User size={14} />
                    </div>
                    <input 
                      type="text" 
                      required
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full pl-10 pr-4 py-3 clay-input text-sm font-mono text-text-1 focus:outline-none focus:border-primary/50 transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] uppercase tracking-widest font-semibold text-text-3">Password</label>
                  <div className="relative group">
                    <div className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-text-3 group-focus-within:text-primary transition-colors">
                      <Lock size={14} />
                    </div>
                    <input 
                      type="password" 
                      required
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-4 py-3 clay-input text-sm font-mono text-text-1 focus:outline-none focus:border-primary/50 transition-all"
                    />
                  </div>
                </div>

                {error && (
                  <div className="p-3.5 rounded-xl bg-danger-bg border border-[rgba(239,68,68,0.3)] text-[#f87171] text-xs font-light flex items-start gap-2 shadow-[0_0_15px_rgba(239,68,68,0.1)] animate-pulse-soft">
                    <span className="text-sm font-bold leading-none shrink-0 text-danger">!</span>
                    <span>{error}</span>
                  </div>
                )}

                <button 
                  type="submit" 
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 clay-btn clay-btn-primary py-3.5 text-sm font-semibold mt-6 cursor-pointer shadow-glow-primary transition-all"
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : 'Connect Instance'}
                </button>
              </form>
             )}
        </div>
      </div>
    </div>
  );
}
