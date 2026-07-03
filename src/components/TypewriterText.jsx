import React, { useState, useEffect } from 'react';
import Markdown from './Markdown';

export default function TypewriterText({ text, speed = 12 }) {
  const [displayedText, setDisplayedText] = useState('');
  const [isTyping, setIsTyping] = useState(true);

  useEffect(() => {
    if (!text) {
      setDisplayedText('');
      setIsTyping(false);
      return;
    }

    setDisplayedText('');
    setIsTyping(true);

    let wordIndex = 0;
    const words = text.split(/(\s+)/);
    
    const interval = setInterval(() => {
      if (wordIndex >= words.length) {
        clearInterval(interval);
        setIsTyping(false);
        return;
      }
      setDisplayedText(prev => prev + (words[wordIndex] || ''));
      wordIndex++;
    }, speed);

    return () => clearInterval(interval);
  }, [text, speed]);

  const handleSkip = () => {
    if (isTyping) {
      setDisplayedText(text);
      setIsTyping(false);
    }
  };

  return (
    <div 
      onClick={handleSkip} 
      className={`relative cursor-pointer ${isTyping ? 'select-none' : ''}`}
      title={isTyping ? "Click to reveal instantly" : ""}
    >
      <Markdown text={displayedText} />
      {isTyping && (
        <span className="inline-block w-1.5 h-3.5 bg-primary animate-pulse ml-1 align-middle"></span>
      )}
    </div>
  );
}
