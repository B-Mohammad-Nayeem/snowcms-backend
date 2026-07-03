import React, { useState, useMemo, useEffect } from 'react';
import { 
  Network, 
  Terminal, 
  Copy, 
  Check, 
  Code,
  FileCode,
  AlertCircle, 
  Loader2,
  Key,
  ShieldAlert
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import SubscriptionLock from '../components/SubscriptionLock';

export default function Integrations() {
  const [activeCiTab, setActiveCiTab] = useState('business_rule'); // 'business_rule' or 'curl'
  const [copiedText, setCopiedText] = useState('');
  const [userTier, setUserTier] = useState('free');
  const [loading, setLoading] = useState(true);
  const [apiKey, setApiKey] = useState('********************************');
  const [isKeyRevealed, setIsKeyRevealed] = useState(false);
  const backendUrl = typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.hostname}:3000/api/analysis` : 'http://localhost:3000/api/analysis';

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          setLoading(true);
          const userSnap = await getDoc(doc(db, 'users', user.uid));
          if (userSnap.exists()) {
            setUserTier(userSnap.data()?.tier || 'free');
          } else {
            setUserTier('free');
          }
        } catch (e) {
          console.warn('Failed to load user tier in integrations:', e);
          setUserTier('free');
        } finally {
          setLoading(false);
        }
      } else {
        setUserTier('free');
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // CLI Builder State
  const [cliConfig, setCliConfig] = useState({
    failOnHigh: true,
    failOnMedium: false,
    excludeTables: 'sys_upgrade_history'
  });

  const handleCopy = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedText(key);
    setTimeout(() => setCopiedText(''), 2000);
  };

  const handleCliChange = (key, val) => {
    setCliConfig(prev => ({ ...prev, [key]: val }));
  };

  const handleRevealKey = () => {
    if (!isKeyRevealed) {
      // Mock generating/revealing a key
      setApiKey('snd_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15));
      setIsKeyRevealed(true);
    }
  };

  // Generate the native ServiceNow Business Rule
  const businessRuleSnippet = `// ServiceNow Business Rule (Before Update/Insert)
// Table: sys_metadata (or global)
// Advanced: true

(function executeRule(current, previous /*null when async*/) {
    var failOnHigh = ${cliConfig.failOnHigh};
    var failOnMedium = ${cliConfig.failOnMedium};
    var excludeTables = "${cliConfig.excludeTables}".split(",");

    if (excludeTables.indexOf(current.sys_class_name.toString()) !== -1) {
        return; // Skip excluded tables
    }

    try {
        var sm = new sn_ws.RESTMessageV2();
        sm.setEndpoint("${backendUrl}/scan-script");
        sm.setHttpMethod("POST");
        sm.setRequestHeader("Authorization", "Bearer YOUR_API_KEY");
        sm.setRequestHeader("Content-Type", "application/json");

        var body = {
            table: current.sys_class_name.toString(),
            sys_id: current.sys_id.toString(),
            payload: current.script ? current.script.toString() : current.payload.toString()
        };

        sm.setRequestBody(JSON.stringify(body));
        var response = sm.execute();
        var responseBody = JSON.parse(response.getBody());

        if (response.getStatusCode() === 200 && responseBody.alerts) {
            var hasHigh = responseBody.alerts.some(function(a) { return a.severity === 'high'; });
            var hasMedium = responseBody.alerts.some(function(a) { return a.severity === 'medium'; });

            if ((failOnHigh && hasHigh) || (failOnMedium && hasMedium)) {
                gs.addErrorMessage("SNOW Diagnostics: Critical loop or security issue detected. Commit aborted.");
                current.setAbortAction(true);
            } else {
                gs.addInfoMessage("SNOW Diagnostics: Script passed security scan.");
            }
        }
    } catch(ex) {
        gs.warn("SNOW Diagnostics Scan failed: " + ex.message);
    }
})(current, previous);`;

  // Generate generic Jenkins / cURL snippet
  const curlSnippet = `#!/bin/bash
# ServiceNow CI/CD Jenkins / Azure DevOps Script

# 1. Export Update Set via SN CI/CD Spoke API
UPDATE_SET_XML=$(curl -s --request GET \\
  --url "https://\${SN_INSTANCE}.service-now.com/api/sn_cicd/export/update_set/\${SYS_ID}" \\
  --header "Authorization: Basic \${SN_AUTH}")

# 2. Run SNOW Diagnostics Security Scan
SCAN_RESULT=$(curl -s --request POST \\
  --url "${backendUrl}/scan-update-set" \\
  --header "Authorization: Bearer \${SNOW_DIAGNOSTICS_KEY}" \\
  --header "Content-Type: text/xml" \\
  --data "\${UPDATE_SET_XML}")

# 3. Parse output and block pipeline if dangerous
HAS_CRITICAL=$(echo $SCAN_RESULT | jq '.alerts[] | select(.severity == "high")')

if [ ! -z "$HAS_CRITICAL" ] ${cliConfig.failOnHigh ? '&& [ "$FAIL_ON_HIGH" = true ]' : ''}; then
    echo "ERROR: SNOW Diagnostics detected a critical loop or conflict!"
    echo "$SCAN_RESULT" | jq .
    exit 1
else
    echo "SUCCESS: Code passed security checks. Proceeding to deployment."
    exit 0
fi`;

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background text-text-1">
        <Loader2 size={36} className="animate-spin text-primary mb-3" />
        <span className="text-xs uppercase tracking-widest text-text-3 font-mono">Verifying Access...</span>
      </div>
    );
  }

  if (userTier !== 'pro' && userTier !== 'enterprise') {
    return <SubscriptionLock requiredTier="pro" currentTier={userTier} />;
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto min-h-[calc(100vh-2rem)] flex flex-col justify-center animate-fade-in-up">
      <header className="mb-8 md:mb-12 mt-4 md:mt-0">
        <h1 className="text-3xl md:text-4xl font-light tracking-tight mb-3 md:mb-4 text-text-h flex items-center gap-3">
          <Network size={28} className="text-primary animate-pulse" /> Native Integrations
        </h1>
        <p className="text-text-2 text-base md:text-lg">
          Prevent dangerous loops and conflicts natively within ServiceNow. Drop our Business Rules directly into your instance, or hook into your Jenkins pipelines.
        </p>
      </header>

      {/* API Key Section */}
      <div className="mb-8 clay-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-glow-primary">
        <div>
          <h3 className="text-sm font-semibold text-text-h uppercase tracking-widest pl-2 border-l-2 border-primary flex items-center gap-2">
            <Key size={14} className="text-primary" /> API Key
          </h3>
          <p className="text-xs text-text-3 mt-1 ml-2">Authenticate your ServiceNow instance with our analysis backend.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="clay-input px-4 py-2 font-mono text-text-2 text-xs tracking-wider min-w-[250px] text-center select-all">
            {apiKey}
          </div>
          <button 
            onClick={handleRevealKey}
            disabled={isKeyRevealed}
            className="clay-btn clay-btn-primary px-4 py-2 text-[10px] uppercase tracking-wider cursor-pointer"
          >
            {isKeyRevealed ? 'Generated' : 'Generate Key'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        
        {/* Left Column: Config Builder */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="clay-card p-6 relative overflow-hidden flex-1 flex flex-col shadow-glow-primary">
            <div className="absolute inset-0 bg-primary/5 pointer-events-none"></div>
            
            <div className="relative z-10 space-y-5">
              <h3 className="text-sm font-semibold text-text-h uppercase tracking-widest pl-2 border-l-2 border-primary flex items-center gap-2">
                <ShieldAlert size={14} className="text-primary" /> Blocking Rules
              </h3>
              <p className="text-xs text-text-3 font-light leading-relaxed">
                Configure the logic that determines when the transaction should be aborted (e.g., blocking an Update Set commit).
              </p>

              <div className="space-y-4 pt-2">
                {/* Checkboxes preferences */}
                <div className="flex items-center justify-between pb-3 border-b border-glass-border/40">
                  <span className="text-xs text-text-2 font-semibold">Abort on High Severity</span>
                  <div 
                    onClick={() => handleCliChange('failOnHigh', !cliConfig.failOnHigh)}
                    className={`glass-switch-bg cursor-pointer ${cliConfig.failOnHigh ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-3 border-b border-glass-border/40">
                  <span className="text-xs text-text-2 font-semibold">Abort on Medium Severity</span>
                  <div 
                    onClick={() => handleCliChange('failOnMedium', !cliConfig.failOnMedium)}
                    className={`glass-switch-bg cursor-pointer ${cliConfig.failOnMedium ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                {/* Exclude tables input */}
                <div className="flex flex-col gap-1.5 pt-2">
                  <label className="text-[10px] uppercase font-bold text-text-3 tracking-widest">Exclude Tables (Comma Separated)</label>
                  <input
                    type="text"
                    value={cliConfig.excludeTables}
                    onChange={(e) => handleCliChange('excludeTables', e.target.value)}
                    placeholder="e.g. sys_log, sys_attachment"
                    className="text-xs clay-input px-3.5 py-2.5 text-text-1 placeholder-text-3 outline-none focus:outline-none focus:border-primary/50 transition-all font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: ServiceNow Scripts */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="clay-card p-6 flex flex-col justify-between relative overflow-hidden flex-1 shadow-glow-primary">
            <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none"></div>

            <div className="relative z-10 space-y-4 flex-1 flex flex-col">
              <div className="flex justify-between items-center border-b border-glass-border/40 pb-4 flex-wrap gap-3">
                <h3 className="text-sm font-semibold text-text-h uppercase tracking-widest pl-2 border-l-2 border-primary">
                  Native Code Snippets
                </h3>
                
                {/* Integration Selector */}
                <div className="flex items-center gap-1 border border-glass-border rounded-xl p-0.5 bg-black/10 text-[9px] font-sans">
                  <button 
                    onClick={() => setActiveCiTab('business_rule')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer font-bold flex items-center gap-1.5 ${activeCiTab === 'business_rule' ? 'bg-primary text-text-h' : 'text-text-3 hover:text-text-2'}`}
                  >
                    <Code size={12} /> Pre-Commit Hook (BR)
                  </button>
                  <button 
                    onClick={() => setActiveCiTab('curl')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer font-bold flex items-center gap-1.5 ${activeCiTab === 'curl' ? 'bg-primary text-text-h' : 'text-text-3 hover:text-text-2'}`}
                  >
                    <Terminal size={12} /> CI/CD Pipeline
                  </button>
                </div>
              </div>

              {/* Code Snippet Area */}
              <div className="space-y-2 flex-1 flex flex-col">
                <div className="flex justify-between items-center text-[10px] uppercase font-bold text-text-3 font-mono">
                  <span>{activeCiTab === 'business_rule' ? 'sys_script.js' : 'pipeline.sh'}</span>
                  <button
                    onClick={() => handleCopy(activeCiTab === 'business_rule' ? businessRuleSnippet : curlSnippet, 'snippet')}
                    className="flex items-center gap-1 text-[9px] text-primary hover:underline cursor-pointer"
                  >
                    {copiedText === 'snippet' ? (
                      <>
                        <Check size={11} className="text-success" /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy size={11} /> Copy Template
                      </>
                    )}
                  </button>
                </div>

                <div className="bg-black/45 dark:bg-black/60 rounded-2xl p-4 border border-glass-border/60 font-mono text-[9px] overflow-auto select-text max-h-[400px] flex-1 scrollbar-thin leading-normal">
                  <pre className="text-text-2 whitespace-pre-wrap">{activeCiTab === 'business_rule' ? businessRuleSnippet : curlSnippet}</pre>
                </div>
              </div>
            </div>

            {/* Note alert */}
            <div className="relative z-10 mt-6 p-4 bg-primary/10 border border-primary/20 rounded-2xl flex gap-3 text-xs text-text-2 font-light items-start">
              <AlertCircle size={15} className="text-primary shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                {activeCiTab === 'business_rule' 
                  ? <span><strong>Pro-Tip</strong>: Create this Business Rule on the <code>sys_metadata</code> table to globally intercept all configuration changes before they are saved.</span>
                  : <span><strong>Pro-Tip</strong>: Inject this into your Jenkins, GitLab, or Azure DevOps pipelines to automatically block dangerous deployments to Production.</span>
                }
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
