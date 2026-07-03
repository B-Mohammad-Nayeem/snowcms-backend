import React from 'react';

export default function Markdown({ text }) {
  if (!text) return null;
  
  const blocks = text.split(/\n/);
  const renderedBlocks = [];
  const listItems = [];
  
  const parseInline = (str) => {
    if (!str) return '';
    const parts = str.split(/(\*\*.*?\*\*|`.*?`)/);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={idx} className="text-text-h font-semibold">{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={idx} className="font-mono text-primary dark:bg-black/30 bg-black/5 border border-glass-border px-1.5 py-0.5 rounded text-[11px] mx-0.5">
            {part.slice(1, -1)}
          </code>
        );
      }
      return part;
    });
  };

  const flushList = (key) => {
    if (listItems.length > 0) {
      renderedBlocks.push(
        <ul key={`ul-${key}`} className="list-disc list-inside space-y-1.5 my-2 pl-4 text-text-2 font-light">
          {listItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed text-xs">
              {item}
            </li>
          ))}
        </ul>
      );
      listItems.length = 0;
    }
  };

  blocks.forEach((block, blockIdx) => {
    const trimmed = block.trim();
    if (!trimmed) {
      flushList(blockIdx);
      return;
    }
    
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const content = trimmed.substring(2);
      listItems.push(parseInline(content));
    } else {
      flushList(blockIdx);
      
      if (trimmed.startsWith('#### ')) {
        renderedBlocks.push(
          <h5 key={blockIdx} className="text-xs font-semibold text-text-h mt-3 mb-1 tracking-wide">
            {parseInline(trimmed.substring(5))}
          </h5>
        );
      } else if (trimmed.startsWith('### ')) {
        renderedBlocks.push(
          <h4 key={blockIdx} className="text-sm font-semibold text-text-h mt-4 mb-1.5 tracking-tight">
            {parseInline(trimmed.substring(4))}
          </h4>
        );
      } else if (trimmed.startsWith('## ')) {
        renderedBlocks.push(
          <h3 key={blockIdx} className="text-base font-light text-text-h mt-5 mb-2 border-b border-glass-border pb-1">
            {parseInline(trimmed.substring(3))}
          </h3>
        );
      } else {
        renderedBlocks.push(
          <p key={blockIdx} className="text-xs text-text-1/90 leading-relaxed font-light mb-2">
            {parseInline(block)}
          </p>
        );
      }
    }
  });
  
  flushList('end');
  return <div className="space-y-1">{renderedBlocks}</div>;
}
