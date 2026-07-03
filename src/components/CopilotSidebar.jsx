import React, { useState, useEffect, useRef } from 'react';
import { X, Send, Sparkles, Loader2 } from 'lucide-react';
import Markdown from './Markdown';

export default function CopilotSidebar({ isOpen, onClose, conflictContext }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const chatEndRef = useRef(null);

  // Initialize/reset chat on conflict change
  useEffect(() => {
    if (isOpen) {
      if (conflictContext) {
        const tableName = conflictContext.table || 'ServiceNow';
        setMessages([
          {
            role: 'assistant',
            content: `Hi! I'm your **SNOW Copilot**. I have indexed the active components on the table \`${tableName}\`.\n\nAsk me anything about these rule warnings, GlideRecord performance loops, or how to write non-blocking asynchronous alternatives.`
          }
        ]);
      } else {
        setMessages([
          {
            role: 'assistant',
            content: `Hi! I'm your **SNOW Copilot**, an expert AI assistant for ServiceNow.\n\nI can help you write GlideRecord scripts, understand complex architecture, or debug platform APIs. What are we building today?`
          }
        ]);
      }
      setError('');
    }
  }, [isOpen, conflictContext]);

  // Scroll to bottom on new message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMessage = { role: 'user', content: input };
    const updatedMessages = [...messages, userMessage];
    
    setMessages(updatedMessages);
    setInput('');
    setLoading(true);
    setError('');

    try {
      const req = await fetch('/api/analysis/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedMessages,
          conflictContext
        })
      });
      const res = await req.json();

      if (!req.ok) throw new Error(res.error || 'Failed to get reply from Copilot');

      setMessages(prev => [...prev, { role: 'assistant', content: res.reply }]);
    } catch (err) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-y-0 right-0 w-80 sm:w-96 z-45 glass dark:bg-[#0c0d14]/95 bg-white/95 border-l border-glass-border/80 shadow-2xl flex flex-col animate-fade-in-up md:my-4 md:mr-4 md:rounded-2xl md:h-[calc(100vh-32px)] overflow-hidden">
      {/* Sidebar Header */}
      <div className="px-5 py-4 bg-black/25 border-b border-glass-border/40 flex justify-between items-center relative z-10">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-primary animate-pulse" />
          <h3 className="text-sm font-semibold text-text-h">SNOW Copilot</h3>
        </div>
        <button 
          onClick={onClose}
          className="p-1.5 rounded-lg text-text-3 hover:text-text-1 hover:bg-black/35 transition-colors cursor-pointer"
        >
          <X size={15} />
        </button>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-black/5">
        {messages.map((msg, idx) => (
          <div 
            key={idx} 
            className={`flex flex-col max-w-[85%] ${msg.role === 'user' ? 'ml-auto items-end' : 'mr-auto items-start'}`}
          >
            {/* Sender Label */}
            <span className="text-[9px] uppercase tracking-wider font-bold text-text-3 mb-1 pl-1">
              {msg.role === 'user' ? 'You' : 'Copilot'}
            </span>
            
            {/* Bubble */}
            <div className={`px-4 py-3 rounded-2xl text-xs font-light leading-relaxed border ${
              msg.role === 'user' 
                ? 'bg-primary/10 border-primary/20 text-text-1 rounded-tr-none shadow-[0_2px_8px_rgba(139,92,246,0.05)]' 
                : 'bg-glass border-glass-border text-text-1 rounded-tl-none shadow-sm'
            }`}>
              <Markdown text={msg.content} />
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex flex-col max-w-[85%] mr-auto items-start">
            <span className="text-[9px] uppercase tracking-wider font-bold text-text-3 mb-1 pl-1">Now Assist</span>
            <div className="px-4 py-3 rounded-2xl rounded-tl-none border bg-glass border-glass-border text-text-3 flex items-center gap-2.5">
              <Loader2 size={13} className="animate-spin text-primary" />
              <span className="text-[11px] font-mono animate-pulse">Thinking...</span>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-danger-bg border border-danger/20 rounded-xl text-[#fca5a5] text-[11px] font-mono leading-relaxed">
            ✖ Error: {error}
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Input Message Form */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-glass-border bg-black/15 flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about this script..."
          disabled={loading}
          className="flex-1 bg-black/25 dark:bg-black/40 border border-glass-border px-3.5 py-2.5 rounded-xl text-xs text-text-1 placeholder-text-3 outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20 transition-all font-sans"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="p-2.5 rounded-xl btn-primary shadow-lg disabled:opacity-40 disabled:bg-none disabled:border disabled:border-glass-border hover:shadow-glow-primary transition-all cursor-pointer flex items-center justify-center shrink-0"
        >
          <Send size={13} />
        </button>
      </form>
    </div>
  );
}
