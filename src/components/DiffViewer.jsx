import React, { useState } from 'react';
import { CheckCircle } from 'lucide-react';
import { getSideBySideDiff, getDiff } from '../lib/diff';
import CopyButton from './CopyButton';

const highlightSyntax = (line) => {
  if (!line) return ' ';
  
  let escaped = line
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
    
  if (escaped.trim().startsWith('//') || escaped.trim().startsWith('*') || escaped.trim().startsWith('/*')) {
    return `<span class="text-[#34d399] opacity-75 font-light">${escaped}</span>`;
  }
  
  escaped = escaped.replace(/(['"`])(.*?)\1/g, '<span class="text-[#fbbf24]">$1$2$1</span>');
  
  const keywords = ['function', 'var', 'const', 'let', 'if', 'else', 'return', 'new', 'for', 'while', 'try', 'catch', 'throw', 'async', 'await', 'import', 'export', 'default', 'true', 'false', 'null'];
  keywords.forEach(keyword => {
    escaped = escaped.replace(new RegExp(`\\b(${keyword})\\b`, 'g'), '<span class="text-[#c084fc] font-semibold">$1</span>');
  });
  
  const apis = ['GlideRecord', 'GlideAjax', 'g_form', 'g_user', 'g_scratchpad', 'current', 'previous', 'gs'];
  apis.forEach(api => {
    escaped = escaped.replace(new RegExp(`\\b(${api})\\b`, 'g'), '<span class="text-[#60a5fa] font-medium">$1</span>');
  });
  
  return escaped;
};

export default function DiffViewer({ oldCode, newCode, fullHeight = false }) {
  const [viewMode, setViewMode] = useState('side-by-side');
  const isIdentical = (oldCode || '').trim() === (newCode || '').trim();
  
  if (viewMode === 'side-by-side') {
    const lines = getSideBySideDiff(oldCode, newCode);
    return (
      <div className={`flex flex-col border border-glass-border rounded-xl overflow-hidden bg-black/40 font-mono text-[11px] leading-relaxed select-none ${fullHeight ? 'h-full flex-1' : ''}`}>
        <div className="flex flex-wrap justify-between items-center px-4 py-2 gap-2 bg-black/20 border-b border-glass-border">
          <span className="text-[10px] uppercase font-bold text-text-3 tracking-wider">Interactive Diff Viewer</span>
          <div className="flex gap-2">
            <button 
              onClick={() => setViewMode('side-by-side')}
              className={`px-2.5 py-1 rounded text-[9px] uppercase font-bold transition-all cursor-pointer ${viewMode === 'side-by-side' ? 'bg-primary text-white font-semibold' : 'bg-black/30 text-text-3 border border-glass-border'}`}
            >
              Side-by-Side
            </button>
            <button 
              onClick={() => setViewMode('inline')}
              className={`px-2.5 py-1 rounded text-[9px] uppercase font-bold transition-all cursor-pointer ${viewMode === 'inline' ? 'bg-primary text-white font-semibold' : 'bg-black/30 text-text-3 border border-glass-border'}`}
            >
              Inline
            </button>
          </div>
        </div>
        
        {isIdentical && (
          <div className="flex items-center justify-center gap-2 py-2 px-4 bg-success-bg/10 border-b border-glass-border text-success text-[10px] uppercase font-bold tracking-wider animate-pulse-soft">
            <CheckCircle size={12} /> Component is fully optimized — No changes recommended
          </div>
        )}
        
        <div className={`overflow-x-auto overflow-y-auto ${fullHeight ? 'flex-1 min-h-0' : 'max-h-[380px]'}`}>
          <div className="min-w-[800px] grid grid-cols-2 divide-x divide-glass-border relative h-full">
            <div className="bg-black/10 pb-2">
              <div className="px-4 py-1.5 bg-black/35 border-b border-glass-border text-[9px] uppercase tracking-wider text-text-3 sticky top-0 z-10 flex justify-between items-center">
                <span>Original Code</span>
                <CopyButton text={oldCode} label="Copy Original" />
              </div>
              <div className="py-2">
                {lines.map((line, idx) => {
                  const isRemoved = line.left.type === 'removed';
                  const isEmpty = line.left.type === 'empty';
                  return (
                    <div key={idx} className={`flex items-start px-2 ${isRemoved ? 'bg-danger/10 text-danger border-l-2 border-danger font-medium' : isEmpty ? 'bg-black/20 opacity-30' : 'text-text-2 opacity-50'}`}>
                      <span className="w-8 text-right pr-2 text-text-3 select-none text-[9px] font-mono">{line.left.num || ''}</span>
                      <pre className="flex-1 whitespace-pre-wrap break-all pl-2" dangerouslySetInnerHTML={{ __html: isEmpty ? ' ' : highlightSyntax(line.left.value) }} />
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="bg-black/20 pb-2">
              <div className="px-4 py-1.5 bg-black/35 border-b border-glass-border text-[9px] uppercase tracking-wider text-text-3 sticky top-0 z-10 flex justify-between items-center">
                <span>Optimized Code</span>
                <CopyButton text={newCode} label="Copy Optimized" />
              </div>
              <div className="py-2">
                {lines.map((line, idx) => {
                  const isAdded = line.right.type === 'added';
                  const isEmpty = line.right.type === 'empty';
                  return (
                    <div key={idx} className={`flex items-start px-2 ${isAdded ? 'bg-success/15 text-success border-l-2 border-success font-medium' : isEmpty ? 'bg-black/20 opacity-30' : 'text-text-1'}`}>
                      <span className="w-8 text-right pr-2 text-text-3 select-none text-[9px] font-mono">{line.right.num || ''}</span>
                      <pre className="flex-1 whitespace-pre-wrap break-all pl-2" dangerouslySetInnerHTML={{ __html: isEmpty ? ' ' : highlightSyntax(line.right.value) }} />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  } else {
    const lines = getDiff(oldCode, newCode);
    return (
      <div className={`flex flex-col border border-glass-border rounded-xl overflow-hidden bg-black/40 font-mono text-[11px] leading-relaxed select-none ${fullHeight ? 'h-full flex-1' : ''}`}>
        <div className="flex flex-wrap justify-between items-center px-4 py-2 gap-2 bg-black/20 border-b border-glass-border">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[10px] uppercase font-bold text-text-3 tracking-wider">Interactive Diff Viewer</span>
            <CopyButton text={oldCode} label="Copy Original" />
            <CopyButton text={newCode} label="Copy Optimized" />
          </div>
          <div className="flex gap-2">
            <button 
              onClick={() => setViewMode('side-by-side')}
              className={`px-2.5 py-1 rounded text-[9px] uppercase font-bold transition-all cursor-pointer ${viewMode === 'side-by-side' ? 'bg-primary text-white font-semibold' : 'bg-black/30 text-text-3 border border-glass-border'}`}
            >
              Side-by-Side
            </button>
            <button 
              onClick={() => setViewMode('inline')}
              className={`px-2.5 py-1 rounded text-[9px] uppercase font-bold transition-all cursor-pointer ${viewMode === 'inline' ? 'bg-primary text-white font-semibold' : 'bg-black/30 text-text-3 border border-glass-border'}`}
            >
              Inline
            </button>
          </div>
        </div>
        
        {isIdentical && (
          <div className="flex items-center justify-center gap-2 py-2 px-4 bg-success-bg/10 border-b border-glass-border text-success text-[10px] uppercase font-bold tracking-wider animate-pulse-soft">
            <CheckCircle size={12} /> Component is fully optimized — No changes recommended
          </div>
        )}
        
        <div className={`overflow-y-auto ${fullHeight ? 'flex-1 min-h-0' : 'py-2 max-h-[380px]'}`}>
          {lines.map((line, idx) => {
            const isAdded = line.type === 'added';
            const isRemoved = line.type === 'removed';
            return (
              <div key={idx} className={`flex items-start px-3 ${isAdded ? 'bg-success/15 text-success border-l-2 border-success font-medium' : isRemoved ? 'bg-danger/10 text-danger border-l-2 border-danger font-medium' : 'text-text-2 opacity-50'}`}>
                <span className="w-12 text-right pr-2 text-text-3 select-none text-[9px] font-mono">
                  {isAdded ? `+${line.rightNum}` : isRemoved ? `-${line.leftNum}` : ` ${line.leftNum}`}
                </span>
                <pre className="flex-1 whitespace-pre-wrap break-all pl-2" dangerouslySetInnerHTML={{ __html: highlightSyntax(line.value) }} />
              </div>
            );
          })}
        </div>
      </div>
    );
  }
}
