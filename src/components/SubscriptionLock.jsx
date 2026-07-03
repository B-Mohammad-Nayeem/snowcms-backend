import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ShieldAlert, Sparkles, ChevronRight } from 'lucide-react';

export default function SubscriptionLock({ requiredTier, currentTier }) {
  const navigate = useNavigate();
  
  const title = requiredTier === 'enterprise' 
    ? 'Enterprise Telemetry Required' 
    : 'Pro Feature Required';
    
  const desc = requiredTier === 'enterprise'
    ? 'Access to system telemetry gateways, API uptime metrics, and live scans audit logs is restricted to Enterprise users.'
    : 'Automated CI/CD security scanning, pipeline setups, and CLI command builders require a Pro subscription.';

  const features = requiredTier === 'enterprise' 
    ? [
        'Real-time Gateway heartbeats (Gemini, Firestore, Proxy)',
        'Active Scans Log Feed telemetry audits',
        'Multi-tenant enterprise access controls',
        '24/7 Priority developer support channels'
      ]
    : [
        'Interactive CLI Command generator builder',
        'GitHub Actions pipeline configuration setups',
        'GitLab CI template deployment configurations',
        'Blocking sync queries on merge pulls'
      ];

  return (
    <div className="flex h-full items-center justify-center p-6 relative overflow-hidden animate-fade-in-up">
      {/* Glow shapes */}
      <div className="absolute top-[15%] left-[15%] w-64 h-64 bg-primary/10 rounded-full blur-[90px] pointer-events-none animate-pulse-soft"></div>
      <div className="absolute bottom-[15%] right-[15%] w-64 h-64 bg-gradient-to-tr from-accent-1/5 to-accent-2/10 rounded-full blur-[90px] pointer-events-none animate-float-slow"></div>

      <div className="w-full max-w-lg glass border border-glass-border p-8 md:p-10 rounded-[32px] text-center shadow-glow-primary hover:border-glass-border-strong transition-all duration-300 relative z-10">
        
        {/* Floating animated lock */}
        <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mx-auto mb-6 shadow-[0_0_20px_rgba(139,92,246,0.2)] animate-float-slow">
          <Lock size={28} className="animate-pulse" />
        </div>

        <h3 className="text-2xl font-light text-text-h tracking-tight mb-2">
          {title}
        </h3>
        
        <p className="text-xs text-text-3 font-mono uppercase tracking-widest mb-6 flex items-center justify-center gap-1.5">
          <ShieldAlert size={12} className="text-warning" />
          <span>Gated Under {requiredTier} Plan</span>
        </p>

        <p className="text-sm text-text-2 font-light leading-relaxed max-w-md mx-auto mb-8">
          {desc}
        </p>

        {/* Bulleted checklist */}
        <div className="text-left bg-black/10 dark:bg-black/30 border border-glass-border/30 rounded-2xl p-6 mb-8 max-w-sm mx-auto space-y-3 font-sans">
          <h4 className="text-[10px] uppercase font-bold text-text-3 tracking-widest mb-1 flex items-center gap-1">
            <Sparkles size={11} className="text-primary" /> Premium Benefits Included
          </h4>
          {features.map((feature, idx) => (
            <div key={idx} className="flex items-center gap-2.5 text-xs text-text-2">
              <div className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
              <span>{feature}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            onClick={() => navigate('/app')}
            className="btn-secondary w-full sm:w-auto px-6 py-3 rounded-xl text-xs font-semibold uppercase tracking-wider cursor-pointer"
          >
            Back to Dashboard
          </button>
          
          <button
            onClick={() => navigate('/app/settings?tab=billing')}
            className="btn-primary w-full sm:w-auto px-6 py-3 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>Upgrade Subscription</span>
            <ChevronRight size={14} />
          </button>
        </div>

      </div>
    </div>
  );
}
