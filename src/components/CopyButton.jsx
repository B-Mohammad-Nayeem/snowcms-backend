import React, { useState } from 'react';
import { Copy, CheckCircle } from 'lucide-react';

export default function CopyButton({ text, label = 'Copy Script' }) {
  const [copied, setCopied] = useState(false);
  
  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  
  return (
    <button 
      onClick={handleCopy}
      className="px-2.5 py-1.5 rounded bg-black/40 text-text-2 hover:text-text-1 border border-glass-border text-[9px] uppercase font-bold transition-all flex items-center gap-1 cursor-pointer"
    >
      {copied ? <CheckCircle size={10} className="text-success" /> : <Copy size={10} />}
      {copied ? 'Copied!' : label}
    </button>
  );
}
