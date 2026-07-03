import React from 'react';
import { FileCode, AlertTriangle, Check } from 'lucide-react';

export default function SandboxEditor({ code, name, table }) {
  if (!code) return <div className="p-8 text-center text-xs text-text-3 font-mono">No source script available.</div>;

  const lines = code.split('\n');

  // Detect basic violations to show inline warning cards
  const getViolation = (lineText, lineNum) => {
    const text = lineText.trim();
    if (text.includes('.query()') && !text.includes('callback') && !text.includes('function')) {
      return {
        type: 'danger',
        msg: 'Synchronous Database Query: Blocks UI thread. Convert to callback query: gr.query(function(response) { ... })'
      };
    }
    if (text.includes('document.get') || text.includes('jQuery(') || (text.includes('$(') && !text.includes('set'))) {
      return {
        type: 'warning',
        msg: 'Direct DOM Access: Interacting with document elements violates certified API rules. Use g_form or g_navigation.'
      };
    }
    if (text.includes('g_form.getReference') && !text.includes(',')) {
      return {
        type: 'danger',
        msg: 'Blocking GetReference: Fetching records synchronously. Provide a callback parameter to resolve asynchronously.'
      };
    }
    if (/^[0-9a-f]{32}$/i.test(text.replace(/['"`;]/g, ''))) {
      return {
        type: 'warning',
        msg: 'Hardcoded sys_id: Moving configurations across instances will break. Fetch sys_ids dynamically from system properties.'
      };
    }
    if (text.includes('new GlideRecord') && (text.includes('while') || text.includes('for(') || text.includes('forEach'))) {
      return {
        type: 'danger',
        msg: 'N+1 Loop Query: GlideRecord instantiation inside loop. Consolidate queries outside loop using array filters.'
      };
    }
    return null;
  };

  return (
    <div className="w-full border border-glass-border/70 rounded-xl overflow-hidden font-mono text-xs flex flex-col bg-[#0b0f19] text-slate-300">
      {/* Editor Tab Header */}
      <div className="px-4 py-2 bg-black/35 border-b border-glass-border/40 flex justify-between items-center select-none">
        <div className="flex items-center gap-2">
          <FileCode size={13} className="text-primary" />
          <span className="text-[11px] font-semibold text-text-h">{name || 'script.js'}</span>
          <span className="text-[9px] uppercase tracking-wider bg-black/45 border border-glass-border text-text-3 px-1.5 py-0.5 rounded">{table || 'global'}</span>
        </div>
        <div className="flex gap-1.5">
          <div className="w-2.5 h-2.5 rounded-full bg-red-500/20 border border-red-500/30"></div>
          <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/20 border border-yellow-500/30"></div>
          <div className="w-2.5 h-2.5 rounded-full bg-green-500/20 border border-green-500/30"></div>
        </div>
      </div>

      {/* Editor Body */}
      <div className="flex-1 overflow-x-auto max-h-[350px] overflow-y-auto py-3 bg-black/10 select-text">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => {
              const lineNum = idx + 1;
              const violation = getViolation(line, lineNum);
              
              return (
                <React.Fragment key={idx}>
                  <tr className={`group ${violation ? (violation.type === 'danger' ? 'bg-red-500/5' : 'bg-amber-500/5') : 'hover:bg-white/[0.02]'}`}>
                    {/* Line number */}
                    <td className="w-10 text-right pr-4 text-text-3 border-r border-glass-border/25 select-none text-[10px] font-light py-0.5">
                      {lineNum}
                    </td>
                    {/* Code contents */}
                    <td className="pl-4 font-mono text-[11px] leading-5 whitespace-pre pr-4 py-0.5 relative">
                      {line || ' '}
                    </td>
                  </tr>

                  {/* Inline Warning Card */}
                  {violation && (
                    <tr key={`warn-${idx}`} className="select-none">
                      <td></td>
                      <td className="pl-4 pr-4 py-2 border-l border-glass-border/10">
                        <div className={`p-2.5 rounded-lg border text-[10px] leading-relaxed flex items-start gap-2.5 animate-fade-in-up my-1.5 max-w-2xl ${
                          violation.type === 'danger' 
                            ? 'bg-red-500/10 border-red-500/20 text-red-300' 
                            : 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                        }`}>
                          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold uppercase tracking-wider text-[9px] block mb-0.5">
                              {violation.type === 'danger' ? 'Blocking Violation' : 'Optimization Advice'}
                            </span>
                            <span>{violation.msg}</span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
