import React, { useState, useEffect } from 'react';
import { Sparkles, ArrowRight, ArrowLeft, X } from 'lucide-react';

export default function ProductTour({ isOpen, onClose }) {
  const [currentStep, setCurrentStep] = useState(0);
  const [coords, setCoords] = useState(null);

  const steps = [
    {
      targetId: 'step-scope',
      title: '1. Select Scan Target',
      content: 'Determine your diagnostic boundary. Analyze specific Custom Applications, Update Sets, or upload a local XML file for zero-creds offline checking.'
    },
    {
      targetId: 'step-scan-btn',
      title: '2. Execute Scan Engine',
      content: 'Run the static code parser. When completed, SNOW compiles metrics and alerts for Business Rules, Script Includes, and Client Scripts.'
    },
    {
      targetId: 'step-ai-panel',
      title: '3. Gemini Logic Tools',
      content: 'Trigger Gemini Logic Probes to identify semantic code overlaps, or initiate automated Refactoring Fixes to optimize synchronicity issues. (Note: Appears in results after running a scan).'
    },
    {
      targetId: 'step-terminal',
      title: '4. Diag Log Console',
      content: 'Toggle the floating terminal panel to view real-time operations, execution timings, and detailed LLM reasoning logs.'
    }
  ];

  const updateCoordinates = React.useCallback(() => {
    if (!isOpen) return;
    const activeStep = steps[currentStep];
    const el = document.getElementById(activeStep.targetId);
    
    if (el) {
      // Check if element is in viewport
      const box = el.getBoundingClientRect();
      const isInViewport = (
        box.top >= 0 &&
        box.left >= 0 &&
        box.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
        box.right <= (window.innerWidth || document.documentElement.clientWidth)
      );

      // Scroll into view if needed
      if (!isInViewport) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      
      const update = () => {
        const newBox = el.getBoundingClientRect();
        setCoords({
          top: newBox.top,
          left: newBox.left,
          width: newBox.width,
          height: newBox.height,
          centered: false
        });
      };
      
      // Multi-pass coordinates update to handle scroll animations smoothly
      update();
      setTimeout(update, 100);
      setTimeout(update, 300);
    } else {
      // Element not present in DOM yet (e.g. scan results panels) - center on viewport
      setCoords({
        top: window.innerHeight / 2,
        left: window.innerWidth / 2,
        width: 0,
        height: 0,
        centered: true
      });
    }
  }, [currentStep, isOpen]);

  useEffect(() => {
    if (isOpen) {
      updateCoordinates();
      window.addEventListener('resize', updateCoordinates);
      window.addEventListener('scroll', updateCoordinates);
    }
    return () => {
      window.removeEventListener('resize', updateCoordinates);
      window.removeEventListener('scroll', updateCoordinates);
    };
  }, [isOpen, currentStep, updateCoordinates]);

  if (!isOpen || !coords) return null;

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      localStorage.setItem('snow_tour_completed', 'true');
      onClose();
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const activeStep = steps[currentStep];

  // Determine tooltip layout properties to keep inside screen bounds
  const isAbove = coords.top + coords.height + 200 > window.innerHeight;

  const tooltipStyle = {
    position: 'fixed',
    top: coords.centered 
      ? '50%'
      : (isAbove 
          ? (Math.max(16, coords.top - 188)) + 'px' 
          : (Math.min(window.innerHeight - 200, coords.top + coords.height + 12)) + 'px'),
    left: coords.centered
      ? '50%'
      : (Math.max(16, Math.min(window.innerWidth - 340, coords.left + (coords.width / 2) - 160)) + 'px'),
    transform: coords.centered ? 'translate(-50%, -50%)' : 'none',
    width: '320px',
    zIndex: 100
  };

  return (
    <div className="fixed inset-0 z-[60] font-sans">
      {/* High-fidelity masked dimming backdrop */}
      <svg className="fixed inset-0 w-full h-full pointer-events-none z-[55]">
        <defs>
          <mask id="tour-mask">
            {/* Opaque white covers whole viewport */}
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {/* Transparent hole cutout over target component */}
            {!coords.centered && (
              <rect 
                x={coords.left - 6} 
                y={coords.top - 6} 
                width={coords.width + 12} 
                height={coords.height + 12} 
                rx="12" 
                fill="black" 
              />
            )}
          </mask>
        </defs>
        {/* Dimming background rect with cutout mask */}
        <rect 
          x="0" 
          y="0" 
          width="100%" 
          height="100%" 
          fill="rgba(0, 0, 0, 0.65)" 
          mask="url(#tour-mask)" 
          className="pointer-events-auto"
        />
      </svg>

      {/* High-fidelity glowing selector cutout ring */}
      {!coords.centered && (
        <div 
          className="fixed border-2 border-primary rounded-xl transition-all duration-300 shadow-[0_0_20px_var(--color-primary-glow)] pointer-events-none z-[99]"
          style={{
            top: coords.top - 6 + 'px',
            left: coords.left - 6 + 'px',
            width: coords.width + 12 + 'px',
            height: coords.height + 12 + 'px'
          }}
        />
      )}

      {/* Floating Tooltip Card */}
      <div 
        style={tooltipStyle}
        className="glass dark:bg-[#0c0d14]/95 bg-white/95 border border-glass-border shadow-2xl rounded-2xl p-5 pointer-events-auto animate-fade-in-up"
      >
        <div className="flex justify-between items-start mb-3">
          <div className="flex items-center gap-1.5">
            <Sparkles size={14} className="text-primary animate-pulse" />
            <span className="text-[10px] uppercase font-bold text-primary tracking-widest font-mono">Guided Tour</span>
          </div>
          <button 
            onClick={onClose}
            className="p-1 rounded hover:bg-black/20 text-text-3 hover:text-text-1 transition-colors cursor-pointer"
          >
            <X size={12} />
          </button>
        </div>

        <h4 className="text-sm font-semibold text-text-h mb-1.5">{activeStep.title}</h4>
        <p className="text-text-2 text-xs font-light leading-relaxed mb-4">{activeStep.content}</p>

        {/* Action Controls */}
        <div className="flex justify-between items-center border-t border-glass-border/40 pt-3">
          <span className="text-[10px] text-text-3 font-mono">Step {currentStep + 1} of {steps.length}</span>
          
          <div className="flex gap-2">
            {currentStep > 0 && (
              <button 
                onClick={handleBack}
                className="p-1.5 rounded-lg border border-glass-border hover:bg-glass-surface hover:text-text-1 text-text-2 transition-all cursor-pointer"
                title="Back"
              >
                <ArrowLeft size={12} />
              </button>
            )}
            <button 
              onClick={handleNext}
              className="px-3 py-1.5 rounded-lg btn-primary text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 hover:shadow-glow-primary transition-all cursor-pointer text-white"
            >
              <span>{currentStep === steps.length - 1 ? 'Finish' : 'Next'}</span>
              <ArrowRight size={10} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
