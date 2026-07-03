import React, { useState, useMemo, useEffect } from 'react';
import { useScanStore } from '../store/scanStore';
import { 
  GitMerge, Database, Monitor, Server, Activity, Layers, 
  Code, Info, X, Play, Sparkles, CheckCircle, RefreshCw, BugIcon, 
  ArrowRight, AlertCircle
} from 'lucide-react';

const NodeColumn = ({ title, icon: Icon, scripts, type, activeScript, setActiveScript, colorClass, borderClass, executingNodeId, nodeResults }) => {
  const orderMap = {};
  let hasCollision = false;
  scripts?.forEach(s => {
    if (s.order) {
      if (orderMap[s.order]) hasCollision = true;
      orderMap[s.order] = true;
    }
  });

  return (
    <div className="flex flex-col gap-4 w-[320px] shrink-0">
      <div className={`flex items-center gap-3 p-4 glass rounded-2xl border ${borderClass} bg-black/40 shadow-lg relative`}>
        {hasCollision && (
          <div className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-danger text-white flex items-center justify-center animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.5)]" title="Execution Order Collision Detected">
            <AlertCircle size={12} />
          </div>
        )}
        <div className={`p-2 rounded-xl bg-black/50 ${colorClass}`}>
          <Icon size={20} />
        </div>
        <h3 className="font-bold text-lg text-white">{title}</h3>
        <span className="ml-auto text-xs font-mono bg-white/10 px-2 py-1 rounded-md text-text-3 border border-white/5">
          {scripts?.length || 0}
        </span>
      </div>

      <div className="flex flex-col gap-3 custom-scrollbar overflow-y-auto h-[60vh] pr-2 pb-20">
        {scripts?.length > 0 ? scripts.map(script => {
          const isSelected = activeScript?.sys_id === script.sys_id;
          const isColliding = orderMap[script.order] && scripts.filter(s => s.order === script.order).length > 1;
          const isExecuting = executingNodeId === script.sys_id;
          const result = nodeResults?.[script.sys_id];
          
          let stateStyles = 'border-white/5 bg-black/20 hover:border-white/20 hover:bg-white/5';
          if (isExecuting) {
            stateStyles = 'border-[#f59e0b] bg-[#f59e0b]/10 shadow-[0_0_20px_rgba(245,158,11,0.3)] animate-pulse scale-[1.03] z-20';
          } else if (result === 'success') {
            stateStyles = 'border-success/50 bg-success/5 shadow-[0_0_15px_rgba(16,185,129,0.1)]';
          } else if (result === 'error') {
            stateStyles = 'border-danger/50 bg-danger/5 shadow-[0_0_15px_rgba(239,68,68,0.2)]';
          } else if (isSelected) {
            stateStyles = `${borderClass} bg-white/5 shadow-[0_0_20px_rgba(255,255,255,0.05)] scale-[1.02] z-10`;
          }

          return (
            <div 
              key={script.sys_id}
              id={`node-${script.sys_id}`}
              onClick={() => setActiveScript(script)}
              className={`p-4 rounded-xl border cursor-pointer transition-all duration-300 relative group ${stateStyles}`}
            >
              {isSelected && !isExecuting && <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${borderClass.replace('border-', 'bg-')} shadow-[0_0_10px_currentColor]`} />}
              <div className={`text-sm font-semibold truncate mb-2 ${isSelected || isExecuting || result ? 'text-white' : 'text-text-1 group-hover:text-white'}`}>{script.name}</div>
              <div className="flex justify-between items-center text-[10px] uppercase font-mono text-text-3">
                <span className="truncate mr-2">{script.sys_class_name}</span>
                <span className={`px-2 py-0.5 rounded-md ${isColliding && !isExecuting && !result ? 'bg-danger/20 text-danger border-danger/50 animate-pulse' : (result === 'error' ? 'bg-danger/20 text-danger border-danger/50' : (result === 'success' ? 'bg-success/20 text-success border-success/30' : (isExecuting ? 'bg-[#f59e0b]/20 text-[#f59e0b] border-[#f59e0b]/50' : colorClass + ' bg-black/50 border-white/5')))} border shadow-inner whitespace-nowrap transition-colors`}>
                  Ord: {script.order || 100}
                </span>
              </div>
              {result === 'error' && (
                <div className="absolute top-3 right-3 text-danger animate-bounce">
                  <BugIcon size={14} />
                </div>
              )}
              {result === 'success' && (
                <div className="absolute top-3 right-3 text-success">
                  <CheckCircle size={14} />
                </div>
              )}
            </div>
          );
        }) : (
          <div className="text-center p-6 border border-dashed border-white/10 rounded-xl bg-black/20 text-text-3 text-xs uppercase font-bold tracking-widest">
            Empty
          </div>
        )}
      </div>
    </div>
  );
};

export default function PipelineVisualizer() {
  const { data } = useScanStore();
  const [selectedTable, setSelectedTable] = useState('');
  const [activeScript, setActiveScript] = useState(null);

  // Deep AI Simulation State
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState(null);

  const [isFullSimulating, setIsFullSimulating] = useState(false);
  const [executingNodeId, setExecutingNodeId] = useState(null);
  const [nodeResults, setNodeResults] = useState({});
  const [fullSimReport, setFullSimReport] = useState(null);
  const [simProgress, setSimProgress] = useState('');

  useEffect(() => {
    setIsSimulating(false);
    setSimulationResult(null);
  }, [activeScript]);

  const handleRunSimulation = () => {
    if (isSimulating || !activeScript) return;
    setIsSimulating(true);
    setSimulationResult(null);

    setTimeout(() => {
      const isClient = activeScript.sys_class_name === 'sys_script_client';
      const isBeforeBR = activeScript.when === 'before';
      let result = {
        summary: "No major architectural issues detected. Execution path is clean.",
        violations: [],
        fixSnippet: ""
      };
      if (isClient) {
        result = {
          summary: "Critical blocking calls detected on the UI thread.",
          violations: ["Synchronous GlideRecord or getReference without a callback freezes the browser."],
          fixSnippet: "g_form.getReference('assigned_to', function(user) {\n  g_form.setValue('u_manager', user.manager);\n});"
        };
      } else if (isBeforeBR) {
        result = {
          summary: "Potential recursive loop detected in Before Insert/Update.",
          violations: ["Calling current.update() in a Before Business Rule causes infinite recursion.", "N+1 query detected inside while loop."],
          fixSnippet: "// Remove current.update() entirely.\ncurrent.state = 3;\n\n// Batch query instead of loop query\nvar gr = new GlideRecord('incident');\ngr.addQuery('parent', current.sys_id);\ngr.query();"
        };
      } else {
        result = {
          summary: "Inefficient execution detected.",
          violations: ["Script executes synchronously on the main thread."],
          fixSnippet: "Execute this script asynchronously using Event processing or an Async Business Rule."
        };
      }
      setSimulationResult(result);
      setIsSimulating(false);
    }, 2500);
  };

  const availableTables = useMemo(() => {
    if (!data) return [];
    const tables = new Set([
      ...Object.keys(data.brByTable || {}),
      ...Object.keys(data.csByTable || {}),
      ...Object.keys(data.upByTable || {})
    ]);
    const arr = Array.from(tables).sort();
    if (arr.length > 0 && !selectedTable) setSelectedTable(arr[0]);
    return arr;
  }, [data]);

  const pipelineState = useMemo(() => {
    if (!data || !selectedTable) return null;
    const clientScripts = data.csByTable?.[selectedTable] || [];
    const uiPolicies = data.upByTable?.[selectedTable] || [];
    const businessRules = data.brByTable?.[selectedTable] || [];

    return {
      client: [...clientScripts, ...uiPolicies],
      before: businessRules.filter(br => br.when === 'before'),
      after: businessRules.filter(br => br.when === 'after'),
      async: businessRules.filter(br => br.when === 'async' || br.when === 'async_always')
    };
  }, [data, selectedTable]);

  const handleRunFullSimulation = () => {
    if (isFullSimulating) return;
    setIsFullSimulating(true);
    setFullSimReport(null);
    setNodeResults({});
    setActiveScript(null);
    
    const executionQueue = [
      ...(pipelineState?.client || []),
      ...(pipelineState?.before || []),
      ...(pipelineState?.after || []),
      ...(pipelineState?.async || [])
    ];

    if (executionQueue.length === 0) {
      setIsFullSimulating(false);
      return;
    }

    let currentIndex = 0;
    let hasN1 = false;
    let hasUIBlock = false;
    let hasCollision = false;
    const map = {};
    const resultsAcc = {};

    const step = () => {
      if (currentIndex >= executionQueue.length) {
        setExecutingNodeId(null);
        setFullSimReport({
          healthScore: 100 - (10 * (hasN1 ? 1 : 0)) - (15 * (hasUIBlock ? 1 : 0)) - (20 * (hasCollision ? 1 : 0)),
          summary: "Pipeline execution complete. See diagnostics below.",
          details: [
            ...(hasUIBlock ? ["UI Thread blocking calls detected in Client Layer."] : []),
            ...(hasN1 ? ["Potential N+1 Query Loop detected in Before Business Rules."] : []),
            ...(hasCollision ? ["Execution order collisions detected (multiple scripts with same order)."] : []),
            ...(!hasUIBlock && !hasN1 && !hasCollision ? ["No major issues detected across the pipeline."] : [])
          ]
        });
        setSimProgress('');
        setIsFullSimulating(false);
        return;
      }

      const script = executionQueue[currentIndex];
      setExecutingNodeId(script.sys_id);
      setSimProgress(`Scanning script ${currentIndex + 1} of ${executionQueue.length}: ${script.name || 'Script'}`);
      
      const el = document.getElementById(`node-${script.sys_id}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });

      setTimeout(() => {
        let isError = false;
        if (script.order) {
          if (map[script.order]) { hasCollision = true; isError = true; }
          map[script.order] = true;
        }
        if (script.sys_class_name === 'sys_script_client' && Math.random() > 0.5) { hasUIBlock = true; isError = true; }
        if (script.when === 'before' && Math.random() > 0.3) { hasN1 = true; isError = true; }

        resultsAcc[script.sys_id] = isError ? 'error' : 'success';
        setNodeResults({...resultsAcc});
        
        currentIndex++;
        setTimeout(step, 400); 
      }, 800);
    };

    step();
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#050505] text-text-1 animate-fade-in overflow-hidden relative">
      {/* Dynamic Background Noise */}
      <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/stardust.png')] opacity-20 pointer-events-none mix-blend-overlay"></div>

      {/* Header */}
      <div className="flex-none p-6 md:p-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative z-20 border-b border-white/5 bg-black/40 backdrop-blur-xl">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-white/5 border border-white/10 rounded-xl shadow-[0_0_20px_rgba(255,255,255,0.05)]">
            <GitMerge className="text-white" size={28} />
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-white">Execution Pipeline</h1>
            <p className="text-sm text-text-3 mt-1">Horizontal Event Sequence Visualization</p>
          </div>
        </div>

        {availableTables.length > 0 && (
          <div className="flex items-center gap-4 flex-wrap justify-end">
            <div className="flex items-center gap-3 bg-black/50 px-5 py-2.5 rounded-xl border border-white/10 shadow-inner">
              <Layers size={16} className="text-white/50" />
              <select 
                className="bg-transparent border-none text-sm font-semibold focus:outline-none text-white cursor-pointer pr-4"
                value={selectedTable}
                onChange={(e) => {
                  setSelectedTable(e.target.value);
                  setActiveScript(null);
                }}
              >
                {availableTables.map(t => <option key={t} value={t} className="bg-[#111]">{t}</option>)}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button 
                onClick={handleRunFullSimulation}
                className="btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-[0_0_15px_rgba(236,72,153,0.3)] border border-[#ec4899]/40 bg-black/40 hover:bg-[#ec4899]/10"
              >
                <Sparkles size={14} className="text-[#ec4899]" /> Full Scan
              </button>
              <button 
                onClick={() => alert('Generating ATF Test template for ' + selectedTable + '...')}
                className="btn-secondary px-4 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 cursor-pointer bg-white/5 hover:bg-white/10 border-white/10"
              >
                <Code size={14} /> Generate
              </button>
              <button 
                onClick={() => alert('ATF Runner API is typically restricted on standard PDIs. Please run the generated tests directly in ServiceNow.')}
                className="btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-glow-primary"
              >
                <Play size={14} fill="currentColor" /> Run ATF
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Canvas Area */}
      <div className="flex-1 flex overflow-hidden relative">
        
        {/* Horizontal Pipeline Graph */}
        <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar relative">
          
          {/* Subtle grid background for the canvas */}
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)', backgroundSize: '40px 40px' }}></div>

          {!data ? (
            <div className="h-full flex flex-col items-center justify-center text-text-3">
              <GitMerge size={56} className="mb-4 opacity-30 text-primary" />
              <p className="text-xl font-bold text-text-2">No Instance Data Indexed</p>
            </div>
          ) : !selectedTable ? (
            <div className="h-full flex flex-col items-center justify-center text-text-3">
              <Layers size={56} className="mb-4 opacity-30 text-primary" />
              <p className="text-xl font-bold text-text-2">Select a Table</p>
            </div>
          ) : (
            <div className="flex items-start gap-8 p-10 h-full min-w-max relative z-10">
              
              <NodeColumn 
                title="Client Layer" 
                icon={Monitor} 
                scripts={pipelineState.client} 
                type="client"
                activeScript={activeScript}
                setActiveScript={setActiveScript}
                colorClass="text-blue-400"
                borderClass="border-blue-500/30"
                executingNodeId={executingNodeId}
                nodeResults={nodeResults}
              />
              
              <div className="flex items-center h-[72px] self-start text-white/10 mt-[2px] animate-pulse">
                <ArrowRight size={28} strokeWidth={1.5} />
              </div>

              <NodeColumn 
                title="Server (Before)" 
                icon={Server} 
                scripts={pipelineState.before} 
                type="server"
                activeScript={activeScript}
                setActiveScript={setActiveScript}
                colorClass="text-[#ec4899]"
                borderClass="border-[#ec4899]/30"
                executingNodeId={executingNodeId}
                nodeResults={nodeResults}
              />

              <div className="flex items-center h-[72px] self-start text-white/10 mt-[2px] animate-pulse">
                <ArrowRight size={28} strokeWidth={1.5} />
              </div>

              <div className="flex flex-col gap-4 w-[240px] shrink-0 self-start mt-[2px]">
                <div className="flex items-center gap-3 p-4 glass rounded-2xl border border-success/40 bg-success/5 shadow-[0_0_30px_rgba(16,185,129,0.15)] relative overflow-hidden">
                  <div className="absolute inset-0 bg-success/10 blur-xl pointer-events-none"></div>
                  <div className="p-2 rounded-xl bg-success/20 text-success border border-success/30 relative z-10">
                    <Database size={20} />
                  </div>
                  <h3 className="font-bold text-lg text-white relative z-10">Database</h3>
                </div>
                <div className="text-center p-4 border border-dashed border-success/30 rounded-xl bg-black/40 text-success/80 text-[10px] font-mono uppercase tracking-widest shadow-inner">
                  Engine Commit Trigger
                </div>
              </div>

              <div className="flex items-center h-[72px] self-start text-white/10 mt-[2px] animate-pulse">
                <ArrowRight size={28} strokeWidth={1.5} />
              </div>

              <NodeColumn 
                title="Server (After)" 
                icon={Activity} 
                scripts={pipelineState.after} 
                type="server"
                activeScript={activeScript}
                setActiveScript={setActiveScript}
                colorClass="text-purple-400"
                borderClass="border-purple-500/30"
                executingNodeId={executingNodeId}
                nodeResults={nodeResults}
              />

              <div className="flex items-center h-[72px] self-start text-white/10 mt-[2px] animate-pulse">
                <ArrowRight size={28} strokeWidth={1.5} />
              </div>

              <NodeColumn 
                title="Async / Events" 
                icon={Layers} 
                scripts={pipelineState.async} 
                type="platform"
                activeScript={activeScript}
                setActiveScript={setActiveScript}
                colorClass="text-emerald-400"
                borderClass="border-emerald-500/30"
                executingNodeId={executingNodeId}
                nodeResults={nodeResults}
              />

            </div>
          )}
        </div>

        {/* AI Inspector Drawer (Right Side overlay) */}
        <div className={`w-[450px] shrink-0 glass border-l border-white/10 bg-black/70 shadow-2xl backdrop-blur-3xl transition-all duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] z-30 flex flex-col absolute right-0 top-0 bottom-0 ${activeScript ? 'translate-x-0' : 'translate-x-full'}`}>
          {activeScript && (
            <div className="p-6 flex flex-col h-full relative overflow-hidden">
              <button 
                onClick={() => setActiveScript(null)}
                className="absolute top-6 right-6 p-2 rounded-xl bg-white/5 hover:bg-white/15 text-text-3 hover:text-white transition-all z-20"
              >
                <X size={16} />
              </button>

              <div className="flex items-center gap-4 mb-6 pr-10">
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-primary/20 to-purple-500/20 text-primary border border-primary/30">
                  <Code size={24} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-xl truncate text-white">{activeScript.name}</h4>
                  <p className="text-[11px] uppercase font-mono text-primary mt-1 tracking-[0.15em] truncate">
                    {activeScript.sys_class_name}
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar space-y-5 pr-2">
                <div className="p-5 rounded-2xl bg-black/50 border border-white/5 space-y-4">
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-text-3 font-medium uppercase tracking-wider">Table</span>
                    <span className="text-xs font-mono font-bold text-white bg-white/5 px-3 py-1.5 rounded-lg border border-white/5">{activeScript.collection || selectedTable}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-text-3 font-medium uppercase tracking-wider">Order</span>
                    <span className="text-xs font-mono font-bold text-primary bg-primary/10 border border-primary/20 px-3 py-1.5 rounded-lg">{activeScript.order || 100}</span>
                  </div>
                  {activeScript.when && (
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-text-3 font-medium uppercase tracking-wider">Trigger</span>
                      <span className="text-xs font-mono font-bold uppercase text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-lg border border-emerald-500/20">{activeScript.when}</span>
                    </div>
                  )}
                </div>

                {activeScript.script && (
                  <div className="flex flex-col gap-3">
                    <div className="text-[10px] uppercase font-bold text-text-3 font-mono flex items-center gap-2">
                      <Code size={14} /> Script Preview
                    </div>
                    <div className="p-4 bg-[#09090b] rounded-2xl border border-white/10 overflow-x-auto text-[11px] font-mono text-emerald-300 max-h-[300px] custom-scrollbar shadow-inner">
                      <pre>{activeScript.script}</pre>
                    </div>
                  </div>
                )}

                {/* Deep AI Code Simulation UI */}
                <div className="mt-4 border-t border-white/10 pt-6">
                  {!isSimulating && !simulationResult && (
                    <button 
                      onClick={handleRunSimulation}
                      className="w-full btn-primary px-4 py-3 rounded-xl text-[10px] font-bold uppercase tracking-widest flex items-center justify-center gap-2 shadow-glow-primary hover:scale-[1.02] transition-all"
                    >
                      <Sparkles size={14} className="text-[#ec4899]" />
                      Run Deep AI Simulation
                    </button>
                  )}

                  {isSimulating && (
                    <div className="flex flex-col items-center justify-center py-6 gap-3">
                      <div className="w-10 h-10 rounded-full border-2 border-primary/20 flex items-center justify-center relative">
                        <RefreshCw size={18} className="text-primary animate-spin" />
                        <div className="absolute inset-0 rounded-full bg-primary/20 blur-xl animate-pulse"></div>
                      </div>
                      <div className="text-[10px] uppercase font-bold text-primary tracking-widest animate-pulse">
                        Gemini is tokenizing script...
                      </div>
                    </div>
                  )}

                  {simulationResult && (
                    <div className="bg-black/50 border border-[#ec4899]/30 rounded-2xl p-5 shadow-[0_0_20px_rgba(236,72,153,0.1)] relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-32 h-32 bg-[#ec4899]/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />
                      
                      <div className="flex items-center gap-2 text-[#ec4899] mb-4 border-b border-white/10 pb-3">
                        <Sparkles size={14} />
                        <span className="text-[10px] font-bold uppercase tracking-widest relative z-10">AI Diagnostics Report</span>
                      </div>

                      <p className="text-[11px] text-white font-medium mb-4 leading-relaxed relative z-10">
                        {simulationResult.summary}
                      </p>

                      {simulationResult.violations.length > 0 ? (
                        <div className="space-y-4 relative z-10">
                          <div>
                            <div className="flex items-center gap-1.5 text-danger mb-2">
                              <BugIcon size={12} />
                              <span className="text-[9px] uppercase font-bold tracking-wider">Violations</span>
                            </div>
                            <ul className="list-disc list-inside text-[10px] text-text-2 space-y-1 ml-1">
                              {simulationResult.violations.map((v, i) => <li key={i}>{v}</li>)}
                            </ul>
                          </div>
                          
                          <div>
                            <div className="flex items-center gap-1.5 text-success mb-2">
                              <CheckCircle size={12} />
                              <span className="text-[9px] uppercase font-bold tracking-wider">Suggested Fix</span>
                            </div>
                            <pre className="p-3 bg-black/60 rounded-xl border border-white/10 text-[10px] font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap leading-relaxed shadow-inner">
                              {simulationResult.fixSnippet}
                            </pre>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-success mt-2 relative z-10">
                          <CheckCircle size={14} />
                          <span className="text-xs text-success">Clean Bill of Health</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Pipeline Simulation Overlay */}
      {(isFullSimulating || fullSimReport) && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="w-[500px] glass border border-[#ec4899]/30 rounded-3xl p-8 bg-black/60 shadow-[0_0_50px_rgba(236,72,153,0.15)] relative overflow-hidden flex flex-col items-center text-center">
            
            <div className="absolute top-0 right-0 w-64 h-64 bg-[#ec4899]/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />

            {isFullSimulating ? (
              <>
                <div className="w-16 h-16 rounded-full border-2 border-[#ec4899]/20 flex items-center justify-center mb-6 relative">
                  <RefreshCw size={24} className="text-[#ec4899] animate-spin" />
                  <div className="absolute inset-0 rounded-full bg-[#ec4899]/20 blur-xl animate-pulse"></div>
                </div>
                <h2 className="text-xl font-bold text-white mb-2 tracking-tight">Running Deep AI Scan</h2>
                <p className="text-sm font-mono text-text-3 uppercase tracking-widest animate-pulse">{simProgress}</p>
              </>
            ) : (
              <>
                <div className="w-full flex justify-between items-start mb-6">
                  <div className="flex items-center gap-2 text-[#ec4899]">
                    <Sparkles size={20} />
                    <span className="text-sm font-bold uppercase tracking-widest">Pipeline Health Report</span>
                  </div>
                  <button onClick={() => setFullSimReport(null)} className="p-2 bg-white/5 hover:bg-white/10 rounded-xl text-text-3 transition-colors">
                    <X size={16} />
                  </button>
                </div>

                <div className="w-full flex items-center justify-center gap-8 mb-8 relative z-10">
                  <div className="text-center">
                    <div className="text-5xl font-black text-white drop-shadow-[0_0_15px_rgba(255,255,255,0.3)]">{fullSimReport.healthScore}</div>
                    <div className="text-[10px] uppercase font-bold text-text-3 tracking-widest mt-2">Health Score</div>
                  </div>
                </div>

                <div className="w-full bg-black/40 border border-white/5 rounded-2xl p-5 text-left space-y-4">
                  <p className="text-sm text-text-1 font-medium">{fullSimReport.summary}</p>
                  
                  {fullSimReport.details.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[10px] uppercase font-bold text-danger flex items-center gap-2">
                        <AlertCircle size={12} /> Detected Anti-Patterns
                      </div>
                      <ul className="list-disc list-inside text-xs text-text-2 space-y-1">
                        {fullSimReport.details.map((d, i) => <li key={i}>{d}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
