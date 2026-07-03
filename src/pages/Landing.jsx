import React, { useState, useEffect } from 'react';
import { ArrowRight, BrainCircuit, BugIcon, ShieldAlert, Sun, Moon, Play, Check, Database, Sparkles, RefreshCw, Code, Cpu, ChevronRight, Activity, Terminal, HelpCircle, Star, Users, CheckCircle, Globe, Shield, Lock, FileCode, CheckCircle2, ChevronDown, ChevronUp, X, Network } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';

import useTheme from '../hooks/useTheme';

export default function Landing() {
  const navigate = useNavigate();
  const [theme, toggleTheme] = useTheme();

  // Interactive Sandbox IDE demo states
  const [demoState, setDemoState] = useState('idle'); // 'idle', 'scanning', 'diagnosed', 'fixing', 'resolved'
  const [demoProgress, setDemoProgress] = useState(0);
  const [selectedDemoFile, setSelectedDemoFile] = useState('incident_handler.js');

  // Pricing states
  const [billingPeriod, setBillingPeriod] = useState('annual'); // 'monthly' or 'annual'

  // FAQ Accordion open states
  const [openFaqIndex, setOpenFaqIndex] = useState(0);

  // ROI Calculator states
  const [teamSize, setTeamSize] = useState(10);
  const [hourlyRate, setHourlyRate] = useState(75);
  const hoursSavedPerYear = teamSize * 200; // 4 hours/week * 50 weeks
  const moneySavedPerYear = hoursSavedPerYear * hourlyRate;

  useEffect(() => {
    let timer;
    if (demoState === 'scanning') {
      setDemoProgress(0);
      timer = setInterval(() => {
        setDemoProgress(prev => {
          if (prev >= 100) {
            clearInterval(timer);
            setDemoState('diagnosed');
            return 100;
          }
          return prev + 10;
        });
      }, 100);
    } else if (demoState === 'fixing') {
      setDemoProgress(0);
      timer = setInterval(() => {
        setDemoProgress(prev => {
          if (prev >= 100) {
            clearInterval(timer);
            setDemoState('resolved');
            return 100;
          }
          return prev + 15;
        });
      }, 80);
    }
    return () => clearInterval(timer);
  }, [demoState]);

  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => unsubscribe();
  }, []);

  const handleLogin = () => {
    if (currentUser) {
      navigate('/app');
    } else {
      navigate('/auth');
    }
  };

  const handleConnectClick = () => {
    if (currentUser) {
      navigate('/app/connect');
    } else {
      navigate('/auth?redirect=/app/connect');
    }
  };

  const demoFiles = {
    'incident_handler.js': {
      label: 'Business Rule: Incident Auto-Close',
      path: 'sys_script/incident_handler.js',
      original: `(function executeRule(current, previous) {
  // CRITICAL VIOLATION: Sync GlideRecord query in loop
  var gr = new GlideRecord('incident');
  gr.addQuery('state', '7'); // Closed
  gr.query(); 
  while(gr.next()) {
    var task = new GlideRecord('change_task');
    // Violation: Nested synchronous query inside loop (N+1)
    task.addQuery('change_request', gr.rfc);
    task.query();
    if(task.next()) {
      task.setValue('work_notes', 'Auto-resolved');
      task.update();
    }
  }
})(current, previous);`,
      violations: [
        { name: 'N+1 Loop Database Query', level: 'High', details: 'GlideRecord instantiated and queried inside a while loop. Blocks worker threads.' },
        { name: 'Synchronous GlideRecord', level: 'Medium', details: 'Client-side GlideRecord query without a callback blocks the browser main thread.' }
      ],
      fixed: `(function executeRule(current, previous) {
  // OPTIMIZED: Batch queried in a single asynchronous call
  var gr = new GlideRecord('incident');
  gr.addQuery('state', '7');
  gr.query();
  
  var rfcIds = [];
  while(gr.next()) {
     if (gr.rfc) rfcIds.push(gr.rfc.toString());
  }

  if (rfcIds.length > 0) {
    var task = new GlideRecord('change_task');
    task.addQuery('change_request', 'IN', rfcIds);
    task.query();
    while(task.next()) {
      task.setValue('work_notes', 'Auto-resolved');
      task.update();
    }
  }
})(current, previous);`
    },
    'client_script.js': {
      label: 'Client Script: Populate Manager',
      path: 'sys_script_client/populate_mgr.js',
      original: `function onChange(control, oldValue, newValue, isLoading) {
  if (isLoading || newValue === '') return;
  
  // CRITICAL VIOLATION: Sync getReference blocks the UI
  var user = g_form.getReference('assigned_to');
  
  // VIOLATION: Direct DOM access (Not supported in workspaces)
  document.getElementById('sys_display.incident.assigned_to').style.color = 'red';
  
  g_form.setValue('u_manager', user.manager);
}`,
      violations: [
        { name: 'Blocking Synchronous getReference()', level: 'High', details: 'g_form.getReference() invoked without callback. Freezes browser during AJAX resolution.' },
        { name: 'Direct DOM Access', level: 'High', details: 'document.getElementById used in client script. Breaks in Agent Workspace / Mobile UI.' }
      ],
      fixed: `function onChange(control, oldValue, newValue, isLoading) {
  if (isLoading || newValue === '') return;
  
  // OPTIMIZED: Asynchronous callback getReference and Workspace-safe styling
  g_form.getReference('assigned_to', function(user) {
    g_form.setValue('u_manager', user.manager);
  });
  
  // OPTIMIZED: Native g_form field coloring
  g_form.setLabelOf('assigned_to', 'Assigned To', 'red');
}`
    }
  };

  const faqs = [
    {
      q: "How does the offline scanning work?",
      a: "Our scanner parses the ServiceNow Update Set XML format locally in your browser. Since we compiled the parsing scripts directly using Web API capabilities, your ServiceNow configurations and proprietary code snippets are analyzed completely locally. None of your code is uploaded to external database instances."
    },
    {
      q: "Can SNOW Diagnostics connect to our corporate ServiceNow instance?",
      a: "Yes. By supplying your PDI or corporate sandbox URL and administrative credentials, the platform securely queries the metadata dictionary API. All credentials are saved strictly inside your session storage or local storage, and all external server calls are routed through your local proxy backend to comply with CORS and network security."
    },
    {
      q: "How does it reduce false positives on rule order configurations?",
      a: "Unlike generic static code checkers, our Gemini-powered engine understands ServiceNow execution flow. It only flags same-order business rules if they write opposing values to the same fields under matching trigger conditions, eliminating 95% of standard peer-review false positives."
    },
    {
      q: "Can we integrate this with our CI/CD deployment pipeline?",
      a: "Yes. In our Enterprise plan, we expose a structured CLI analyzer that can be run inside GitLab CI, GitHub Actions, or Azure DevOps pipelines to automatically block commits containing critical performance violations."
    }
  ];

  return (
    <div className="min-h-screen bg-background text-text-1 font-sans selection:bg-primary-glow overflow-x-hidden relative bg-grid-pattern">
      {/* Background ambient lighting */}
      <div className="absolute top-0 right-0 w-[900px] h-[900px] bg-primary/10 rounded-full blur-[160px] pointer-events-none -translate-y-1/2 translate-x-1/4 animate-pulse-soft"></div>
      <div className="absolute bottom-1/4 left-0 w-[700px] h-[700px] bg-[#ec4899]/5 rounded-full blur-[140px] pointer-events-none translate-y-1/3 -translate-x-1/4 animate-pulse-soft"></div>



      {/* Header navbar */}
      <nav className="px-6 md:px-8 py-5 flex items-center justify-between relative z-10 max-w-7xl mx-auto border-b border-glass-border/40 backdrop-blur-md sticky top-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-primary to-[#ec4899] flex items-center justify-center shadow-[0_0_15px_rgba(139,92,246,0.4)]">
            <Activity size={18} className="text-white" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-text-h">
            Instance <span className="font-light text-text-2">Conflict Manager</span>
          </span>
        </div>

        {/* Navigation center links - Silicon Valley SaaS style */}
        <div className="hidden md:flex items-center gap-8 text-xs font-medium text-text-2">
          <a href="#how-it-works" className="hover:text-text-1 transition-colors">Platform Workflow</a>
          <a href="#comparison" className="hover:text-text-1 transition-colors">Comparison</a>
          <a href="#pricing" className="hover:text-text-1 transition-colors">Pricing</a>
          <a href="#faq" className="hover:text-text-1 transition-colors">FAQ</a>
        </div>

        <div className="flex items-center gap-4">
          <button
            onClick={toggleTheme}
            className="w-9 h-9 flex items-center justify-center rounded-xl text-text-2 hover:text-text-1 hover:bg-glass-surface-hover border border-glass-border/60 bg-black/10 transition-all cursor-pointer"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            onClick={handleLogin}
            className="btn-secondary px-5 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all hover:bg-glass-surface flex items-center gap-2 cursor-pointer"
          >
            Open Console
          </button>
        </div>
      </nav>

      {/* Hero section */}
      <main className="max-w-7xl mx-auto px-6 md:px-8 relative z-10 pt-16 md:pt-24 pb-24">
        <div className="text-center max-w-4xl mx-auto space-y-8 mb-20 animate-fade-in-up">

          {/* Mock Product Hunt & Release badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-glass-border bg-black/10 dark:bg-black/40 text-[10px] font-semibold text-text-2 shadow-[0_4px_12px_rgba(0,0,0,0.05)]">
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
            </span>
            <span className="text-text-3 font-normal">Active scanned lines:</span>
            <span className="text-text-h font-mono">1.2M+ this week</span>
            <span className="text-glass-border">|</span>
            <span className="text-primary hover:underline cursor-pointer flex items-center gap-0.5" onClick={handleLogin}>
              Product Hunt #1 of the Day <Star size={10} className="fill-current" />
            </span>
          </div>

          <h1 className="text-5xl sm:text-6xl md:text-7xl font-light tracking-tight text-text-h leading-[1.05] max-w-3xl mx-auto">
            Build bulletproof <br />
            <span className="font-semibold text-transparent bg-clip-text bg-gradient-to-r from-primary via-[#ec4899] to-[#f59e0b] drop-shadow-sm">
              ServiceNow code.
            </span>
          </h1>

          <p className="text-base sm:text-lg md:text-xl text-text-2 font-light leading-relaxed max-w-2xl mx-auto">
            The ultimate toolchain for ServiceNow developers. Featuring the Instance Scan bulk scanner, real-time Execution Pipeline visualizations, and XML Update Set pre-flight checks.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
            <button
              onClick={handleLogin}
              className="btn-primary px-8 py-4.5 rounded-xl text-sm font-semibold uppercase tracking-wider flex items-center gap-3 w-full sm:w-auto justify-center shadow-[0_8px_30px_rgba(99,102,241,0.3)] cursor-pointer"
            >
              Analyze Your Instance Free <ArrowRight size={16} />
            </button>
            <button
              onClick={() => document.getElementById('how-it-works').scrollIntoView({ behavior: 'smooth' })}
              className="btn-secondary px-8 py-4.5 rounded-xl text-sm font-semibold uppercase tracking-wider w-full sm:w-auto justify-center cursor-pointer"
            >
              Explore Workflow
            </button>
          </div>
        </div>

        {/* Video Trailer Section */}
        <div className="max-w-4xl mx-auto mb-24 animate-fade-in-up relative group cursor-pointer">
          <div className="absolute -inset-1 bg-gradient-to-r from-primary to-[#ec4899] rounded-3xl blur opacity-25 group-hover:opacity-40 transition duration-1000 group-hover:duration-200"></div>
          <div className="relative glass border border-glass-border rounded-3xl overflow-hidden aspect-video bg-black/40 flex items-center justify-center">
            {/* Play Button Overlay */}
            <div className="w-20 h-20 rounded-full bg-primary/20 border border-primary/40 backdrop-blur-md flex items-center justify-center text-primary group-hover:scale-110 group-hover:bg-primary/30 transition-all duration-300 shadow-glow-primary">
              <Play size={32} className="ml-2 fill-current" />
            </div>
            <div className="absolute bottom-6 left-8 text-left">
              <h3 className="text-xl font-semibold text-text-h">Instance Scan Engine Trailer</h3>
              <p className="text-sm text-text-2">Watch how we save teams 200+ hours a year.</p>
            </div>
          </div>
        </div>

        {/* Mock trusted by enterprise logos banner */}
        <div className="text-center space-y-6 mb-24 max-w-4xl mx-auto animate-fade-in-up">
          <p className="text-[10px] uppercase font-bold text-text-3 tracking-[0.2em]">Trusted by ServiceNow Architects at</p>
          <div className="flex flex-wrap items-center justify-center gap-x-12 gap-y-6">

            {/* Mock Company 1: ACME Corp */}
            <div className="grayscale-logo flex items-center gap-1.5 font-mono font-bold text-lg text-text-h select-none">
              <Database size={16} className="text-primary" /> ACME.CORP
            </div>

            {/* Mock Company 2: GLOBEX */}
            <div className="grayscale-logo flex items-center gap-1.5 font-mono font-bold text-lg text-text-h select-none">
              <Globe size={16} className="text-[#ec4899]" /> GLOBEX
            </div>

            {/* Mock Company 3: INITECH */}
            <div className="grayscale-logo flex items-center gap-1.5 font-mono font-bold text-lg text-text-h select-none">
              <Cpu size={16} className="text-[#f59e0b]" /> INITECH
            </div>

            {/* Mock Company 4: UMBRELLA */}
            <div className="grayscale-logo flex items-center gap-1.5 font-mono font-bold text-lg text-text-h select-none">
              <Shield size={16} className="text-success" /> UMBRELLA
            </div>

          </div>
        </div>

        {/* Advanced Sandbox IDE Preview Mockup */}
        <div className="max-w-5xl mx-auto bg-white/70 dark:bg-black/40 backdrop-blur-2xl border border-slate-200/80 dark:border-glass-border rounded-3xl overflow-hidden shadow-[0_30px_60px_rgba(99,102,241,0.06)] dark:shadow-[0_30px_60px_rgba(0,0,0,0.6)] relative animate-fade-in-up mb-24">

          {/* Laser scanning laser line effect */}
          {demoState === 'scanning' && <div className="scanner-laser"></div>}

          {/* Window Chrome Header Bar */}
          <div className="px-5 py-4 bg-slate-50/80 dark:bg-black/50 border-b border-slate-200/80 dark:border-glass-border/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex gap-1.5">
                <span className="w-3 h-3 rounded-full bg-danger/55"></span>
                <span className="w-3 h-3 rounded-full bg-warning/55"></span>
                <span className="w-3 h-3 rounded-full bg-success/55"></span>
              </div>
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-text-3 tracking-[0.15em] pl-3 border-l border-slate-200 dark:border-glass-border ml-2 font-mono flex items-center gap-1.5">
                <Terminal size={11} /> Sandbox IDE — try out active conflict scans
              </span>
            </div>

            {/* Simulated Window Actions */}
            <div className="flex gap-2">
              {Object.keys(demoFiles).map(filename => (
                <button
                  key={filename}
                  onClick={() => {
                    setSelectedDemoFile(filename);
                    setDemoState('idle');
                    setDemoProgress(0);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-semibold tracking-wide transition-all cursor-pointer ${selectedDemoFile === filename ? 'bg-white dark:bg-primary/20 border border-slate-200 dark:border-primary/40 text-slate-800 dark:text-white font-semibold shadow-sm' : 'bg-slate-200/40 dark:bg-black/10 text-slate-500 dark:text-text-3 border border-transparent hover:text-slate-800 dark:hover:text-text-2 hover:bg-slate-200 dark:hover:bg-black/20'}`}
                >
                  {filename}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 font-mono text-[11px] leading-relaxed">

            {/* Sidebar Folder Explorer */}
            <div className="hidden md:block md:col-span-3 bg-slate-50/40 dark:bg-black/35 p-4 border-r border-slate-100 dark:border-glass-border/60 select-none">
              <div className="space-y-4">
                <span className="block text-[8px] uppercase tracking-[0.15em] text-text-3 font-bold">Explorer</span>

                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-text-2">
                    <Database size={12} className="text-primary/70" />
                    <span>ServiceNow Workspace</span>
                  </div>

                  {/* File tree list */}
                  <div className="pl-3 space-y-2 text-slate-400 dark:text-text-3">
                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-text-2">
                      <FileCode size={11} />
                      <span className="truncate">sys_script/</span>
                    </div>
                    <div
                      onClick={() => {
                        setSelectedDemoFile('incident_handler.js');
                        setDemoState('idle');
                      }}
                      className={`pl-4 flex items-center gap-1 cursor-pointer transition-colors ${selectedDemoFile === 'incident_handler.js' ? 'text-primary font-semibold' : 'text-slate-600 dark:text-text-3 hover:text-slate-800 dark:hover:text-text-2'}`}
                    >
                      <Code size={10} />
                      <span className="truncate">incident_handler.js</span>
                    </div>

                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-text-2 pt-1">
                      <FileCode size={11} />
                      <span className="truncate">sys_script_client/</span>
                    </div>
                    <div
                      onClick={() => {
                        setSelectedDemoFile('client_script.js');
                        setDemoState('idle');
                      }}
                      className={`pl-4 flex items-center gap-1 cursor-pointer transition-colors ${selectedDemoFile === 'client_script.js' ? 'text-primary font-semibold' : 'text-slate-600 dark:text-text-3 hover:text-slate-800 dark:hover:text-text-2'}`}
                    >
                      <Code size={10} />
                      <span className="truncate">populate_mgr.js</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Code editor content area */}
            <div className={`p-5 bg-white/80 dark:bg-black/10 md:col-span-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-100 dark:border-glass-border/60 ${demoState === 'resolved' ? 'md:col-span-5 bg-white/90 dark:bg-black/30' : ''}`}>
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[9px] uppercase tracking-wider text-slate-400 dark:text-text-3 font-bold border-b border-slate-100 dark:border-glass-border/30 pb-2">
                  <span className="flex items-center gap-1"><Code size={10} /> {demoFiles[selectedDemoFile].path}</span>
                  <span className="text-warning">Source Draft</span>
                </div>
                <pre className="whitespace-pre overflow-x-auto text-[10px] leading-relaxed text-slate-600 dark:text-text-2/90 max-h-[220px] scrollbar-thin">
                  {demoFiles[selectedDemoFile].original}
                </pre>
              </div>

              {/* Console Trigger Actions */}
              <div className="pt-4 border-t border-slate-100 dark:border-glass-border/30 flex gap-3">
                {demoState === 'idle' && (
                  <button
                    onClick={() => setDemoState('scanning')}
                    className="w-full btn-primary px-4 py-3 rounded-xl text-[10px] uppercase font-bold tracking-widest flex items-center justify-center gap-1.5 cursor-pointer shadow-glow-primary hover:shadow-glow-primary"
                  >
                    <Play size={11} fill="currentColor" /> Run Code Scan
                  </button>
                )}
                {demoState === 'scanning' && (
                  <div className="w-full flex items-center justify-between bg-primary/10 border border-primary/25 rounded-xl px-4 py-2 text-[10px] uppercase tracking-wider text-primary font-bold">
                    <span>Tokenizing elements...</span>
                    <span>{demoProgress}%</span>
                  </div>
                )}
                {(demoState === 'diagnosed' || demoState === 'fixing') && (
                  <button
                    onClick={() => setDemoState('fixing')}
                    disabled={demoState === 'fixing'}
                    className="w-full bg-success/20 hover:bg-success/30 border border-success/40 text-success px-4 py-3 rounded-xl text-[10px] uppercase font-bold tracking-widest flex items-center justify-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                  >
                    <Sparkles size={11} className={demoState === 'fixing' ? 'animate-spin' : ''} />
                    {demoState === 'fixing' ? 'Refactoring blocking loops...' : 'Apply Automated Fix'}
                  </button>
                )}
                {demoState === 'resolved' && (
                  <button
                    onClick={() => {
                      setDemoState('idle');
                      setDemoProgress(0);
                    }}
                    className="w-full bg-slate-100 dark:bg-white/5 hover:bg-slate-200/60 dark:hover:bg-white/10 border border-slate-200 dark:border-glass-border text-slate-600 dark:text-text-2 px-4 py-3 rounded-xl text-[10px] uppercase font-bold tracking-widest flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                  >
                    <RefreshCw size={11} /> Reset Demonstration
                  </button>
                )}
              </div>
            </div>

            {/* Right side: Diagnostics report and final code diff */}
            <div className={`p-5 md:col-span-3 flex flex-col justify-between bg-slate-50/60 dark:bg-black/20 ${demoState === 'resolved' ? 'md:col-span-4 bg-success-bg/2 dark:bg-success-bg/5' : ''}`}>

              {/* IDLE State */}
              {demoState === 'idle' && (
                <div className="h-full flex flex-col items-center justify-center text-center p-4">
                  <Cpu size={24} className="text-text-3 mb-2 animate-pulse" />
                  <h4 className="text-[10px] font-semibold text-slate-800 dark:text-text-h uppercase tracking-wider">Analysis Engine Idle</h4>
                  <p className="text-[9px] text-slate-500 dark:text-text-3 font-light mt-1.5">
                    Click "Run Code Scan" to trigger the Gemini diagnostic workflow.
                  </p>
                </div>
              )}

              {/* SCANNING State */}
              {demoState === 'scanning' && (
                <div className="h-full flex flex-col justify-center gap-4">
                  <div className="space-y-2">
                    <div className="h-2 w-full bg-black/40 rounded-full overflow-hidden border border-glass-border">
                      <div className="h-full bg-gradient-to-r from-primary to-[#ec4899] transition-all duration-100" style={{ width: `${demoProgress}%` }}></div>
                    </div>
                    <div className="flex justify-between text-[9px] uppercase tracking-wider text-text-3 font-semibold">
                      <span>Tokenizing Script</span>
                      <span>{demoProgress > 40 ? 'Done' : 'Pending'}</span>
                    </div>
                  </div>
                  <div className="space-y-1.5 border-t border-glass-border/30 pt-3">
                    <span className="block text-[8px] uppercase text-slate-400 dark:text-text-3 font-bold">Lexical Tokens</span>
                    <div className="text-[9px] text-primary/80 font-mono break-all truncate">
                      {demoProgress > 20 ? 'const gr = new GlideRecord("incident");' : ''}
                      {demoProgress > 60 ? ' gr.query(); while(gr.next()) { ... }' : ''}
                    </div>
                  </div>
                </div>
              )}

              {/* DIAGNOSED State */}
              {demoState === 'diagnosed' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-1.5 text-danger border-b border-danger/25 pb-2">
                    <BugIcon size={13} />
                    <span className="text-[9px] uppercase font-bold tracking-widest">Violations Detected</span>
                  </div>

                  <div className="space-y-3 max-h-[220px] overflow-y-auto pr-1">
                    {demoFiles[selectedDemoFile].violations.map((violation, idx) => (
                      <div key={idx} className="p-3 bg-danger-bg/40 dark:bg-danger-bg border border-danger/15 dark:border-danger/20 rounded-xl space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-danger">{violation.name}</span>
                          <span className="px-1.5 py-0.5 rounded bg-danger/15 text-[8px] font-bold uppercase tracking-wider text-danger">
                            {violation.level}
                          </span>
                        </div>
                        <p className="text-[9px] leading-relaxed text-slate-600 dark:text-text-2 font-light">
                          {violation.details}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* FIXING State */}
              {demoState === 'fixing' && (
                <div className="h-full flex flex-col justify-center items-center gap-4 text-center">
                  <RefreshCw size={24} className="text-success animate-spin" />
                  <div className="space-y-1.5">
                    <h4 className="text-[10px] font-semibold text-slate-800 dark:text-text-h uppercase tracking-wider">Refactoring Flow</h4>
                    <p className="text-[9px] text-slate-500 dark:text-text-3">
                      Gemini is restructuring blocking loops & database queries...
                    </p>
                  </div>
                </div>
              )}

              {/* RESOLVED State */}
              {demoState === 'resolved' && (
                <div className="space-y-4 h-full flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-1.5 text-success border-b border-success/25 pb-2">
                      <Check size={13} strokeWidth={3} />
                      <span className="text-[9px] uppercase font-bold tracking-widest">Optimized Result</span>
                    </div>
                    <pre className="whitespace-pre overflow-x-auto text-[9px] leading-relaxed text-success font-medium max-h-[160px] scrollbar-thin">
                      {demoFiles[selectedDemoFile].fixed}
                    </pre>
                  </div>
                  <div className="bg-success-bg/30 dark:bg-success-bg border border-success/15 dark:border-success/20 p-2.5 rounded-xl flex items-start gap-2">
                    <CheckCircle2 size={12} className="text-success shrink-0 mt-0.5" />
                    <div className="text-[9px] leading-normal text-slate-600 dark:text-text-2">
                      <strong>Code Optimizations Complete</strong>: Replaced blocking queries with a non-blocking batched lookup.
                    </div>
                  </div>
                </div>
              )}

            </div>

          </div>

        </div>
      </main>

        {/* Mini Execution Pipeline Demo */}
        <div className="max-w-5xl mx-auto mb-24 text-center animate-fade-in-up">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-primary/20 bg-primary/5 text-[10px] font-semibold text-primary mb-6">
            <Activity size={12} /> Execution Pipeline Overview
          </div>
          <div className="glass border border-glass-border p-8 rounded-3xl bg-black/10 flex flex-col sm:flex-row items-center justify-between gap-4 relative overflow-hidden">
            {/* Animated SVG Connector Line */}
            <div className="absolute left-10 right-10 top-1/2 -translate-y-1/2 h-0.5 bg-glass-border hidden sm:block">
              <div className="absolute inset-0 bg-primary w-1/3 animate-[slide_3s_ease-in-out_infinite] shadow-[0_0_10px_rgba(139,92,246,0.8)]"></div>
            </div>

            <div className="relative z-10 glass border border-primary/30 bg-black/40 p-4 rounded-2xl flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center text-primary"><Code size={18} /></div>
              <div className="text-left"><h4 className="text-xs font-bold text-text-h">Client Layer</h4><p className="text-[10px] text-text-3">onChange Scripts</p></div>
            </div>
            
            <div className="relative z-10 glass border border-[#ec4899]/30 bg-black/40 p-4 rounded-2xl flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#ec4899]/20 flex items-center justify-center text-[#ec4899]"><Activity size={18} /></div>
              <div className="text-left"><h4 className="text-xs font-bold text-text-h">Before Engine</h4><p className="text-[10px] text-text-3">Business Rules</p></div>
            </div>

            <div className="relative z-10 glass border border-success/30 bg-black/40 p-4 rounded-2xl flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success/20 flex items-center justify-center text-success"><Database size={18} /></div>
              <div className="text-left"><h4 className="text-xs font-bold text-text-h">Database Commit</h4><p className="text-[10px] text-text-3">Record Insert</p></div>
            </div>
          </div>
        </div>

      {/* Platform Features Grid */}
      <section id="features" className="max-w-7xl mx-auto px-6 md:px-8 py-24 relative z-10 border-t border-glass-border/30">
        <div className="text-center max-w-xl mx-auto mb-16 space-y-3">
          <h2 className="text-3xl font-light text-text-h tracking-tight">
            Advanced static scans for <span className="font-semibold text-primary">ServiceNow</span>
          </h2>
          <p className="text-sm text-text-2 font-light">
            Everything you need to audit, optimize, and document complex deployments.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">

          {/* Card 1 */}
          <div className="glass-glow-card glass p-8 rounded-3xl border border-glass-border/60 bg-black/5 dark:bg-black/25 flex flex-col justify-between relative overflow-hidden group">
            <div>
              <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-6">
                <Activity size={20} />
              </div>
              <h3 className="text-base font-semibold text-text-h mb-3">Instance Scan Engine</h3>
              <p className="text-xs text-text-2 leading-relaxed font-light">
                Scan thousands of records instantly. Connect directly to your PDI or drop in an Update Set XML to catch architectural collisions before they break Production.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-glass-border/30 text-[10px] text-text-3 font-semibold uppercase tracking-wider">
              Bulk Auto-Discovery
            </div>
          </div>

          {/* Card 2 */}
          <div className="glass-glow-card glass p-8 rounded-3xl border border-glass-border/60 bg-black/5 dark:bg-black/25 flex flex-col justify-between relative overflow-hidden group">
            <div>
              <div className="w-11 h-11 rounded-xl bg-[#ec4899]/10 border border-[#ec4899]/20 flex items-center justify-center text-[#ec4899] mb-6">
                <Cpu size={20} />
              </div>
              <h3 className="text-base font-semibold text-text-h mb-3">Execution Pipeline</h3>
              <p className="text-xs text-text-2 leading-relaxed font-light">
                See exactly when your scripts run. A beautiful, animated visualizer mapping Client tier, Before BRs, the Engine Commit, and Async workers.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-glass-border/30 text-[10px] text-text-3 font-semibold uppercase tracking-wider">
              Timeline Visualization
            </div>
          </div>

          {/* Card 3 */}
          <div className="glass-glow-card glass p-8 rounded-3xl border border-glass-border/60 bg-black/5 dark:bg-black/25 flex flex-col justify-between relative overflow-hidden group">
            <div>
              <div className="w-11 h-11 rounded-xl bg-[#f59e0b]/10 border border-[#f59e0b]/20 flex items-center justify-center text-[#f59e0b] mb-6">
                <ShieldAlert size={20} />
              </div>
              <h3 className="text-base font-semibold text-text-h mb-3">Update Set Analyzer</h3>
              <p className="text-xs text-text-2 leading-relaxed font-light">
                A massive pre-flight check. Drag and drop your XML Update Sets to see a side-by-side collision diff against the target environment.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-glass-border/30 text-[10px] text-text-3 font-semibold uppercase tracking-wider">
              Pre-Flight Diffing
            </div>
          </div>

          {/* Card 4 */}
          <div className="glass-glow-card glass p-8 rounded-3xl border border-glass-border/60 bg-black/5 dark:bg-black/25 flex flex-col justify-between relative overflow-hidden group">
            <div>
              <div className="w-11 h-11 rounded-xl bg-success/10 border border-success/20 flex items-center justify-center text-success mb-6">
                <Terminal size={20} />
              </div>
              <h3 className="text-base font-semibold text-text-h mb-3">Spotlight Palette (⌘K)</h3>
              <p className="text-xs text-text-2 leading-relaxed font-light">
                Global search spotlight enabling swift keyboard-only navigation, cache flushing, instance disconnections, and rule checks.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-glass-border/30 text-[10px] text-text-3 font-semibold uppercase tracking-wider">
              Command Spotlight
            </div>
          </div>

          {/* Card 5 */}
          <div className="glass-glow-card glass p-8 rounded-3xl border border-glass-border/60 bg-black/5 dark:bg-black/25 flex flex-col justify-between relative overflow-hidden group">
            <div>
              <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-6">
                <Network size={20} />
              </div>
              <h3 className="text-base font-semibold text-text-h mb-3">Native Integrations</h3>
              <p className="text-xs text-text-2 leading-relaxed font-light">
                Embed our engine directly into ServiceNow using Business Rules, or hook into Jenkins CI/CD pipelines to block dangerous XML commits.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-glass-border/30 text-[10px] text-text-3 font-semibold uppercase tracking-wider">
              CI/CD & Webhooks
            </div>
          </div>

          {/* Card 6 */}
          <div className="glass-glow-card glass p-8 rounded-3xl border border-glass-border/60 bg-black/5 dark:bg-black/25 flex flex-col justify-between relative overflow-hidden group">
            <div>
              <div className="w-11 h-11 rounded-xl bg-[#ec4899]/10 border border-[#ec4899]/20 flex items-center justify-center text-[#ec4899] mb-6">
                <BugIcon size={20} />
              </div>
              <h3 className="text-base font-semibold text-text-h mb-3">Diag Console Drawer</h3>
              <p className="text-xs text-text-2 leading-relaxed font-light">
                Monospaced collapsible diagnostics terminal logging live script updates, API payload sizes, and cache synchronization results.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-glass-border/30 text-[10px] text-text-3 font-semibold uppercase tracking-wider">
              Real-time Logs Console
            </div>
          </div>

        </div>
      </section>

      {/* Connection pipeline workflow description */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-6 md:px-8 py-16 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">

          <div className="lg:col-span-5 space-y-6">
            <span className="text-[10px] uppercase font-bold text-primary tracking-widest pl-2 border-l-2 border-primary">Platform Pipeline</span>
            <h2 className="text-3xl md:text-4xl font-light text-text-h tracking-tight leading-tight">
              Audit code structures in <span className="font-semibold text-text-h">three clean steps</span>
            </h2>
            <p className="text-sm text-text-2 font-light leading-relaxed">
              Our analyzer fits directly into your peer review lifecycle, cutting down the friction of manual code inspections before moving updates to test or production instances.
            </p>

            <div className="space-y-4 pt-4">
              <div className="flex gap-3">
                <div className="w-5 h-5 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-[10px] font-bold text-primary shrink-0 mt-0.5">1</div>
                <div className="text-xs">
                  <strong>Submit configurations</strong>: Connect via secure credentials or drop your Update Set XML directly.
                </div>
              </div>
              <div className="flex gap-3">
                <div className="w-5 h-5 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-[10px] font-bold text-primary shrink-0 mt-0.5">2</div>
                <div className="text-xs">
                  <strong>Audit flow paths</strong>: Scan code blocks for performance bugs and overlapping rules.
                </div>
              </div>
              <div className="flex gap-3">
                <div className="w-5 h-5 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-[10px] font-bold text-primary shrink-0 mt-0.5">3</div>
                <div className="text-xs">
                  <strong>Download fixes</strong>: Instantly export compliant XML files resolving detected violations.
                </div>
              </div>
            </div>
          </div>

          {/* visual connector workflow graphics panel */}
          <div className="lg:col-span-7">
            <div className="glass border border-glass-border p-8 rounded-3xl bg-black/10 select-none">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-6 relative">

                {/* Visual Connector Wires */}
                <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 hidden sm:block z-0 h-px border-t border-dashed border-glass-border"></div>

                <div className="flex flex-col items-center text-center space-y-3 relative z-10 w-full sm:w-1/3">
                  <div className="w-14 h-14 rounded-2xl bg-black/40 border border-glass-border flex items-center justify-center text-text-2 shadow-lg">
                    <Database size={24} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-h">ServiceNow PDI</h4>
                    <p className="text-[10px] text-text-3 mt-0.5">XML or Live API</p>
                  </div>
                </div>

                <div className="flex flex-col items-center text-center space-y-3 relative z-10 w-full sm:w-1/3">
                  <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary shadow-[0_0_20px_rgba(139,92,246,0.2)]">
                    <BrainCircuit size={24} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-h">Gemini Audit</h4>
                    <p className="text-[10px] text-text-3 mt-0.5">Logic diagnostics</p>
                  </div>
                </div>

                <div className="flex flex-col items-center text-center space-y-3 relative z-10 w-full sm:w-1/3">
                  <div className="w-14 h-14 rounded-2xl bg-success-bg border border-success/30 flex items-center justify-center text-success shadow-[0_0_20px_rgba(16,185,129,0.15)]">
                    <CheckCircle2 size={24} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-h">Deploy Fixes</h4>
                    <p className="text-[10px] text-text-3 mt-0.5">Compliant XML export</p>
                  </div>
                </div>

              </div>
            </div>
          </div>

        </div>
      </section>

      {/* Product Comparison Section - Silicon Valley SaaS style */}
      <section id="comparison" className="max-w-7xl mx-auto px-6 md:px-8 py-16 relative z-10 border-t border-glass-border/30">
        <div className="text-center max-w-xl mx-auto mb-16 space-y-3">
          <span className="text-[10px] uppercase font-bold text-primary tracking-widest">Platform Comparison</span>
          <h2 className="text-3xl font-light text-text-h tracking-tight">
            How we compare to <span className="font-semibold text-text-h">manual peer reviews</span>
          </h2>
        </div>

        <div className="max-w-4xl mx-auto glass border border-glass-border rounded-3xl overflow-hidden shadow-xl bg-black/10">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-glass-border bg-black/20 text-text-3 uppercase tracking-wider font-bold">
                  <th className="p-4 md:p-5">Scan Capability</th>
                  <th className="p-4 md:p-5">Manual Peer Review</th>
                  <th className="p-4 md:p-5 text-primary">SNOW Diagnostics</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-glass-border/60 text-text-2 font-light">
                <tr>
                  <td className="p-4 md:p-5 font-medium text-text-h">Diagnostics Execution Speed</td>
                  <td className="p-4 md:p-5">2 to 4 hours per update set</td>
                  <td className="p-4 md:p-5 text-primary font-medium">Under 10 seconds</td>
                </tr>
                <tr>
                  <td className="p-4 md:p-5 font-medium text-text-h">N+1 loop database query scans</td>
                  <td className="p-4 md:p-5">Highly prone to omission</td>
                  <td className="p-4 md:p-5 text-primary font-medium">100% automated catch</td>
                </tr>
                <tr>
                  <td className="p-4 md:p-5 font-medium text-text-h">Workspace/Mobile DOM check</td>
                  <td className="p-4 md:p-5">Requires manual dev-tools checks</td>
                  <td className="p-4 md:p-5 text-primary font-medium">Instant DOM element check</td>
                </tr>
                <tr>
                  <td className="p-4 md:p-5 font-medium text-text-h">Same-Order logical overlaps</td>
                  <td className="p-4 md:p-5">Swallowed or missed</td>
                  <td className="p-4 md:p-5 text-primary font-medium">Gemini execution mapping</td>
                </tr>
                <tr>
                  <td className="p-4 md:p-5 font-medium text-text-h">1-Click XML code remediation</td>
                  <td className="p-4 md:p-5">Manual rewrite &amp; commit</td>
                  <td className="p-4 md:p-5 text-primary font-medium">Side-by-side XML patch download</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ROI Calculator Section */}
      <section className="max-w-4xl mx-auto px-6 md:px-8 py-20 relative z-10">
        <div className="glass border border-glass-border p-10 rounded-[32px] bg-black/20 shadow-xl overflow-hidden relative">
          <div className="absolute -top-40 -right-40 w-[500px] h-[500px] bg-success/10 rounded-full blur-[100px] pointer-events-none"></div>
          
          <div className="text-center mb-10 space-y-2 relative z-10">
            <span className="text-[10px] uppercase font-bold text-success tracking-widest">ROI Calculator</span>
            <h2 className="text-3xl font-light text-text-h tracking-tight">Calculate Your Savings</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 relative z-10">
            <div className="space-y-8">
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-text-2 font-medium">Team Size (Developers)</span>
                  <span className="text-text-h font-bold">{teamSize} Devs</span>
                </div>
                <input 
                  type="range" min="1" max="100" value={teamSize} onChange={(e) => setTeamSize(Number(e.target.value))}
                  className="w-full accent-success"
                />
              </div>
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-text-2 font-medium">Average Hourly Rate</span>
                  <span className="text-text-h font-bold">${hourlyRate}/hr</span>
                </div>
                <input 
                  type="range" min="20" max="250" step="5" value={hourlyRate} onChange={(e) => setHourlyRate(Number(e.target.value))}
                  className="w-full accent-success"
                />
              </div>
            </div>

            <div className="flex flex-col items-center justify-center bg-black/30 rounded-2xl border border-glass-border p-6 text-center shadow-[inset_0_0_20px_rgba(0,0,0,0.5)]">
              <span className="text-xs uppercase font-bold text-text-3 tracking-wider mb-2">Estimated Annual Savings</span>
              <div className="text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-success to-[#34d399] drop-shadow-sm">
                ${moneySavedPerYear.toLocaleString()}
              </div>
              <p className="text-xs text-text-2 mt-4 font-light">Based on recovering ~4 hours per week, per developer, on peer reviews and fixing subprod conflicts.</p>
            </div>
          </div>
        </div>
      </section>

      {/* SaaS Pricing Section */}
      <section id="pricing" className="max-w-7xl mx-auto px-6 md:px-8 py-24 relative z-10 border-t border-glass-border/30">
        <div className="text-center max-w-xl mx-auto mb-12 space-y-4">
          <span className="text-[10px] uppercase font-bold text-primary tracking-widest">SaaS Subscription Plans</span>
          <h2 className="text-3xl md:text-4xl font-light text-text-h tracking-tight">
            Flexible pricing built for <span className="font-semibold text-text-h">ServiceNow teams</span>
          </h2>
          <p className="text-xs text-text-2 font-light">
            Start scanning developer sandboxes for free. Upgrade as your release pipeline expands.
          </p>

          {/* Billing Switcher Toggle */}
          <div className="pt-4">
            <div className="pricing-toggle-container">
              <div
                className="pricing-toggle-slider"
                style={{
                  left: billingPeriod === 'monthly' ? '3px' : 'calc(50% + 3px)',
                  width: 'calc(50% - 6px)'
                }}
              />
              <button
                onClick={() => setBillingPeriod('monthly')}
                className={`relative z-10 px-4 py-2 text-[10px] uppercase font-bold rounded-lg transition-colors cursor-pointer ${billingPeriod === 'monthly' ? 'text-white' : 'text-text-3'}`}
              >
                Monthly
              </button>
              <button
                onClick={() => setBillingPeriod('annual')}
                className={`relative z-10 px-4 py-2 text-[10px] uppercase font-bold rounded-lg transition-colors cursor-pointer ${billingPeriod === 'annual' ? 'text-white' : 'text-text-3'}`}
              >
                Annual (20% Off)
              </button>
            </div>
          </div>
        </div>

        {/* Pricing Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">

          {/* Tier 1 */}
          <div className="glass border border-glass-border p-8 rounded-3xl bg-black/5 dark:bg-black/25 flex flex-col justify-between space-y-8">
            <div className="space-y-4">
              <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest block">Developer Plan</span>
              <div className="space-y-1">
                <span className="text-4xl font-semibold text-text-h">$0</span>
                <span className="text-text-3 text-xs">/ forever</span>
              </div>
              <p className="text-xs text-text-2 font-light leading-relaxed">
                Perfect for standalone developers auditing personal developer instances (PDIs) or single update sets.
              </p>
              <div className="h-px bg-glass-border/30 my-4"></div>
              <ul className="space-y-2.5 text-xs text-text-2 font-light">
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Offline XML file uploads</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Static analyzer scans</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> 1-Click Update Set Exports</li>
                <li className="flex items-center gap-2 text-text-3"><X size={12} className="text-text-3" /> Live instance credentials API</li>
              </ul>
            </div>
            <button onClick={handleLogin} className="w-full btn-secondary py-3 rounded-xl text-xs font-semibold uppercase tracking-wider cursor-pointer">
              Launch Free Console
            </button>
          </div>

          {/* Tier 2 - Recommended */}
          <div className="glass border-2 border-primary p-8 rounded-3xl bg-black/10 dark:bg-black/35 flex flex-col justify-between space-y-8 relative shadow-glow-primary">
            <span className="absolute top-0 right-8 -translate-y-1/2 bg-primary text-white border border-primary/20 text-[9px] uppercase font-bold tracking-widest px-3 py-1 rounded-full">
              Most Popular
            </span>
            <div className="space-y-4">
              <span className="text-[10px] uppercase font-bold text-primary tracking-widest block">Team Diagnostics</span>
              <div className="space-y-1">
                <span className="text-4xl font-semibold text-text-h">
                  {billingPeriod === 'monthly' ? '$79' : '$64'}
                </span>
                <span className="text-text-3 text-xs">/ user / mo</span>
              </div>
              <p className="text-xs text-text-2 font-light leading-relaxed">
                For active ServiceNow teams syncing metadata and running differential checks across subprod environments.
              </p>
              <div className="h-px bg-glass-border/30 my-4"></div>
              <ul className="space-y-2.5 text-xs text-text-2 font-light">
                <li className="flex items-center gap-2"><Check size={12} className="text-primary animate-pulse" /> Live Instance Credentials connection</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Gemini code remediation tools</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Delta scan caching</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Analytics trend dashboard</li>
              </ul>
            </div>
            <button onClick={handleLogin} className="w-full btn-primary py-3 rounded-xl text-xs font-semibold uppercase tracking-wider cursor-pointer shadow-glow-primary">
              Subscribe to Team Plan
            </button>
          </div>

          {/* Tier 3 */}
          <div className="glass border border-glass-border p-8 rounded-3xl bg-black/5 dark:bg-black/25 flex flex-col justify-between space-y-8">
            <div className="space-y-4">
              <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest block">Enterprise Scale</span>
              <div className="space-y-1">
                <span className="text-4xl font-semibold text-text-h">Custom</span>
                <span className="text-text-3 text-xs">/ contract pricing</span>
              </div>
              <p className="text-xs text-text-2 font-light leading-relaxed">
                Built for large ServiceNow centers of excellence demanding CI/CD CLI blocks, SSO auth, and dedicated models.
              </p>
              <div className="h-px bg-glass-border/30 my-4"></div>
              <ul className="space-y-2.5 text-xs text-text-2 font-light">
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Pipeline CI/CD command checks</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Dedicated client API endpoints</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> OKTA/SAML Single Sign-On</li>
                <li className="flex items-center gap-2"><Check size={12} className="text-primary" /> Custom SLA and support terms</li>
              </ul>
            </div>
            <button onClick={handleLogin} className="w-full btn-secondary py-3 rounded-xl text-xs font-semibold uppercase tracking-wider cursor-pointer">
              Contact Enterprise Sales
            </button>
          </div>

        </div>
      </section>

      {/* Customer Testimonials Section */}
      <section className="bg-black/15 border-y border-glass-border/40 py-20 backdrop-blur-sm relative z-10">
        <div className="max-w-7xl mx-auto px-6 md:px-8">
          <div className="text-center max-w-xl mx-auto mb-16 space-y-3">
            <span className="text-[10px] uppercase font-bold text-primary tracking-widest">Developer Endorsements</span>
            <h2 className="text-3xl font-light text-text-h tracking-tight">
              Praise from the <span className="font-semibold text-text-h">ServiceNow Community</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">

            {/* Testimonial 1 */}
            <div className="glass p-8 rounded-3xl border border-glass-border bg-black/5 dark:bg-black/25 flex flex-col justify-between space-y-6">
              <p className="text-xs text-text-2 leading-relaxed font-light italic">
                "We had a recurring issue with synchronous GlideRecords slowing down our main form loads. Run-diagnostics caught 12 instances within our update set in under 5 seconds. Game changer."
              </p>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary text-xs font-bold font-mono">MS</div>
                <div>
                  <h4 className="text-xs font-semibold text-text-h">Marcus Vance</h4>
                  <p className="text-[9px] text-text-3">Lead ServiceNow Architect, Globex Inc</p>
                </div>
              </div>
            </div>

            {/* Testimonial 2 */}
            <div className="glass p-8 rounded-3xl border border-glass-border bg-black/5 dark:bg-black/25 flex flex-col justify-between space-y-6">
              <p className="text-xs text-text-2 leading-relaxed font-light italic">
                "The local XML parsing allows us to review code safely without breaching our client data policies. Our developers get automated feedback before their peer-review sessions."
              </p>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#ec4899]/10 border border-[#ec4899]/20 flex items-center justify-center text-[#ec4899] text-xs font-bold font-mono">SL</div>
                <div>
                  <h4 className="text-xs font-semibold text-text-h">Sarah L'Orange</h4>
                  <p className="text-[9px] text-text-3">ServiceNow Delivery Director, Acme Corp</p>
                </div>
              </div>
            </div>

            {/* Testimonial 3 */}
            <div className="glass p-8 rounded-3xl border border-glass-border bg-black/5 dark:bg-black/25 flex flex-col justify-between space-y-6">
              <p className="text-xs text-text-2 leading-relaxed font-light italic">
                "Same-order business rules conflicts were the bane of my existence. The logic mapping maps triggers intelligently, blocking recursive loops before they make it to subprod."
              </p>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#f59e0b]/10 border border-[#f59e0b]/20 flex items-center justify-center text-[#f59e0b] text-xs font-bold font-mono">DK</div>
                <div>
                  <h4 className="text-xs font-semibold text-text-h">David Kael</h4>
                  <p className="text-[9px] text-text-3">ServiceNow Lead, Umbrella Corp</p>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* Collapsible FAQ Section */}
      <section id="faq" className="max-w-4xl mx-auto px-6 md:px-8 py-24 relative z-10">
        <div className="text-center mb-16 space-y-3">
          <span className="text-[10px] uppercase font-bold text-primary tracking-widest">Platform FAQ</span>
          <h2 className="text-3xl font-light text-text-h tracking-tight">
            Frequently Asked <span className="font-semibold text-text-h">Questions</span>
          </h2>
        </div>

        <div className="space-y-4">
          {faqs.map((faq, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={idx}
                className="glass border border-glass-border rounded-2xl overflow-hidden transition-all duration-300 bg-black/5 dark:bg-black/25"
              >
                <button
                  onClick={() => setOpenFaqIndex(isOpen ? -1 : idx)}
                  className="w-full px-6 py-4.5 text-left flex items-center justify-between text-text-h hover:text-white transition-colors cursor-pointer"
                >
                  <span className="text-xs md:text-sm font-semibold flex items-center gap-2">
                    <HelpCircle size={14} className="text-primary" /> {faq.q}
                  </span>
                  {isOpen ? <ChevronUp size={14} className="text-text-3" /> : <ChevronDown size={14} className="text-text-3" />}
                </button>

                <div className={`faq-accordion-content ${isOpen ? 'faq-accordion-open' : ''}`}>
                  <div className="px-6 pb-6 pt-1 text-xs text-text-2 leading-relaxed font-light border-t border-glass-border/30">
                    {faq.a}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Final Call to Action */}
      <section className="max-w-5xl mx-auto px-6 md:px-8 pb-20 relative z-10 text-center animate-fade-in-up">
        <div className="glass border border-glass-border p-12 rounded-[32px] space-y-6 relative overflow-hidden bg-black/35 shadow-[0_15px_40px_rgba(0,0,0,0.5)]">
          <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-primary/10 rounded-full blur-[100px] pointer-events-none translate-x-1/3 -translate-y-1/3"></div>

          <h2 className="text-3xl md:text-4xl font-light text-text-h tracking-tight">
            Stop Peer Reviewing. <span className="font-semibold text-primary">Start Automating.</span>
          </h2>
          <p className="text-xs sm:text-sm text-text-2 font-light max-w-lg mx-auto">
            Try our offline code analyzer tool. Generate clean code diff suggestions and export valid update sets to test environments.
          </p>
          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={handleLogin}
              className="btn-primary px-8 py-3.5 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-glow-primary"
            >
              Open Console Free <ArrowRight size={13} />
            </button>
            <button
              onClick={handleConnectClick}
              className="btn-secondary px-8 py-3.5 rounded-xl text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              Connect Sandbox PDI
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-6 md:px-8 py-12 relative z-10 border-t border-glass-border/30 mt-12 flex flex-col items-center gap-6 text-center md:flex-row md:justify-between md:text-left">
        <div className="flex flex-col gap-2">
          <span className="text-xs text-text-3 font-light">
            &copy; {new Date().getFullYear()} <a href="https://gocynosure.com" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline hover:text-[#ec4899] transition-colors">Cynosure IT Innovations</a>. All rights reserved. Locally secured for ServiceNow PDIs.
          </span>
          <div className="flex justify-center md:justify-start gap-4 text-[10px] text-text-3 font-medium">
            <button onClick={() => navigate('/terms')} className="hover:text-text-1 cursor-pointer transition-colors">Terms of Service</button>
            <button onClick={() => navigate('/privacy')} className="hover:text-text-1 cursor-pointer transition-colors">Privacy Policy</button>
            <button onClick={() => navigate('/refund')} className="hover:text-text-1 cursor-pointer transition-colors">Refund Policy</button>
          </div>
        </div>
        <div className="flex gap-6 text-xs text-text-3 font-medium">
          <button onClick={handleLogin} className="hover:text-text-1 cursor-pointer transition-colors">Diagnostics Console</button>
          <a href="#how-it-works" className="hover:text-text-1 transition-colors">Platform Workflow</a>
        </div>
      </footer>
    </div>
  );
}
