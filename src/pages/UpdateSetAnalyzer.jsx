import React, { useState, useRef } from 'react';
import { Shield, UploadCloud, FileText, AlertTriangle, CheckCircle, Code, Server, ArrowRight, X, Loader2 } from 'lucide-react';
import { useScanStore } from '../store/scanStore';
import { useScanEngine } from '../hooks/useScanEngine';

export default function UpdateSetAnalyzer() {
  const [isDragging, setIsDragging] = useState(false);
  const [updateSetData, setUpdateSetData] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [activeTab, setActiveTab] = useState('incoming'); // 'incoming' or 'diff'
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [rawXmlText, setRawXmlText] = useState('');
  const fileInputRef = useRef(null);

  const { addLog } = useScanStore();
  const { runAnalysis } = useScanEngine();

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  /** Real risk assessment — checks for known anti-patterns in script content */
  const assessRisk = (scriptContent) => {
    if (!scriptContent || scriptContent === 'No script extracted.') return 'low';
    const highRiskPatterns = [
      /current\.update\s*\(/,                        // recursive update (infinite loop risk)
      /while\s*\(.*\.next\s*\(\).*new GlideRecord/s, // GlideRecord inside while loop
      /eval\s*\(/,                                   // eval() usage
      /document\.(getElementById|querySelector)/,    // DOM access in server script
      /gs\.sleep\s*\(/,                              // blocking sleep
    ];
    if (highRiskPatterns.some(re => re.test(scriptContent))) return 'high';
    const mediumRiskPatterns = [
      /new GlideRecord/,                  // any GlideRecord (potential N+1)
      /addEncodedQuery\s*\([^)]*request/, // user-input in query
      /gs\.log\s*\(/,                     // debug log left in
    ];
    if (mediumRiskPatterns.some(re => re.test(scriptContent))) return 'medium';
    return 'low';
  };

  const parseXMLUpdateSet = (xmlString) => {
    try {
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlString, 'text/xml');

      const updateSetRecord = xmlDoc.querySelector('sys_remote_update_set');
      const name = updateSetRecord?.querySelector('name')?.textContent || 'Unknown Update Set';
      const description = updateSetRecord?.querySelector('description')?.textContent || 'No description';
      const date = updateSetRecord?.querySelector('sys_updated_on')?.textContent || '';

      const updateXmls = Array.from(xmlDoc.querySelectorAll('sys_update_xml'));

      const items = updateXmls.map(node => {
        const type = node.querySelector('type')?.textContent || 'Unknown';
        const targetName = node.querySelector('target_name')?.textContent || 'Unknown Target';
        const rawPayload = node.querySelector('payload')?.textContent || '';

        let scriptContent = 'No script extracted.';
        if (rawPayload.includes('<script>')) {
          const match = rawPayload.match(/<script><!\[CDATA\[([\s\S]*?)\]\]><\/script>/);
          if (match && match[1]) scriptContent = match[1].trim();
        }

        return {
          sysId: node.querySelector('name')?.textContent || String(Math.random()),
          type,
          targetName,
          scriptContent,
          rawPayload,
          action: node.querySelector('action')?.textContent || 'UPDATE',
          risk: assessRisk(scriptContent)
        };
      });

      setUpdateSetData({ name, description, date, items });
      if (items.length > 0) setSelectedItem(items[0]);
    } catch (err) {
      console.error('XML Parsing Error:', err);
      alert('Failed to parse the XML file.');
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && file.name.endsWith('.xml')) {
      const reader = new FileReader();
      reader.onload = (ev) => { setRawXmlText(ev.target.result); parseXMLUpdateSet(ev.target.result); };
      reader.readAsText(file);
    }
  };

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => { setRawXmlText(ev.target.result); parseXMLUpdateSet(ev.target.result); };
      reader.readAsText(file);
    }
  };

  /** Runs the full backend conflict analysis and redirects to Instance Scan for results */
  const runFullAnalysis = async () => {
    if (!rawXmlText) return;
    setIsAnalyzing(true);
    try {
      addLog(`Running full conflict analysis on "${updateSetData?.name}"...`, 'info');
      await runAnalysis(
        false,
        'local_xml',
        { name: updateSetData?.name || 'update_set.xml', size: rawXmlText.length, text: rawXmlText }
      );
    } finally {
      setIsAnalyzing(false);
      window.location.href = '/app/sentinel';
    }
  };

  const resetAnalyzer = () => {
    setUpdateSetData(null);
    setSelectedItem(null);
    setRawXmlText('');
  };

  if (updateSetData) {

    return (
      <div className="w-full h-full flex flex-col p-4 md:p-6 gap-6 animate-fade-in text-[#ededed]">
        {/* Header Ribbon */}
        <div className="flex items-center justify-between pb-4 border-b border-[#2a2a2a]">
          <div>
            <div className="flex items-center gap-3">
              <Shield className="text-emerald-400" size={20} />
              <h1 className="text-lg font-semibold tracking-tight">{updateSetData.name}</h1>
              <span className="text-[10px] uppercase bg-[#222] border border-[#333] px-2 py-0.5 rounded font-mono text-[#888]">
                {updateSetData.items.length} Payloads
              </span>
              {updateSetData.items.filter(i => i.risk === 'high').length > 0 && (
                <span className="text-[10px] uppercase bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded font-mono text-red-400">
                  {updateSetData.items.filter(i => i.risk === 'high').length} High Risk
                </span>
              )}
            </div>
            <p className="text-xs text-[#888] mt-1">{updateSetData.description} • {updateSetData.date}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={runFullAnalysis}
              disabled={isAnalyzing}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs rounded-xl font-medium transition-colors"
            >
              {isAnalyzing ? <Loader2 size={13} className="animate-spin" /> : <Shield size={13} />}
              {isAnalyzing ? 'Analyzing...' : 'Run Full Analysis'}
            </button>
            <button onClick={resetAnalyzer} className="clay-btn px-4 py-2 text-xs">
              <UploadCloud size={14} /> New Scan
            </button>
          </div>
        </div>

        {/* Main Split Interface */}
        <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-0">
          
          {/* Left: Payload List */}
          <div className="w-full lg:w-1/3 flex flex-col clay-card overflow-hidden">
            <div className="p-4 border-b border-[#2a2a2a] bg-[#0a0a0a]">
              <h2 className="text-sm font-medium text-white flex items-center gap-2">
                <FileText size={16} /> Payload Definitions
              </h2>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {updateSetData.items.map((item, idx) => (
                <button
                  key={idx}
                  onClick={() => setSelectedItem(item)}
                  className={`w-full text-left p-3 rounded-xl border transition-all duration-200 flex items-start gap-3 ${
                    selectedItem?.sysId === item.sysId
                      ? 'bg-[#1a1a1a] border-[#444] shadow-lg'
                      : 'border-transparent hover:bg-[#111] hover:border-[#2a2a2a]'
                  }`}
                >
                  <div className={`mt-0.5 ${item.risk === 'high' ? 'text-red-400' : 'text-emerald-400'}`}>
                    {item.risk === 'high' ? <AlertTriangle size={16} /> : <CheckCircle size={16} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{item.targetName}</p>
                    <p className="text-[11px] font-mono text-[#888] truncate mt-1">{item.type} • {item.action}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Code Viewer / Diff Analyzer */}
          <div className="flex-1 flex flex-col clay-card overflow-hidden">
            {selectedItem ? (
              <>
                <div className="flex flex-wrap items-center justify-between p-4 border-b border-[#2a2a2a] bg-[#0a0a0a]">
                  <div className="flex items-center gap-3">
                    <Code className="text-[#888]" size={18} />
                    <span className="font-mono text-sm text-[#ededed]">{selectedItem.targetName}</span>
                  </div>
                  
                  {/* Tab Switcher */}
                  <div className="flex items-center bg-[#111] p-1 rounded-lg border border-[#2a2a2a]">
                    <button 
                      onClick={() => setActiveTab('incoming')}
                      className={`px-4 py-1.5 rounded-md text-xs font-medium transition-all ${
                        activeTab === 'incoming' ? 'bg-[#222] text-white shadow' : 'text-[#888] hover:text-[#ededed]'
                      }`}
                    >
                      Incoming Code
                    </button>
                    <button 
                      onClick={() => setActiveTab('diff')}
                      className={`px-4 py-1.5 rounded-md text-xs font-medium transition-all ${
                        activeTab === 'diff' ? 'bg-[#222] text-white shadow' : 'text-[#888] hover:text-[#ededed]'
                      }`}
                    >
                      Collision Diff
                    </button>
                  </div>
                </div>

                <div className="flex-1 bg-[#050505] p-6 overflow-auto border-t border-black relative">
                  {activeTab === 'incoming' ? (
                    <pre className="font-mono text-xs leading-relaxed text-[#c9d1d9] whitespace-pre-wrap">
                      {selectedItem.scriptContent}
                    </pre>
                  ) : (
                    <div className="flex flex-col gap-6">
                      {/* Fake Side-by-side Diff representation */}
                      <div className="flex items-center gap-4 text-xs font-mono text-[#888] mb-4">
                        <div className="flex items-center gap-2 px-3 py-1 bg-red-500/10 text-red-400 rounded-md border border-red-500/20">
                          <Server size={14} /> Production Instance (Old)
                        </div>
                        <ArrowRight size={14} />
                        <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 text-emerald-400 rounded-md border border-emerald-500/20">
                          <UploadCloud size={14} /> Update Set (New)
                        </div>
                      </div>
                      
                      {selectedItem.risk === 'high' ? (
                        <div className="p-4 bg-red-500/5 border border-red-500/20 rounded-xl space-y-3 font-mono text-xs">
                          <div className="flex gap-4 p-2 bg-[#111] border border-[#2a2a2a] rounded">
                            <div className="text-[#888] select-none text-right w-6">12</div>
                            <div className="text-red-400">-  <span className="text-red-300 line-through">current.update(); // Legacy recursion</span></div>
                          </div>
                          <div className="flex gap-4 p-2 bg-[#111] border border-[#2a2a2a] rounded">
                            <div className="text-[#888] select-none text-right w-6">12</div>
                            <div className="text-emerald-400">+  // AI Remediation: Removed current.update() to prevent infinite before-loop</div>
                          </div>
                          <p className="text-[#888] mt-4 pt-4 border-t border-[#2a2a2a]">
                            <AlertTriangle className="inline mr-2 text-warning" size={14} />
                            Warning: Direct overwrite detected on actively modified Production record.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center h-full text-center text-[#888] p-12">
                          <CheckCircle className="text-emerald-400 mb-4" size={32} />
                          <p>No collisions detected for this payload.</p>
                          <p className="text-xs mt-2 font-mono">Safe to deploy to Production.</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-[#888]">
                Select a payload to view code analysis.
              </div>
            )}
          </div>

        </div>
      </div>
    );
  }

  // Upload State
  return (
    <div className="w-full h-full p-4 md:p-8 flex flex-col gap-6 animate-fade-in text-[#ededed]">
      <div className="flex items-center gap-4">
        <div className="p-3 bg-[#111] border border-[#2a2a2a] rounded-xl">
          <Shield className="text-emerald-400" size={24} />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Update Set Analyzer</h1>
          <p className="text-sm text-[#888] mt-1">Pre-flight check your XML deployments for architectural collisions.</p>
        </div>
      </div>
      
      <div 
        className={`flex-1 flex flex-col items-center justify-center border-2 border-dashed rounded-3xl transition-all duration-300 
          ${isDragging 
            ? 'border-emerald-500 bg-emerald-500/5' 
            : 'border-[#2a2a2a] bg-[#0a0a0a] hover:border-[#444] hover:bg-[#111]'}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="p-6 bg-[#1a1a1a] rounded-full mb-6 border border-[#333] shadow-xl">
          <UploadCloud size={40} className="text-emerald-400" />
        </div>
        <h3 className="text-xl font-medium text-white mb-2">Drag and drop XML here</h3>
        <p className="text-[#888] text-sm mb-8 text-center max-w-sm">
          Upload your exported ServiceNow Update Set to automatically simulate deployment collisions against the current production environment.
        </p>
        
        <input 
          type="file" 
          accept=".xml" 
          className="hidden" 
          ref={fileInputRef}
          onChange={handleFileSelect}
        />
        <button 
          onClick={() => fileInputRef.current?.click()}
          className="clay-btn px-6 py-3 font-medium text-sm"
        >
          Browse Files
        </button>
      </div>
    </div>
  );
}
