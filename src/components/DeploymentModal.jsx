import React, { useEffect, useRef } from 'react';
import { useScanStore } from '../store/scanStore';
import { CheckCircle, XCircle, Loader2, Terminal, AlertTriangle, ArrowRight } from 'lucide-react';

export default function DeploymentModal({ onRescan }) {
  const { isDeploying, deployLogs, deploySuccess, deployError, resetDeployState } = useScanStore();
  const logsEndRef = useRef(null);

  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [deployLogs]);

  if (!isDeploying && deployLogs.length === 0 && !deployError && !deploySuccess) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="glass border border-glass-border rounded-2xl w-full max-w-2xl bg-[#0f1015] shadow-2xl flex flex-col overflow-hidden animate-fade-in-up">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-glass-border/40 flex justify-between items-center bg-black/40">
          <div className="flex items-center gap-3">
            <Terminal size={18} className={deploySuccess ? "text-success" : deployError ? "text-danger" : "text-primary animate-pulse"} />
            <h3 className="text-sm font-bold tracking-widest uppercase font-mono text-white">
              {deploySuccess ? 'Deployment Successful' : deployError ? 'Deployment Failed' : 'Deploying to ServiceNow'}
            </h3>
          </div>
          {isDeploying && <Loader2 size={16} className="text-text-3 animate-spin" />}
        </div>

        {/* Terminal Logs */}
        <div className="p-6 bg-black flex-1 min-h-[300px] max-h-[400px] overflow-y-auto font-mono text-xs">
          {deployLogs.map((log, idx) => (
            <div key={idx} className="flex gap-4 mb-2 animate-fade-in">
              <span className="text-text-3 shrink-0">{log.timestamp}</span>
              <span className={`${log.type === 'error' ? 'text-danger' : log.type === 'success' ? 'text-success font-bold' : 'text-text-2'}`}>
                {log.type === 'error' && <XCircle size={12} className="inline mr-1.5 mb-0.5" />}
                {log.type === 'success' && <CheckCircle size={12} className="inline mr-1.5 mb-0.5" />}
                {log.text}
              </span>
            </div>
          ))}
          <div ref={logsEndRef} />
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-glass-border/40 bg-black/40 flex justify-end gap-3">
          {(deploySuccess || deployError) && (
            <button 
              onClick={() => {
                resetDeployState();
                if (deploySuccess && onRescan) {
                  onRescan();
                }
              }}
              className={`clay-btn px-6 py-2 text-xs font-bold tracking-wider uppercase ${deploySuccess ? 'clay-btn-primary' : 'bg-glass-surface text-white'}`}
            >
              {deploySuccess ? 'Close & Rescan' : 'Dismiss'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
