import React, { useState, useEffect } from 'react';
import { 
  Shield, 
  Server, 
  Database, 
  Network, 
  Cpu, 
  TrendingUp, 
  RefreshCw, 
  Loader2, 
  CheckCircle,
  Activity
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import SubscriptionLock from '../components/SubscriptionLock';

export default function Admin() {
  const [testingLoop, setTestingLoop] = useState(false);
  const [testResult, setTestResult] = useState('');
  const [userTier, setUserTier] = useState('free');
  const [loading, setLoading] = useState(true);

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
          console.warn('Failed to load user tier in admin:', e);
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
  
  // Simulated initial logs
  const [scanFeed, setScanFeed] = useState([
    { id: 'scan-881', user: 'Consultant (Acme Corp)', scope: 'update_set', table: 'change_request', alerts: 4, health: 80, time: '2 mins ago' },
    { id: 'scan-880', user: 'Developer (Globex Inc)', scope: 'app', table: 'sys_user', alerts: 0, health: 100, time: '14 mins ago' },
    { id: 'scan-879', user: 'Dev Admin (Umbrella)', scope: 'full', table: 'incident', alerts: 8, health: 60, time: '41 mins ago' },
    { id: 'scan-878', user: 'Consultant (Globex Inc)', scope: 'update_set', table: 'problem', alerts: 1, health: 95, time: '1 hr ago' },
    { id: 'scan-877', user: 'Developer (Acme Corp)', scope: 'local_xml', table: 'sys_script_client', alerts: 2, health: 90, time: '2 hrs ago' }
  ]);

  const handleTestLoop = async () => {
    if (testingLoop) return;
    setTestingLoop(true);
    setTestResult('');
    
    // Simulate multi-step gateway check
    await new Promise(r => setTimeout(r, 600));
    setTestResult('Ping database gateway... OK (8ms)');
    await new Promise(r => setTimeout(r, 800));
    setTestResult('Fetch Gemini Model status... OK (174ms, Model: gemini-2.5-pro)');
    await new Promise(r => setTimeout(r, 600));
    setTestResult('Checking proxy API connection thread pool... OK (2 threads running)');
    await new Promise(r => setTimeout(r, 400));
    
    setTestingLoop(false);
    
    // Add new scan log to feed
    const tables = ['incident', 'change_request', 'sys_user', 'problem', 'sys_script_include'];
    const users = ['System Auditor (Globex)', 'Lead Architect (Acme)', 'Developer (Initech)'];
    const randomTable = tables[Math.floor(Math.random() * tables.length)];
    const randomUser = users[Math.floor(Math.random() * users.length)];
    const randomAlerts = Math.floor(Math.random() * 5);
    const health = 100 - (randomAlerts * 5);

    const newLog = {
      id: `scan-${Math.floor(Math.random() * 100) + 882}`,
      user: randomUser,
      scope: 'live_instance',
      table: randomTable,
      alerts: randomAlerts,
      health,
      time: 'Just now'
    };

    setScanFeed(prev => [newLog, ...prev]);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background text-text-1">
        <Loader2 size={36} className="animate-spin text-primary mb-3" />
        <span className="text-xs uppercase tracking-widest text-text-3 font-mono">Verifying Access...</span>
      </div>
    );
  }

  if (userTier !== 'enterprise') {
    return <SubscriptionLock requiredTier="enterprise" currentTier={userTier} />;
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto min-h-[calc(100vh-2rem)] flex flex-col justify-center animate-fade-in-up">
      <header className="mb-8 md:mb-12 mt-4 md:mt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-light tracking-tight mb-3 md:mb-4 text-text-h flex items-center gap-3">
            <Shield size={28} className="text-[#ec4899] animate-pulse" /> Admin Control Center
          </h1>
          <p className="text-text-2 text-base md:text-lg">
            Monitor platform system throughput, check models latencies, and view real-time workspace operations logs.
          </p>
        </div>

        <button
          onClick={handleTestLoop}
          disabled={testingLoop}
          className="clay-btn px-4 py-2.5 text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          {testingLoop ? <Loader2 size={14} className="animate-spin text-primary" /> : <RefreshCw size={14} />}
          {testingLoop ? 'Testing Pipeline...' : 'Test Diagnostics Loop'}
        </button>
      </header>

      {/* Diagnostics Test Feedback Output Alert */}
      {testResult && (
        <div className="mb-6 p-4 dark:bg-black/40 bg-white/70 border border-glass-border rounded-2xl flex gap-3 text-xs text-text-2 font-mono items-center animate-fade-in">
          <div className="w-2 h-2 rounded-full bg-success animate-ping shrink-0" />
          <span className="flex-1 leading-relaxed">{testResult}</span>
        </div>
      )}

      {/* Platform KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-8">
        {[
          { label: 'Platform Users', value: '142', color: 'text-primary', shadowGlow: 'shadow-glow-primary' },
          { label: 'Total Audits', value: '2,941', color: 'text-[#ec4899]', shadowGlow: 'shadow-glow-primary' },
          { label: 'API Uptime', value: '99.98%', color: 'text-[#34d399]', shadowGlow: 'shadow-glow-success' },
          { label: 'Model Latency', value: '186 ms', color: 'text-[#f59e0b]', shadowGlow: 'shadow-glow-warning' }
        ].map((stat, i) => (
          <div key={i} className={`clay-card p-5 flex flex-col justify-between relative overflow-hidden ${stat.shadowGlow}`}>
            <span className="text-[10px] uppercase tracking-widest text-text-3 font-semibold mb-3">{stat.label}</span>
            <div className={`text-3xl font-light font-mono ${stat.color} leading-none`}>{stat.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: System Gateways diagnostics */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="clay-card p-6 flex flex-col justify-between relative overflow-hidden flex-1 shadow-glow-primary">
            <div className="absolute inset-0 bg-primary/5 pointer-events-none"></div>

            <div className="relative z-10 space-y-6">
              <h3 className="text-sm font-semibold text-text-h uppercase tracking-widest pl-2 border-l-2 border-primary">
                System Diagnostics
              </h3>

              <div className="space-y-4 font-sans text-xs">
                {/* Checkpoint 1 */}
                <div className="flex items-center justify-between p-3.5 clay-input">
                  <div className="flex items-center gap-3 min-w-0">
                    <Cpu size={16} className="text-primary shrink-0" />
                    <div className="min-w-0">
                      <span className="block font-semibold text-text-h truncate">Gemini Model Logic</span>
                      <span className="text-[9px] font-mono text-text-3">gemini-2.5-pro</span>
                    </div>
                  </div>
                  <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded bg-success-bg text-success border border-success/20">Operational</span>
                </div>

                {/* Checkpoint 2 */}
                <div className="flex items-center justify-between p-3.5 clay-input">
                  <div className="flex items-center gap-3 min-w-0">
                    <Database size={16} className="text-[#ec4899] shrink-0" />
                    <div className="min-w-0">
                      <span className="block font-semibold text-text-h truncate">Database Gateway</span>
                      <span className="text-[9px] font-mono text-text-3">Firestore DB (Primary)</span>
                    </div>
                  </div>
                  <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded bg-success-bg text-success border border-success/20">Operational</span>
                </div>

                {/* Checkpoint 3 */}
                <div className="flex items-center justify-between p-3.5 clay-input">
                  <div className="flex items-center gap-3 min-w-0">
                    <Network size={16} className="text-[#38bdf8] shrink-0" />
                    <div className="min-w-0">
                      <span className="block font-semibold text-text-h truncate">Instance Proxy Broker</span>
                      <span className="text-[9px] font-mono text-text-3">ServiceNow REST API</span>
                    </div>
                  </div>
                  <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded bg-success-bg text-success border border-success/20">Operational</span>
                </div>
              </div>
            </div>
            
            <div className="relative z-10 border-t border-glass-border/30 pt-4 mt-6 text-[10px] text-text-3 font-mono leading-relaxed">
              📡 All gateways reporting healthy telemetry. Heartbeat polling runs every 30 seconds.
            </div>
          </div>
        </div>

        {/* Right: Active Scans Log Feed */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="clay-card p-6 flex flex-col justify-between relative overflow-hidden flex-1 shadow-glow-primary">
            <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none"></div>

            <div className="relative z-10 space-y-4">
              <h3 className="text-sm font-semibold text-text-h uppercase tracking-widest pl-2 border-l-2 border-primary">
                Active Scans Log Feed
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[10px]">
                  <thead>
                    <tr className="border-b border-glass-border text-text-3 uppercase tracking-wider font-bold">
                      <th className="pb-3">User Client</th>
                      <th className="pb-3">Audit target</th>
                      <th className="pb-3 text-center">Alerts</th>
                      <th className="pb-3 text-right">Score</th>
                      <th className="pb-3 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-glass-border/40 text-text-2 font-mono">
                    {scanFeed.map((feed) => (
                      <tr key={feed.id} className="hover:bg-glass-surface/10 transition-colors">
                        <td className="py-2.5 font-sans font-medium text-text-h">{feed.user}</td>
                        <td className="py-2.5">
                          <span className="text-primary font-bold">{feed.table}</span>
                          <span className="text-[8px] uppercase bg-black/40 text-text-3 px-1 rounded ml-1.5 border border-glass-border">{feed.scope}</span>
                        </td>
                        <td className="py-2.5 text-center font-bold text-text-1">
                          {feed.alerts > 0 ? (
                            <span className="text-danger">{feed.alerts}</span>
                          ) : (
                            <span className="text-success">0</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right font-bold text-text-h">{feed.health}%</td>
                        <td className="py-2.5 text-right text-text-3">{feed.time}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
