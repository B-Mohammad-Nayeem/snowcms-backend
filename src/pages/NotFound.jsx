import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowLeft } from 'lucide-react';

export default function NotFound() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background text-text-1 flex flex-col items-center justify-center p-6 selection:bg-primary-glow">
      <div className="w-16 h-16 rounded-2xl bg-danger/10 flex items-center justify-center mb-8 shadow-[0_0_30px_rgba(239,68,68,0.2)]">
        <AlertTriangle size={32} className="text-danger" />
      </div>
      
      <h1 className="text-6xl md:text-8xl font-light text-text-h tracking-tight mb-4">404</h1>
      <h2 className="text-xl md:text-2xl font-semibold text-text-2 mb-8">Page Not Found</h2>
      
      <p className="text-sm text-text-3 font-light text-center max-w-md leading-relaxed mb-12">
        The requested resource could not be found. It may have been moved, deleted, or you might not have authorization to view it in this environment.
      </p>

      <div className="flex items-center gap-4">
        <button 
          onClick={() => navigate(-1)} 
          className="clay-btn px-6 py-3 text-xs uppercase tracking-wider flex items-center gap-2 border border-glass-border/30 hover:border-glass-border"
        >
          <ArrowLeft size={14} /> Go Back
        </button>
        <button 
          onClick={() => navigate('/')} 
          className="clay-btn clay-btn-primary px-6 py-3 text-xs uppercase tracking-wider flex items-center gap-2 shadow-[0_0_20px_rgba(139,92,246,0.3)]"
        >
          <Activity size={14} /> Dashboard
        </button>
      </div>
    </div>
  );
}
