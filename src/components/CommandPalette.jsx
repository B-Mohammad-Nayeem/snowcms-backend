import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Monitor, Sun, Moon, Trash2, Play, LogOut, LayoutDashboard, Activity, Clock, Settings, Command, Network, Shield } from 'lucide-react';

export default function CommandPalette({ isOpen, onClose, onToggleTheme, onClearCache, onDisconnect, isConnected }) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      // Timeout to focus after animation/render completes
      setTimeout(() => inputRef.current?.focus(), 50);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const items = [
    { id: 'nav-dashboard', label: 'Go to Dashboard', category: 'Navigation', icon: LayoutDashboard, action: () => navigate('/app') },
    { id: 'nav-scanner', label: 'Go to Scanner', category: 'Navigation', icon: Activity, action: () => navigate('/app/scan') },
    { id: 'nav-history', label: 'Go to History', category: 'Navigation', icon: Clock, action: () => navigate('/app/history') },
    // { id: 'nav-integrations', label: 'Go to Integrations', category: 'Navigation', icon: Network, action: () => navigate('/app/integrations') },
    // { id: 'nav-admin', label: 'Go to Admin Panel', category: 'Navigation', icon: Shield, action: () => navigate('/app/admin') },
    { id: 'nav-settings', label: 'Go to Settings', category: 'Navigation', icon: Settings, action: () => navigate('/app/settings') },
    { id: 'action-theme', label: 'Toggle Dark/Light Mode', category: 'System Actions', icon: Sun, action: onToggleTheme },
    { id: 'action-cache', label: 'Clear Script Cache', category: 'System Actions', icon: Trash2, action: onClearCache },
    ...(isConnected ? [
      { id: 'action-scan', label: 'Trigger Diagnostic Scan', category: 'Instance', icon: Play, action: () => navigate('/app/scan?run=true') },
      { id: 'action-disconnect', label: 'Disconnect Instance', category: 'Instance', icon: LogOut, action: onDisconnect }
    ] : [])
  ];

  const filteredItems = items.filter(item => 
    item.label.toLowerCase().includes(query.toLowerCase()) ||
    item.category.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    // Scroll selected item into view if out of bounds
    if (listRef.current) {
      const selectedEl = listRef.current.children[selectedIndex];
      if (selectedEl) {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isOpen) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev + 1) % filteredItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev - 1 + filteredItems.length) % filteredItems.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filteredItems[selectedIndex]) {
          filteredItems[selectedIndex].action();
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filteredItems, selectedIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4 md:px-0">
      {/* Backdrop overlay */}
      <div 
        className="fixed inset-0 bg-black/60 backdrop-blur-[6px] transition-opacity"
        onClick={onClose}
      />

      {/* Main Palette Modal */}
      <div className="w-full max-w-lg glass dark:bg-[#0c0d14]/95 bg-white/95 rounded-2xl border border-glass-border/80 shadow-2xl overflow-hidden relative z-10 animate-fade-in-up">
        {/* Search Input block */}
        <div className="flex items-center border-b border-glass-border/40 px-4 py-3.5 bg-black/20">
          <Search size={18} className="text-text-3 mr-3 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Type a command or navigate..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            className="w-full bg-transparent border-none outline-none text-text-1 text-sm font-sans placeholder-text-3"
          />
          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/30 border border-glass-border text-[9px] font-mono text-text-3 select-none">
            <span className="text-[10px]">ESC</span>
          </div>
        </div>

        {/* Results List */}
        {filteredItems.length === 0 ? (
          <div className="px-6 py-10 text-center text-text-3 text-xs font-mono">
            No commands matched "{query}"
          </div>
        ) : (
          <div ref={listRef} className="max-h-[300px] overflow-y-auto py-2">
            {filteredItems.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = selectedIndex === idx;
              
              // Group dividers if category changes
              const showDivider = idx === 0 || filteredItems[idx - 1].category !== item.category;

              return (
                <div key={item.id}>
                  {showDivider && (
                    <div className="px-4 py-1.5 text-[9px] uppercase font-bold text-text-3 tracking-widest bg-black/5 dark:bg-black/10">
                      {item.category}
                    </div>
                  )}
                  <div
                    onClick={() => {
                      item.action();
                      onClose();
                    }}
                    className={`flex items-center justify-between px-4 py-2.5 cursor-pointer text-xs font-medium transition-all ${
                      isSelected 
                        ? 'bg-primary/10 text-text-h border-l-2 border-primary pl-3.5' 
                        : 'text-text-2 hover:bg-glass-surface hover:text-text-1'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon size={14} className={isSelected ? 'text-primary' : 'text-text-3'} />
                      <span>{item.label}</span>
                    </div>
                    {isSelected && (
                      <span className="text-[9px] font-mono uppercase bg-primary/20 text-primary px-1.5 py-0.5 rounded font-bold">Enter</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Footer shortcuts helper */}
        <div className="px-4 py-2.5 border-t border-glass-border/30 bg-black/15 flex items-center justify-between text-[10px] text-text-3 font-mono">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">↑↓ <span className="font-sans">Navigate</span></span>
            <span className="flex items-center gap-1">↵ <span className="font-sans">Select</span></span>
          </div>
          <span className="flex items-center gap-1"><Command size={10} />K <span className="font-sans">to close</span></span>
        </div>
      </div>
    </div>
  );
}
