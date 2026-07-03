import React, { useState, useEffect } from 'react';
import { 
  ArrowRight, ShieldAlert, BarChart3, Clock, PlayCircle, Link as LinkIcon, 
  Activity, TrendingUp, Lock, GitMerge, Network, Server, FileCode, CheckCircle2,
  Database, Layers
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { doc, getDoc, setDoc, serverTimestamp, collection, query, where, getDocs } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { useInstanceStore } from '../store/instanceStore';
import { useScanStore } from '../store/scanStore';

// ---- Ultra-Minimalist Trend Chart ----
function TrendChart({ scans }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  
  if (!scans || scans.length < 2) {
    return (
      <div className="h-64 flex flex-col items-center justify-center border border-white/5 bg-[#0a0a0a] rounded-lg w-full">
        <span className="text-xs text-text-3 font-mono tracking-wider">Insufficient data for trend analysis.</span>
      </div>
    );
  }

  // Reverse list to show oldest to newest (last 10 scans)
  const dataPoints = [...scans].reverse().slice(-10).map(scan => {
    const health = Math.max(0, 100 - (scan.conflictsCount * 5));
    const rules = (scan.stats?.businessRules || 0) + 
                  (scan.stats?.clientScripts || 0) + 
                  (scan.stats?.uiPolicies || 0);
    return {
      date: new Date(scan.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      health,
      conflicts: scan.conflictsCount || 0,
      rules,
      scope: scan.targetName || 'Full Scan'
    };
  });

  const width = 800;
  const height = 240;
  const paddingLeft = 30;
  const paddingRight = 10;
  const paddingTop = 20;
  const paddingBottom = 30;
  
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  const maxConflicts = Math.max(...dataPoints.map(d => d.conflicts), 5); 

  const points = dataPoints.map((d, idx) => {
    const x = paddingLeft + (idx / (dataPoints.length - 1)) * chartWidth;
    const yHealth = paddingTop + (1 - d.health / 100) * chartHeight;
    const yConflicts = paddingTop + (1 - d.conflicts / maxConflicts) * chartHeight;
    return { x, yHealth, yConflicts, ...d };
  });

  let pathHealth = '';
  let pathConflicts = '';
  let areaHealth = '';
  
  points.forEach((p, idx) => {
    if (idx === 0) {
      pathHealth = `M ${p.x} ${p.yHealth}`;
      pathConflicts = `M ${p.x} ${p.yConflicts}`;
      areaHealth = `M ${p.x} ${height - paddingBottom} L ${p.x} ${p.yHealth}`;
    } else {
      pathHealth += ` L ${p.x} ${p.yHealth}`;
      pathConflicts += ` L ${p.x} ${p.yConflicts}`;
    }
  });

  if (points.length > 0) {
    areaHealth += points.slice(1).map(p => ` L ${p.x} ${p.yHealth}`).join('') + 
                  ` L ${points[points.length - 1].x} ${height - paddingBottom} Z`;
  }

  return (
    <div className="w-full bg-[#0a0a0a] border border-white/10 p-6 rounded-lg relative group">
      <div className="flex justify-between items-end mb-8">
        <div>
          <h3 className="text-sm font-semibold text-white tracking-wide">Historical Metrics</h3>
          <p className="text-[11px] text-[#888] font-mono mt-1">Health correlation vs alert volume over last 10 scans</p>
        </div>
        
        <div className="flex gap-4 text-[11px] font-medium tracking-wider bg-[#111] px-3 py-1.5 rounded-lg border border-[#333]">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span className="text-[#a1a1aa]">Health Metric</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-danger"></span>
            <span className="text-[#a1a1aa]">Active Alerts</span>
          </div>
        </div>
      </div>
      
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible select-none">
          
          {/* Richer Chart Elements */}
          <defs>
            <linearGradient id="healthLineGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#34d399" />
            </linearGradient>
            <linearGradient id="healthAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((ratio, idx) => {
            const y = paddingTop + ratio * chartHeight;
            return (
              <g key={idx}>
                <line x1={paddingLeft} y1={y} x2={width - paddingRight} y2={y} stroke="#222" strokeWidth="1" strokeDasharray="2 4" />
                <text x={paddingLeft - 8} y={y + 3} textAnchor="end" className="text-[9px] fill-[#666] font-mono">
                  {Math.round((1 - ratio) * 100)}
                </text>
              </g>
            );
          })}
          
          {points.length > 0 && (
            <>
              {/* Subtle fill under health */}
              <path d={areaHealth} fill="url(#healthAreaGrad)" />
              {/* Colored Lines */}
              <path d={pathHealth} fill="none" stroke="url(#healthLineGrad)" strokeWidth="2" strokeLinejoin="round" />
              <path d={pathConflicts} fill="none" stroke="#ef4444" strokeWidth="1.5" strokeLinejoin="round" strokeDasharray="4 4" className="opacity-80" />
            </>
          )}
          
          {points.map((p, idx) => (
            <g key={idx}>
              {hoveredIdx === idx && (
                <line x1={p.x} y1={paddingTop} x2={p.x} y2={height - paddingBottom} stroke="#333" strokeWidth="1" />
              )}
              <rect
                x={p.x - (chartWidth / (points.length - 1)) / 2}
                y={paddingTop}
                width={chartWidth / (points.length - 1)}
                height={chartHeight}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
              <circle cx={p.x} cy={p.yHealth} r={hoveredIdx === idx ? 4 : 2.5} fill="#0a0a0a" stroke="#10b981" strokeWidth="2" className="transition-all" />
              <circle cx={p.x} cy={p.yConflicts} r={hoveredIdx === idx ? 4 : 2.5} fill="#0a0a0a" stroke="#ef4444" strokeWidth="2" className="transition-all" />
            </g>
          ))}
          
          {points.map((p, idx) => {
            if (points.length > 6 && idx % 2 !== 0) return null;
            return (
              <text key={idx} x={p.x} y={height - paddingBottom + 20} textAnchor="middle" className="text-[9px] fill-[#666] font-mono tracking-wider">
                {p.date}
              </text>
            );
          })}
        </svg>

        {hoveredIdx !== null && points[hoveredIdx] && (
          <div className="absolute top-0 left-[30%] right-[30%] mx-auto bg-[#111] border border-[#333] rounded p-3 flex flex-col gap-2 z-30 max-w-[200px]">
            <div className="text-[10px] text-[#888] font-mono tracking-wider">{points[hoveredIdx].date}</div>
            <div className="flex justify-between items-center">
              <span className="text-[11px] text-[#888]">Health</span>
              <span className="text-[11px] text-white font-mono">{points[hoveredIdx].health}%</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-[11px] text-[#888]">Alerts</span>
              <span className="text-[11px] text-white font-mono">{points[hoveredIdx].conflicts}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- Main Dashboard Component ----
export default function Dashboard() {
  const navigate = useNavigate();
  const { config, isConnected } = useInstanceStore();
  const { data: activeScanData } = useScanStore();
  
  const [stats, setStats] = useState({
    health: '100%',
    rulesAnalyzed: 0,
    alerts: 0,
    lastScanDate: 'Never'
  });
  const [scans, setScans] = useState([]);
  const [topTables, setTopTables] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          setLoading(true);
          const q = query(collection(db, 'scans'), where('userId', '==', user.uid));
          const querySnapshot = await getDocs(q);
          const historyList = [];
          querySnapshot.forEach((document) => {
            const data = document.data();
            historyList.push({
              id: document.id,
              ...data
            });
          });
          historyList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          setScans(historyList);

            if (historyList.length > 0) {
              const latest = historyList[0];
              const rules = (latest.stats?.businessRules || 0) + 
                           (latest.stats?.clientScripts || 0) + 
                           (latest.stats?.uiPolicies || 0);
              const healthScore = Math.max(0, 100 - (latest.conflictsCount * 5));
              
              setStats({
                health: `${healthScore}%`,
                rulesAnalyzed: rules,
                alerts: latest.conflictsCount || 0,
                lastScanDate: new Date(latest.createdAt).toLocaleDateString()
              });
            }

            // Calculate top vulnerable tables
            const tableCounts = {};
            historyList.forEach(scan => {
              if (scan.conflicts && Array.isArray(scan.conflicts)) {
                scan.conflicts.forEach(c => {
                  const t = c.table || 'unknown';
                  tableCounts[t] = (tableCounts[t] || 0) + 1;
                });
              }
            });
            const sortedTables = Object.entries(tableCounts)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([table, count]) => ({ table, count }));
            setTopTables(sortedTables);
        } catch (err) {
          console.warn('Failed to load dashboard metrics from Firestore', err);
        } finally {
          setLoading(false);
        }
      } else {
        setScans([]);
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[calc(100vh-4rem)] w-full">
        <span className="text-xs text-[#888] font-mono uppercase tracking-widest animate-pulse">Loading Workspace...</span>
      </div>
    );
  }

  // Calculate live session metrics if available
  const liveTableCount = activeScanData ? Object.keys(activeScanData.brByTable || {}).length : 0;

  return (
    <div className="w-full min-h-screen p-6 md:p-10 text-[#ededed] font-sans antialiased bg-black selection:bg-white selection:text-black">
      
      {/* 1. Header (Ultra-minimalist Vercel Style) */}
      <div className="w-full flex flex-col md:flex-row justify-between items-start md:items-end mb-12 pb-6 border-b border-[#222]">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight mb-2">Overview</h1>
          <div className="flex items-center gap-4 text-sm text-[#888]">
            <div className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#fff]' : 'bg-[#444]'}`}></span>
              <span>{isConnected ? config?.url : 'Local Environment'}</span>
            </div>
            <span>•</span>
            <span className="font-mono text-xs">{stats.lastScanDate !== 'Never' ? `Last scan: ${stats.lastScanDate}` : 'No previous scans'}</span>
          </div>
        </div>

        {!isConnected && (
          <Link to="/app/connect" className="mt-4 md:mt-0 text-sm font-medium bg-white text-black px-4 py-2 rounded-md hover:bg-[#eaeaea] transition-colors">
            Connect Instance
          </Link>
        )}
      </div>

      {/* 2. Elevated Metric Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-12">
        
        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50 relative overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs text-[#a1a1aa] font-medium">Metadata Indexed</span>
            <div className="p-2 bg-blue-500/10 rounded-lg text-blue-400">
              <Database size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-auto">
            <span className="text-3xl font-semibold text-[#f4f4f5] tracking-tight">{activeScanData ? liveTableCount * 18 : stats.rulesAnalyzed}</span>
            <span className="text-xs text-[#71717a] font-medium">objects</span>
          </div>
        </div>

        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50 relative overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs text-[#a1a1aa] font-medium">Platform Health</span>
            <div className="p-2 bg-emerald-500/10 rounded-lg text-emerald-400">
              <Activity size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-auto">
            <span className="text-3xl font-semibold text-emerald-400 tracking-tight">{stats.health}</span>
            <span className="text-xs text-[#71717a] font-medium">index score</span>
          </div>
        </div>

        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50 relative overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs text-[#a1a1aa] font-medium">Open Risk Alerts</span>
            <div className="p-2 bg-danger/10 rounded-lg text-danger">
              <ShieldAlert size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-auto">
            <span className="text-3xl font-semibold text-[#f4f4f5] tracking-tight">
              {activeScanData ? activeScanData.conflicts.length : stats.alerts}
            </span>
            <span className="text-xs text-[#71717a] font-medium">issues detected</span>
          </div>
        </div>

        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50 relative overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs text-[#a1a1aa] font-medium">Map Complexities</span>
            <div className="p-2 bg-purple-500/10 rounded-lg text-purple-400">
              <Network size={16} />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-auto">
            <span className="text-3xl font-semibold text-[#f4f4f5] tracking-tight">
              {liveTableCount > 0 ? liveTableCount * 4 + 12 : 124}
            </span>
            <span className="text-xs text-[#71717a] font-medium">intersections</span>
          </div>
        </div>
      </div>

      {/* 3. Workspaces (Premium Bento Box Layout) */}
      <h2 className="text-xl font-medium tracking-tight mb-5 text-[#f4f4f5]">Workspaces</h2>
      <div className="grid grid-cols-1 md:grid-cols-3 md:grid-rows-2 gap-5 mb-14">
        
        {/* Code Scanner - Wide */}
        <div 
          onClick={() => navigate('/app/sentinel')}
          className="md:col-span-2 bg-[#111] border border-[#2a2a2a] hover:border-[#3b82f6]/50 rounded-2xl p-6 cursor-pointer transition-all group shadow-lg shadow-black/50 relative overflow-hidden flex flex-col justify-between"
        >
          {/* Abstract BG */}
          <div className="absolute right-0 top-0 bottom-0 w-1/2 bg-gradient-to-l from-[#3b82f6]/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"></div>
          <svg className="absolute -right-10 -bottom-10 w-64 h-64 text-[#3b82f6]/5 group-hover:text-[#3b82f6]/10 transition-colors duration-500 pointer-events-none" viewBox="0 0 100 100">
            <path d="M10,50 L30,50 M30,50 L50,20 M30,50 L50,80 M50,20 L80,20 M50,80 L80,80 M50,20 L70,40" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
            <circle cx="10" cy="50" r="3" fill="currentColor"/>
            <circle cx="30" cy="50" r="3" fill="currentColor"/>
            <circle cx="50" cy="20" r="3" fill="currentColor"/>
            <circle cx="50" cy="80" r="3" fill="currentColor"/>
            <circle cx="80" cy="20" r="3" fill="currentColor"/>
            <circle cx="80" cy="80" r="3" fill="currentColor"/>
          </svg>

          <div className="flex items-center justify-between mb-4 relative z-10">
            <div className="p-2.5 bg-[#0a0a0a] border border-[#2a2a2a] rounded-xl text-[#3b82f6] shadow-[0_0_15px_rgba(59,130,246,0.15)]">
              <FileCode size={24} />
            </div>
            <div className="w-8 h-8 rounded-full bg-[#1a1a1a] flex items-center justify-center border border-[#333] group-hover:bg-[#3b82f6] transition-colors">
              <ArrowRight size={16} className="text-[#888] group-hover:text-white group-hover:-rotate-45 transition-all" />
            </div>
          </div>
          <div className="relative z-10">
            <h3 className="text-xl font-semibold text-[#f4f4f5] mb-2 tracking-tight">Instance Scan</h3>
            <p className="text-sm text-[#a1a1aa] leading-relaxed max-w-md">Deep-scan syntax and locate infinite loops or race conditions via advanced AST parsing.</p>
          </div>
        </div>

        {/* Execution Pipeline - Tall */}
        <div 
          onClick={() => navigate('/app/pipeline')}
          className="md:row-span-2 bg-[#111] border border-[#2a2a2a] hover:border-[#10b981]/50 rounded-2xl p-6 cursor-pointer transition-all group shadow-lg shadow-black/50 relative overflow-hidden flex flex-col"
        >
          {/* Abstract BG */}
          <div className="absolute left-0 right-0 bottom-0 h-1/2 bg-gradient-to-t from-[#10b981]/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"></div>
          <div className="absolute left-1/2 top-1/4 bottom-10 w-0.5 bg-gradient-to-b from-transparent via-[#10b981]/20 to-transparent -translate-x-1/2 pointer-events-none group-hover:via-[#10b981]/40 transition-colors duration-500"></div>
          <div className="absolute left-1/2 top-1/3 -translate-x-1/2 w-2 h-2 rounded-full bg-[#10b981]/20 group-hover:bg-[#10b981] group-hover:shadow-[0_0_10px_#10b981] transition-all duration-500 pointer-events-none"></div>
          <div className="absolute left-1/2 top-2/3 -translate-x-1/2 w-2 h-2 rounded-full bg-[#10b981]/20 group-hover:bg-[#10b981] group-hover:shadow-[0_0_10px_#10b981] transition-all duration-500 pointer-events-none"></div>

          <div className="flex items-center justify-between mb-8 relative z-10">
            <div className="p-2.5 bg-[#0a0a0a] border border-[#2a2a2a] rounded-xl text-[#10b981] shadow-[0_0_15px_rgba(16,185,129,0.15)]">
              <GitMerge size={24} />
            </div>
            <div className="w-8 h-8 rounded-full bg-[#1a1a1a] flex items-center justify-center border border-[#333] group-hover:bg-[#10b981] transition-colors">
              <ArrowRight size={16} className="text-[#888] group-hover:text-white group-hover:-rotate-45 transition-all" />
            </div>
          </div>
          <div className="mt-auto relative z-10">
            <h3 className="text-xl font-semibold text-[#f4f4f5] mb-2 tracking-tight">Execution Pipeline</h3>
            <p className="text-sm text-[#a1a1aa] leading-relaxed">Visualize the exact event sequence of the ServiceNow database commit pipeline.</p>
          </div>
        </div>

        {/* Impact Radius - Square */}
        <div 
          onClick={() => navigate('/app/radius')}
          className="md:col-span-1 bg-[#111] border border-[#2a2a2a] hover:border-[#a855f7]/50 rounded-2xl p-6 cursor-pointer transition-all group shadow-lg shadow-black/50 relative overflow-hidden flex flex-col justify-between"
        >
          {/* Abstract BG */}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-[#a855f7]/10 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"></div>
          <svg className="absolute -right-4 -bottom-4 w-32 h-32 text-[#a855f7]/5 group-hover:text-[#a855f7]/20 transition-colors duration-500 pointer-events-none" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="20" stroke="currentColor" strokeWidth="1" fill="none" strokeDasharray="4 4" className="animate-[spin_20s_linear_infinite]" />
            <circle cx="50" cy="50" r="40" stroke="currentColor" strokeWidth="1" fill="none" strokeDasharray="2 6" className="animate-[spin_30s_linear_infinite_reverse]" />
            <circle cx="50" cy="50" r="4" fill="currentColor" />
          </svg>

          <div className="flex items-center justify-between mb-2 relative z-10">
            <div className="p-2 bg-[#0a0a0a] border border-[#2a2a2a] rounded-lg text-[#a855f7] shadow-[0_0_15px_rgba(168,85,247,0.15)]">
              <Network size={20} />
            </div>
            <div className="w-7 h-7 rounded-full bg-[#1a1a1a] flex items-center justify-center border border-[#333] group-hover:bg-[#a855f7] transition-colors">
              <ArrowRight size={14} className="text-[#888] group-hover:text-white group-hover:-rotate-45 transition-all" />
            </div>
          </div>
          <div className="relative z-10">
            <h3 className="text-base font-semibold text-[#f4f4f5] mb-1 tracking-tight">Impact Radius</h3>
            <p className="text-xs text-[#a1a1aa] leading-relaxed">Graph intersecting components to foresee failures.</p>
          </div>
        </div>

        {/* Update Set Analyzer - Square */}
        <div 
          onClick={() => navigate('/app/update-sets')}
          className="md:col-span-1 bg-[#111] border border-[#2a2a2a] hover:border-[#f59e0b]/50 rounded-2xl p-6 cursor-pointer transition-all group shadow-lg shadow-black/50 relative overflow-hidden flex flex-col justify-between"
        >
          {/* Abstract BG */}
          <div className="absolute right-0 bottom-0 left-0 h-1/2 bg-gradient-to-t from-[#f59e0b]/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"></div>
          <svg className="absolute -left-6 -bottom-6 w-32 h-32 text-[#f59e0b]/5 group-hover:text-[#f59e0b]/15 transition-colors duration-500 pointer-events-none" viewBox="0 0 100 100">
            <rect x="20" y="20" width="40" height="40" rx="8" stroke="currentColor" strokeWidth="2" fill="none" className="group-hover:-translate-y-1 transition-transform duration-500" />
            <rect x="40" y="40" width="40" height="40" rx="8" stroke="currentColor" strokeWidth="2" fill="none" strokeDasharray="4 4" className="group-hover:translate-x-1 transition-transform duration-500" />
          </svg>

          <div className="flex items-center justify-between mb-2 relative z-10">
            <div className="p-2 bg-[#0a0a0a] border border-[#2a2a2a] rounded-lg text-[#f59e0b] shadow-[0_0_15px_rgba(245,158,11,0.15)]">
              <ShieldAlert size={20} />
            </div>
            <div className="w-7 h-7 rounded-full bg-[#1a1a1a] flex items-center justify-center border border-[#333] group-hover:bg-[#f59e0b] transition-colors">
              <ArrowRight size={14} className="text-[#888] group-hover:text-white group-hover:-rotate-45 transition-all" />
            </div>
          </div>
          <div className="relative z-10">
            <h3 className="text-base font-semibold text-[#f4f4f5] mb-1 tracking-tight">Update Sets</h3>
            <p className="text-xs text-[#a1a1aa] leading-relaxed">Diff local XML payloads against instances.</p>
          </div>
        </div>

      </div>

      {/* 4. Complex Data Tier: Charts and Feeds */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-8 items-stretch">
        <div className="xl:col-span-2 flex flex-col min-h-full">
          <TrendChart scans={scans} />
        </div>
        
        {/* Activity Feed */}
        <div className="xl:col-span-1 bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50">
          <h3 className="text-sm font-semibold text-white tracking-wide mb-6">Recent Activity</h3>
          <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 space-y-4">
            
            <div className="flex gap-3 items-start group">
              <div className="mt-0.5 p-1.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                <CheckCircle2 size={12} />
              </div>
              <div>
                <p className="text-xs text-[#e4e4e7] leading-relaxed group-hover:text-white transition-colors">Deployed Auto-Fix patch to <span className="font-mono text-primary bg-primary/10 px-1 py-0.5 rounded">sys_ui_policy</span></p>
                <p className="text-[10px] text-[#71717a] font-mono mt-1">2 mins ago • incident table</p>
              </div>
            </div>

            <div className="flex gap-3 items-start group">
              <div className="mt-0.5 p-1.5 rounded bg-[#f59e0b]/10 text-[#f59e0b] border border-[#f59e0b]/20 shrink-0">
                <ShieldAlert size={12} />
              </div>
              <div>
                <p className="text-xs text-[#e4e4e7] leading-relaxed group-hover:text-white transition-colors">Collision detected in <span className="font-mono text-[#f59e0b] bg-[#f59e0b]/10 px-1 py-0.5 rounded">Sprint 43</span> update set.</p>
                <p className="text-[10px] text-[#71717a] font-mono mt-1">15 mins ago • Execution Order overlap</p>
              </div>
            </div>

            <div className="flex gap-3 items-start group">
              <div className="mt-0.5 p-1.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 shrink-0">
                <Activity size={12} />
              </div>
              <div>
                <p className="text-xs text-[#e4e4e7] leading-relaxed group-hover:text-white transition-colors">Code Scan completed. 1,402 rules indexed.</p>
                <p className="text-[10px] text-[#71717a] font-mono mt-1">1 hour ago • Target: Global Scope</p>
              </div>
            </div>

            <div className="flex gap-3 items-start group">
              <div className="mt-0.5 p-1.5 rounded bg-[#2a2a2a] text-[#a1a1aa] border border-[#3f3f46] shrink-0">
                <Server size={12} />
              </div>
              <div>
                <p className="text-xs text-[#e4e4e7] leading-relaxed group-hover:text-white transition-colors">System ping: DEV Instance connected.</p>
                <p className="text-[10px] text-[#71717a] font-mono mt-1">3 hours ago • Latency: 42ms</p>
              </div>
            </div>

          </div>
          <button className="mt-4 w-full text-xs text-[#71717a] hover:text-[#e4e4e7] transition-colors py-2 border border-dashed border-[#2a2a2a] hover:border-[#3f3f46] rounded-lg font-medium">
            View All Logs
          </button>
        </div>
      </div>

      {/* 5. Platform Diagnostics Tier */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pb-10">
        
        {/* Environment Sync */}
        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50">
          <h3 className="text-sm font-semibold text-white tracking-wide mb-1">Environment Sync</h3>
          <p className="text-[11px] text-[#71717a] font-mono mb-6">Drift analysis across deployment pipeline</p>
          
          <div className="flex items-center justify-between relative mt-2">
            <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-0.5 bg-[#2a2a2a] z-0"></div>
            
            <div className="flex flex-col items-center z-10 gap-2">
              <div className="w-10 h-10 rounded-full bg-[#0a0a0a] border border-[#3b82f6] shadow-[0_0_10px_rgba(59,130,246,0.2)] flex items-center justify-center text-[#3b82f6]">
                <Server size={16} />
              </div>
              <span className="text-[10px] font-bold tracking-widest text-[#a1a1aa]">DEV</span>
            </div>

            <div className="flex flex-col items-center z-10 gap-2">
              <div className="w-10 h-10 rounded-full bg-[#0a0a0a] border border-[#10b981] shadow-[0_0_10px_rgba(16,185,129,0.2)] flex items-center justify-center text-[#10b981]">
                <Server size={16} />
              </div>
              <span className="text-[10px] font-bold tracking-widest text-[#a1a1aa]">TEST</span>
            </div>

            <div className="flex flex-col items-center z-10 gap-2">
              <div className="w-10 h-10 rounded-full bg-[#0a0a0a] border border-[#f59e0b] shadow-[0_0_10px_rgba(245,158,11,0.2)] flex items-center justify-center text-[#f59e0b]">
                <Server size={16} />
              </div>
              <span className="text-[10px] font-bold tracking-widest text-[#a1a1aa]">PROD</span>
            </div>
          </div>
          
          <div className="mt-6 flex justify-between items-center text-xs p-3 rounded-lg bg-[#0a0a0a] border border-[#2a2a2a]">
            <span className="text-[#a1a1aa]">Code Drift Detected</span>
            <span className="font-mono text-[#f59e0b] bg-[#f59e0b]/10 px-2 py-0.5 rounded">14 files</span>
          </div>
        </div>

        {/* Top Vulnerable Tables */}
        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50">
          <h3 className="text-sm font-semibold text-white tracking-wide mb-1">Vulnerable Tables</h3>
          <p className="text-[11px] text-[#71717a] font-mono mb-6">Objects with highest active collisions</p>
          
          <div className="space-y-4">
            {topTables.length > 0 ? topTables.map((t, idx) => {
              const maxAlerts = Math.max(...topTables.map(x => x.count), 1);
              const percent = Math.round((t.count / maxAlerts) * 100);
              const colorClass = idx === 0 ? 'bg-[#ef4444]' : idx === 1 ? 'bg-[#f59e0b]' : 'bg-[#eab308]';
              const textClass = idx === 0 ? 'text-[#ef4444]' : idx === 1 ? 'text-[#f59e0b]' : 'text-[#eab308]';
              return (
                <div key={t.table}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-mono text-[#e4e4e7]">{t.table}</span>
                    <span className={`${textClass} font-semibold`}>{t.count} alerts</span>
                  </div>
                  <div className="w-full h-1.5 bg-[#2a2a2a] rounded-full overflow-hidden">
                    <div className={`h-full ${colorClass}`} style={{ width: `${percent}%` }}></div>
                  </div>
                </div>
              );
            }) : (
              <div className="text-xs text-[#71717a] font-mono mt-4">No collisions detected in history.</div>
            )}
          </div>
        </div>

        {/* Platform Quotas */}
        <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-6 flex flex-col shadow-lg shadow-black/50">
          <h3 className="text-sm font-semibold text-white tracking-wide mb-1">Platform Quotas</h3>
          <p className="text-[11px] text-[#71717a] font-mono mb-6">Live ServiceNow node telemetry</p>
          
          <div className="space-y-4 flex-1 flex flex-col justify-center">
            <div className="flex justify-between items-center p-3 rounded-lg bg-[#0a0a0a] border border-[#2a2a2a]">
              <span className="text-xs text-[#a1a1aa] flex items-center gap-2"><Database size={14} className="text-blue-400"/> DB Semaphores</span>
              <span className="text-xs font-mono font-semibold text-white">4 / 16</span>
            </div>
            <div className="flex justify-between items-center p-3 rounded-lg bg-[#0a0a0a] border border-[#2a2a2a]">
              <span className="text-xs text-[#a1a1aa] flex items-center gap-2"><Activity size={14} className="text-emerald-400"/> Active Transactions</span>
              <span className="text-xs font-mono font-semibold text-white">42ms avg</span>
            </div>
            <div className="flex justify-between items-center p-3 rounded-lg bg-[#0a0a0a] border border-[#2a2a2a]">
              <span className="text-xs text-[#a1a1aa] flex items-center gap-2"><Layers size={14} className="text-purple-400"/> API Rate Limit</span>
              <span className="text-xs font-mono font-semibold text-emerald-400">Stable</span>
            </div>
          </div>
        </div>

      </div>

    </div>
  );
}
