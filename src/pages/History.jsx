import React, { useState, useEffect } from 'react';
import { Search, PlayCircle, Clock, CheckCircle, Bug, Trash2, RefreshCw, FileCode, RotateCcw, Check, Loader2, X, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { collection, query, where, getDocs, deleteDoc, doc, addDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { useInstanceStore } from '../store/instanceStore';
import DiffViewer from '../components/DiffViewer';
import toast from 'react-hot-toast';

export default function History() {
  const [activeTab, setActiveTab] = useState('scans');
  const [scans, setScans] = useState([]);
  const [changes, setChanges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('newest');
  const [searchQuery, setSearchQuery] = useState('');

  // Rollback modal state
  const [selectedChange, setSelectedChange] = useState(null);
  const [versions, setVersions] = useState([]);
  const [versionLoading, setVersionLoading] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState(null);

  // Rollback flow states: 'idle' | 'confirm' | 'deploying' | 'success' | 'error'
  const [rollbackState, setRollbackState] = useState('idle');
  const [rollbackError, setRollbackError] = useState('');

  // Audit Logs sub-page states
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [selectedAuditLog, setSelectedAuditLog] = useState(null);

  const { config } = useInstanceStore();

  const loadHistory = async (user) => {
    if (!user) return;
    try {
      setLoading(true);

      const scanQ = query(collection(db, 'scans'), where('userId', '==', user.uid));
      const scanSnapshot = await getDocs(scanQ);
      const historyList = [];
      scanSnapshot.forEach((document) => {
        const data = document.data();
        historyList.push({
          id: document.id,
          instanceUrl: data.instanceUrl,
          targetName: data.stats?.targetName || 'Scan',
          stats: data.stats,
          conflictsCount: data.conflictsCount,
          createdAt: data.createdAt
        });
      });
      historyList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setScans(historyList);

      const changesQ = query(collection(db, 'ai_changes'), where('userId', '==', user.uid));
      const changesSnapshot = await getDocs(changesQ);
      const changesList = [];
      changesSnapshot.forEach((document) => {
        const data = document.data();
        changesList.push({
          id: document.id,
          instanceUrl: data.instanceUrl,
          tableName: data.tableName,
          recordSysId: data.recordSysId,
          recordName: data.recordName,
          originalScript: data.originalScript,
          newScript: data.newScript,
          createdAt: data.deployedAt,
          status: data.status
        });
      });
      changesList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setChanges(changesList);
    } catch (err) {
      console.warn('Failed to load history from Firestore', err);
    } finally {
      setLoading(false);
    }
  };

  const loadAuditLogs = async () => {
    if (!config) return;
    setAuditLoading(true);
    try {
      const res = await fetch('/api/analysis/sys-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: config.url,
          username: config.username,
          password: config.password,
          limit: 100
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch audit logs');
      setAuditLogs(data.logs || []);
    } catch (err) {
      console.error(err);
      toast.error(err.message);
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        loadHistory(user);
      } else {
        setScans([]);
        setChanges([]);
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (activeTab === 'audit' && config) {
      loadAuditLogs();
    }
  }, [activeTab, config]);

  const handleClearScans = async () => {
    if (window.confirm('Are you sure you want to delete all past diagnostic scans?')) {
      try {
        setLoading(true);
        const user = auth.currentUser;
        if (!user) return;
        const q = query(collection(db, 'scans'), where('userId', '==', user.uid));
        const snap = await getDocs(q);
        await Promise.all(snap.docs.map(d => deleteDoc(doc(db, 'scans', d.id))));
        setScans([]);
        toast.success('Scan history cleared.');
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleDeleteChange = async (changeId) => {
    if (window.confirm('Delete this log entry? (This does not revert code in ServiceNow)')) {
      try {
        await deleteDoc(doc(db, 'ai_changes', changeId));
        setChanges(prev => prev.filter(c => c.id !== changeId));
        toast.success('Log entry deleted.');
      } catch (err) {
        console.error(err);
        toast.error('Failed to delete log entry.');
      }
    }
  };

  const fetchVersionHistory = async (change) => {
    if (!config) {
      toast.error('ServiceNow instance is not connected. Please connect first.');
      return;
    }
    setVersionLoading(true);
    setVersions([]);
    setSelectedVersion(null);
    setRollbackState('idle');
    setRollbackError('');
    try {
      const res = await fetch('/api/analysis/version-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: config.url,
          username: config.username,
          password: config.password,
          targetTable: change.tableName,
          sysId: change.recordSysId
        })
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Failed to fetch version history');
      const versionList = resData.versions || [];
      setVersions(versionList);
      // Default-select the first non-current version so the button starts enabled
      const firstHistorical = versionList.find(v => !v.isCurrent);
      setSelectedVersion(firstHistorical || versionList[0] || null);
    } catch (err) {
      console.error(err);
      toast.error(err.message);
    } finally {
      setVersionLoading(false);
    }
  };

  const handleOpenRollback = (change) => {
    setSelectedChange(change);
    setRollbackState('idle');
    setRollbackError('');
    fetchVersionHistory(change);
  };

  const handleCloseRollback = () => {
    setSelectedChange(null);
    setVersions([]);
    setSelectedVersion(null);
    setRollbackState('idle');
    setRollbackError('');
  };

  // Step 1: user clicks "Rollback to this Version" → enters confirm mode
  const handleRequestConfirm = () => {
    setRollbackState('confirm');
  };

  // Step 2: user clicks "Cancel" in confirm mode → back to idle
  const handleCancelConfirm = () => {
    setRollbackState('idle');
  };

  // Step 3: user confirms → execute rollback
  const handleConfirmRollback = async () => {
    if (!config || !selectedChange || !selectedVersion) return;

    setRollbackState('deploying');
    setRollbackError('');

    try {
      const isUiPolicy = selectedChange.tableName === 'sys_ui_policy';

      const updateFields = isUiPolicy
        ? { script_true: selectedVersion.scriptTrue || '', script_false: selectedVersion.scriptFalse || '' }
        : { script: selectedVersion.script || '' };

      const res = await fetch('/api/analysis/deploy-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: config.url,
          username: config.username,
          password: config.password,
          targetTable: selectedChange.tableName,
          sysId: selectedChange.recordSysId,
          updateFields,
          skipSyntaxCheck: true  // historical scripts may use Rhino patterns not accepted by vm.Script
        })
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Rollback deployment failed');

      // Log the rollback to Firestore audit trail
      const user = auth.currentUser;
      if (user) {
        const targetScript = isUiPolicy
          ? (selectedVersion.scriptTrue || selectedVersion.scriptFalse || '')
          : (selectedVersion.script || '');
        try {
          await addDoc(collection(db, 'ai_changes'), {
            userId: user.uid,
            instanceUrl: config.url,
            tableName: selectedChange.tableName,
            recordSysId: selectedChange.recordSysId,
            recordName: selectedChange.recordName + ' (Rolled Back)',
            originalScript: selectedChange.newScript || '',
            newScript: targetScript,
            deployedAt: new Date().toISOString(),
            status: 'success'
          });
        } catch (dbErr) {
          console.warn('Failed to log rollback to Firestore:', dbErr);
        }
        loadHistory(user);
      }

      // Refresh version list to reflect new "current"
      fetchVersionHistory(selectedChange);
      setRollbackState('success');
    } catch (err) {
      console.error(err);
      setRollbackError(err.message);
      setRollbackState('error');
    }
  };

  const sortedScans = React.useMemo(() => {
    return [...scans].sort((a, b) => {
      if (sortBy === 'newest') return new Date(b.createdAt) - new Date(a.createdAt);
      if (sortBy === 'oldest') return new Date(a.createdAt) - new Date(b.createdAt);
      if (sortBy === 'conflicts-high') return b.conflictsCount - a.conflictsCount;
      if (sortBy === 'conflicts-low') return a.conflictsCount - b.conflictsCount;
      return 0;
    });
  }, [scans, sortBy]);

  const filteredScans = React.useMemo(() => {
    return sortedScans.filter(scan => {
      return String(scan.instanceUrl || '').toLowerCase().includes(searchQuery.toLowerCase())
        || String(scan.targetName || '').toLowerCase().includes(searchQuery.toLowerCase());
    });
  }, [sortedScans, searchQuery]);

  const sortedChanges = React.useMemo(() => {
    return [...changes].sort((a, b) => {
      if (sortBy === 'newest') return new Date(b.createdAt) - new Date(a.createdAt);
      if (sortBy === 'oldest') return new Date(a.createdAt) - new Date(b.createdAt);
      return 0;
    });
  }, [changes, sortBy]);

  const filteredChanges = React.useMemo(() => {
    return sortedChanges.filter(c => {
      return String(c.instanceUrl || '').toLowerCase().includes(searchQuery.toLowerCase())
        || String(c.recordName || '').toLowerCase().includes(searchQuery.toLowerCase())
        || String(c.tableName || '').toLowerCase().includes(searchQuery.toLowerCase());
    });
  }, [sortedChanges, searchQuery]);

  const filteredAuditLogs = React.useMemo(() => {
    return auditLogs.filter(log => {
      const q = searchQuery.toLowerCase();
      return String(log.tableName || '').toLowerCase().includes(q)
        || String(log.createdBy || '').toLowerCase().includes(q)
        || String(log.fieldName || '').toLowerCase().includes(q)
        || String(log.documentKey || '').toLowerCase().includes(q)
        || String(log.oldValue || '').toLowerCase().includes(q)
        || String(log.newValue || '').toLowerCase().includes(q);
    });
  }, [auditLogs, searchQuery]);

  // Script values for DiffViewer: left = selected historical version, right = current deployed
  const currentVersion = versions.find(v => v.isCurrent);
  const isUiPolicyModal = selectedChange?.tableName === 'sys_ui_policy';

  const currentScript = currentVersion
    ? (isUiPolicyModal ? (currentVersion.scriptTrue || currentVersion.scriptFalse) : currentVersion.script)
    : (selectedChange?.newScript || '');

  const selectedVersionScript = selectedVersion
    ? (isUiPolicyModal ? (selectedVersion.scriptTrue || selectedVersion.scriptFalse) : selectedVersion.script)
    : '';

  const isSelectedCurrent = selectedVersion?.isCurrent === true;
  const canRollback = selectedVersion && !isSelectedCurrent;

  return (
    <div className="flex flex-col h-full relative">
      {/* Page Header */}
      <header className="px-4 md:px-8 py-4 md:py-6 mb-4 mt-2 flex flex-col md:flex-row md:items-center md:justify-between gap-4 sticky top-0 z-10 glass-card backdrop-blur-md">
        <div>
          <h2 className="text-2xl md:text-3xl font-light tracking-tight text-text-h">Audits & Deployments</h2>
          <p className="text-[10px] md:text-[11px] text-text-3 uppercase tracking-[0.15em] font-medium mt-1 md:mt-2">Scan records & code remediations</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 justify-end w-full md:w-auto border-t md:border-t-0 border-glass-border/30 pt-3 md:pt-0">
          <div className="clay-input flex p-0.5 rounded-lg text-xs shrink-0">
            <button
              onClick={() => setActiveTab('scans')}
              className={`px-4 py-2 rounded transition-all cursor-pointer font-bold ${activeTab === 'scans' ? 'bg-primary text-white shadow' : 'text-text-3 hover:text-white'}`}
            >
              Scan Audits
            </button>
            <button
              onClick={() => setActiveTab('changes')}
              className={`px-4 py-2 rounded transition-all cursor-pointer font-bold ${activeTab === 'changes' ? 'bg-primary text-white shadow' : 'text-text-3 hover:text-white'}`}
            >
              AI Code Changes
            </button>
            <button
              onClick={() => setActiveTab('audit')}
              className={`px-4 py-2 rounded transition-all cursor-pointer font-bold ${activeTab === 'audit' ? 'bg-primary text-white shadow' : 'text-text-3 hover:text-white'}`}
            >
              Instance Audit Trail
            </button>
          </div>

          {!loading && (
            (activeTab === 'scans' && scans.length > 0) || 
            (activeTab === 'changes' && changes.length > 0) || 
            (activeTab === 'audit' && auditLogs.length > 0)
          ) && (
            <>
              <div className="relative flex items-center clay-input px-3 py-2 text-text-1 text-xs w-full sm:w-[220px]">
                <Search size={14} className="text-text-3 mr-2 shrink-0" />
                <input
                  type="text"
                  placeholder={
                    activeTab === 'scans' 
                      ? "Search scans..." 
                      : activeTab === 'changes' 
                        ? "Search components..." 
                        : "Search audit logs..."
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="bg-transparent border-none outline-none w-full text-text-1 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase tracking-widest text-text-3 font-semibold">Sort</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="text-xs clay-input px-3 py-2 text-text-1 focus:outline-none cursor-pointer"
                >
                  <option value="newest" className="bg-[#05050a] text-text-1">Date (Newest)</option>
                  <option value="oldest" className="bg-[#05050a] text-text-1">Date (Oldest)</option>
                  {activeTab === 'scans' && (
                    <>
                      <option value="conflicts-high" className="bg-[#05050a] text-text-1">Findings (Highest First)</option>
                      <option value="conflicts-low" className="bg-[#05050a] text-text-1">Findings (Lowest First)</option>
                    </>
                  )}
                </select>
              </div>
              {activeTab === 'scans' && (
                <button
                  onClick={handleClearScans}
                  className="flex items-center gap-1.5 px-3 py-2 text-danger hover:bg-danger-bg rounded-xl border border-transparent hover:border-danger/30 text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <Trash2 size={13} /> Clear Logs
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-auto px-4 md:px-8 pb-8">
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <div className="animate-pulse text-text-3 font-mono text-xs tracking-widest uppercase">Loading history...</div>
          </div>
        ) : activeTab === 'scans' ? (
          scans.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center clay-card p-6 shadow-glow-primary">
              <Search size={40} className="text-text-3 mb-4 opacity-50" />
              <h3 className="text-lg font-light text-text-h mb-2">No Past Scans</h3>
              <p className="text-sm text-text-2 max-w-sm mb-6 font-light">You haven't run any diagnostic scans yet.</p>
              <Link to="/app/scan" className="clay-btn clay-btn-primary px-6 py-3 text-sm inline-flex items-center gap-2 cursor-pointer">
                <PlayCircle size={18} /> Start a Scan
              </Link>
            </div>
          ) : filteredScans.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center border border-dashed border-glass-border rounded-[24px] glass bg-black/[0.02]">
              <Search size={32} className="text-text-3 mb-4 opacity-40" />
              <h3 className="text-base font-light text-text-h mb-1">No Matching Scans</h3>
              <p className="text-xs text-text-2 max-w-sm font-light">No log entries matched your filter queries.</p>
            </div>
          ) : (
            <div className="space-y-4 animate-fade-in">
              {filteredScans.map(scan => (
                <div key={scan.id} className={`clay-card p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${scan.conflictsCount > 0 ? 'shadow-glow-danger' : 'shadow-glow-success'}`}>
                  <div className="flex items-start md:items-center gap-4 md:gap-6 flex-1 min-w-0">
                    <div className={`w-10 md:w-12 h-10 md:h-12 rounded-xl flex items-center justify-center border shadow-inner shrink-0 ${scan.conflictsCount > 0 ? 'bg-danger-bg text-danger border-[rgba(239,68,68,0.2)]' : 'bg-success-bg text-success border-[rgba(16,185,129,0.2)]'}`}>
                      {scan.conflictsCount > 0 ? <Bug size={20} className="md:w-6 md:h-6" /> : <CheckCircle size={20} className="md:w-6 md:h-6" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-base md:text-lg font-medium text-text-h mb-1 truncate max-w-full">{scan.instanceUrl || 'ServiceNow Instance'}</h4>
                      <div className="flex flex-wrap items-center gap-2 md:gap-4 text-[10px] md:text-[11px] font-mono text-text-3">
                        <span className="flex items-center gap-1.5"><Clock size={12} /> {scan.createdAt ? new Date(scan.createdAt).toLocaleString() : 'Just now'}</span>
                        <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-black/30 border border-glass-border uppercase font-semibold text-text-2">{scan.targetName || 'Scan'}</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-black/30 border border-glass-border">{scan.stats?.businessRules || 0} BR</span>
                          <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-black/30 border border-glass-border">{scan.stats?.clientScripts || 0} CS</span>
                          <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-black/30 border border-glass-border">{scan.stats?.uiPolicies || 0} UI</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-row sm:flex-col items-center sm:items-end justify-between sm:justify-center border-t sm:border-t-0 border-glass-border/20 pt-3 sm:pt-0">
                    <span className="sm:hidden text-[10px] uppercase font-bold text-text-3 tracking-widest">Total Findings</span>
                    <div className="flex flex-col sm:items-end">
                      <div className="text-xl md:text-2xl font-light font-mono text-text-1 leading-tight">{scan.conflictsCount}</div>
                      <div className="hidden sm:block text-[10px] uppercase font-bold text-text-3 tracking-widest mt-1">Findings</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : activeTab === 'changes' ? (
          changes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center clay-card p-6 shadow-glow-primary">
              <FileCode size={40} className="text-text-3 mb-4 opacity-50" />
              <h3 className="text-lg font-light text-text-h mb-2">No AI Code Changes</h3>
              <p className="text-sm text-text-2 max-w-sm mb-6 font-light">You haven't applied any AI code fixes yet.</p>
              <Link to="/app/scan" className="clay-btn clay-btn-primary px-6 py-3 text-sm inline-flex items-center gap-2 cursor-pointer">
                <PlayCircle size={18} /> Go to Diagnostic Scan
              </Link>
            </div>
          ) : filteredChanges.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center border border-dashed border-glass-border rounded-[24px] glass bg-black/[0.02]">
              <Search size={32} className="text-text-3 mb-4 opacity-40" />
              <h3 className="text-base font-light text-text-h mb-1">No Matching Deployments</h3>
              <p className="text-xs text-text-2 max-w-sm font-light">No change entries matched your query.</p>
            </div>
          ) : (
            <div className="space-y-4 animate-fade-in">
              {filteredChanges.map(change => (
                <div key={change.id} className="clay-card p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-glass-border/30 hover:border-primary/30 transition-all">
                  <div className="flex items-start md:items-center gap-4 md:gap-6 flex-1 min-w-0">
                    <div className="w-10 md:w-12 h-10 md:h-12 rounded-xl bg-success/10 border border-success/20 text-success flex items-center justify-center shrink-0">
                      <FileCode size={20} className="md:w-6 md:h-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        <h4 className="text-base md:text-lg font-medium text-text-h truncate">{change.recordName}</h4>
                        <span className="text-[9px] font-mono uppercase bg-white/5 border border-glass-border px-2 py-0.5 rounded text-text-2">{change.tableName}</span>
                        {change.recordName.includes('(Rolled Back)') && (
                          <span className="text-[9px] font-bold uppercase bg-warning/20 border border-warning/30 text-warning px-2 py-0.5 rounded-full flex items-center gap-1">
                            <RotateCcw size={10} /> Rollback Log
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 md:gap-4 text-[10px] md:text-[11px] font-mono text-text-3">
                        <span className="flex items-center gap-1.5"><Clock size={12} /> {new Date(change.createdAt).toLocaleString()}</span>
                        <span className="text-text-2 truncate max-w-[200px] md:max-w-[300px]">{change.instanceUrl}</span>
                        <span className="text-text-3 font-mono">sys_id: {change.recordSysId}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-row sm:flex-row items-center gap-2 justify-end border-t sm:border-t-0 border-glass-border/20 pt-3 sm:pt-0 shrink-0">
                    <button
                      onClick={() => handleOpenRollback(change)}
                      className="clay-btn clay-btn-primary px-4 py-2.5 text-xs text-white flex items-center gap-1.5 font-bold uppercase tracking-wider cursor-pointer"
                    >
                      <RotateCcw size={13} /> Versions & Rollback
                    </button>
                    <button
                      onClick={() => handleDeleteChange(change.id)}
                      className="p-2 text-danger hover:bg-danger-bg rounded-lg border border-transparent hover:border-danger/30 cursor-pointer"
                      title="Delete log entry"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          // Audit Trail Tab
          !config ? (
            <div className="flex flex-col items-center justify-center h-64 text-center clay-card p-6 shadow-glow-primary">
              <AlertTriangle size={40} className="text-warning mb-4 animate-pulse" />
              <h3 className="text-lg font-light text-text-h mb-2">ServiceNow Instance Not Connected</h3>
              <p className="text-sm text-text-2 max-w-sm mb-6 font-light">
                Please connect your ServiceNow instance under settings to pull active audit logs.
              </p>
              <Link to="/app/connect" className="clay-btn clay-btn-primary px-6 py-3 text-sm inline-flex items-center gap-2 cursor-pointer">
                <PlayCircle size={18} /> Connect Now
              </Link>
            </div>
          ) : auditLoading ? (
            <div className="flex items-center justify-center h-64">
              <div className="flex flex-col items-center gap-3">
                <Loader2 size={24} className="animate-spin text-primary" />
                <div className="text-text-3 font-mono text-xs tracking-widest uppercase">Fetching audit logs...</div>
              </div>
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center clay-card p-6 shadow-glow-primary">
              <Clock size={40} className="text-text-3 mb-4 opacity-50" />
              <h3 className="text-lg font-light text-text-h mb-2">No Instance Audit Logs Found</h3>
              <p className="text-sm text-text-2 max-w-sm font-light">
                We couldn't retrieve any recent log entries from the <code>sys_audit</code> table.
              </p>
            </div>
          ) : filteredAuditLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center border border-dashed border-glass-border rounded-[24px] glass bg-black/[0.02]">
              <Search size={32} className="text-text-3 mb-4 opacity-40" />
              <h3 className="text-base font-light text-text-h mb-1">No Matching Audit Entries</h3>
              <p className="text-xs text-text-2 max-w-sm font-light">No log entries matched your filter queries.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[24px] border border-glass-border/30 bg-black/25 shadow-glow-primary/5">
              <table className="w-full text-left border-collapse text-xs font-light">
                <thead>
                  <tr className="border-b border-glass-border bg-white/[0.02] text-text-3 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="px-6 py-4">Time</th>
                    <th className="px-6 py-4">Actor</th>
                    <th className="px-6 py-4">Target Component</th>
                    <th className="px-6 py-4">Field</th>
                    <th className="px-6 py-4">Changes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-glass-border/20 text-text-2">
                  {filteredAuditLogs.map((log) => {
                    const isScriptField = ['script', 'script_true', 'script_false'].includes(log.fieldName);
                    return (
                      <tr key={log.sysId} className="hover:bg-white/[0.01] transition-colors">
                        {/* Time Column */}
                        <td className="px-6 py-4 font-mono text-[11px] whitespace-nowrap text-text-2">
                          {new Date(log.createdOn).toLocaleString()}
                        </td>
                        
                        {/* Actor Column */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="px-2.5 py-1 rounded-full bg-white/5 border border-glass-border text-white font-medium font-mono text-[10px]">
                            {log.createdBy || 'System'}
                          </span>
                        </td>
                        
                        {/* Target Component Column */}
                        <td className="px-6 py-4 max-w-[220px]">
                          <div className="flex flex-col gap-1 min-w-0">
                            <span className="text-[10px] font-mono uppercase bg-primary/10 border border-primary/20 text-primary px-2 py-0.5 rounded self-start">
                              {log.tableName}
                            </span>
                            <span className="text-[10px] font-mono text-text-3 truncate block" title={log.documentKey}>
                              sys_id: {log.documentKey}
                            </span>
                          </div>
                        </td>
                        
                        {/* Field Column */}
                        <td className="px-6 py-4 font-mono text-white whitespace-nowrap">
                          {log.fieldName}
                        </td>
                        
                        {/* Changes Column */}
                        <td className="px-6 py-4">
                          {isScriptField ? (
                            <button
                              onClick={() => setSelectedAuditLog(log)}
                              className="clay-btn clay-btn-primary px-3 py-1.5 text-[10px] text-white flex items-center gap-1.5 font-bold uppercase tracking-wider cursor-pointer"
                            >
                              <FileCode size={12} /> Compare Scripts
                            </button>
                          ) : (
                            <div className="flex flex-col gap-1 font-mono text-[11px] max-w-[250px] md:max-w-[400px]">
                              {log.oldValue ? (
                                <span className="text-danger/90 bg-danger/5 px-2 py-0.5 rounded border border-danger/10 truncate block" title={log.oldValue}>
                                  - {log.oldValue}
                                </span>
                              ) : (
                                <span className="text-text-3 italic px-2 py-0.5 block opacity-40">(empty)</span>
                              )}
                              {log.newValue ? (
                                <span className="text-success bg-success/5 px-2 py-0.5 rounded border border-success/10 truncate block" title={log.newValue}>
                                  + {log.newValue}
                                </span>
                              ) : (
                                <span className="text-text-3 italic px-2 py-0.5 block opacity-40">(empty)</span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* ── Rollback Modal ── */}
      {selectedChange && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div 
            className="clay-card border-glass-border shadow-2xl w-full max-w-4xl flex flex-col overflow-hidden"
            style={{ height: '60vh', minHeight: '380px', maxHeight: '520px' }}
          >

            {/* Modal Header */}
            <div className="p-4 md:p-5 bg-white/5 border-b border-glass-border flex justify-between items-center gap-4 shrink-0">
              <div className="min-w-0">
                <h3 className="text-lg md:text-xl font-bold text-white flex items-center gap-2">
                  <RotateCcw size={18} className="text-primary shrink-0" /> Version History &amp; Rollback
                </h3>
                <p className="text-xs text-text-3 mt-0.5 font-mono flex flex-wrap items-center gap-x-1.5 gap-y-0.5 break-all">
                  <span className="text-white font-bold">{selectedChange.recordName}</span>
                  <span className="text-glass-border">·</span>
                  <span className="text-primary font-bold">{selectedChange.tableName}</span>
                  <span className="text-glass-border">·</span>
                  <span className="text-text-2">sys_id: {selectedChange.recordSysId}</span>
                </p>
              </div>
              <button
                onClick={handleCloseRollback}
                className="p-1.5 rounded-lg text-text-3 hover:text-white bg-white/5 border border-glass-border cursor-pointer hover:bg-white/10 shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">

              {/* Left: Version List */}
              <div className="w-full md:w-72 h-48 md:h-full border-b md:border-b-0 md:border-r border-glass-border flex flex-col shrink-0">
                <div className="p-3 border-b border-glass-border/50 flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest">Versions from ServiceNow</span>
                  <button
                    onClick={() => fetchVersionHistory(selectedChange)}
                    disabled={versionLoading}
                    className="p-1 hover:text-white text-text-3 cursor-pointer"
                    title="Refresh"
                  >
                    <RefreshCw size={12} className={versionLoading ? "animate-spin" : ""} />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {versionLoading ? (
                    <div className="flex flex-col items-center justify-center py-10 text-text-3 text-xs gap-3">
                      <Loader2 size={22} className="animate-spin text-primary" />
                      <span>Pulling versions from ServiceNow...</span>
                    </div>
                  ) : versions.length === 0 ? (
                    <div className="text-center py-8 text-text-3 font-light text-xs border border-dashed border-glass-border rounded-xl p-4">
                      No version records found in <code>sys_update_version</code> for this component. The record may not have been saved to an Update Set.
                    </div>
                  ) : (
                    versions.map((version) => {
                      const isSelected = selectedVersion?.sysId === version.sysId;
                      return (
                        <div
                          key={version.sysId}
                          onClick={() => { setSelectedVersion(version); setRollbackState('idle'); }}
                          className={`p-3 rounded-xl border transition-all cursor-pointer ${isSelected
                            ? 'bg-primary/10 border-primary shadow-[0_0_10px_rgba(139,92,246,0.2)]'
                            : 'bg-black/25 border-glass-border/30 hover:border-glass-border/70 hover:bg-black/40'
                            }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className={`text-[9px] uppercase font-bold px-2 py-0.5 rounded-full ${version.isCurrent ? 'bg-success/20 text-success' : 'bg-white/5 text-text-3'
                              }`}>
                              {version.isCurrent ? 'Currently Deployed' : 'Historical'}
                            </span>
                            {!version.hasScript && (
                              <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded-full bg-warning/10 text-warning">No Script</span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-text-2 mt-1.5">
                            {new Date(version.createdOn).toLocaleString()}
                          </div>
                          <div className="text-[10px] text-text-3 truncate mt-0.5">
                            By: <span className="text-white font-mono">{version.createdBy || 'System'}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: Diff Viewer */}
              <div className="flex-1 overflow-hidden bg-[#050509] flex flex-col min-h-0">
                {versionLoading ? (
                  <div className="flex-1 flex items-center justify-center text-text-3 text-sm">Loading...</div>
                ) : !selectedVersion ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-text-3 text-center p-6">
                    <FileCode size={32} className="opacity-30 mb-3" />
                    <span className="text-sm">Select a version on the left</span>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    {/* Diff Header */}
                    <div className="px-4 py-2.5 border-b border-glass-border bg-white/[0.03] flex items-center justify-between gap-2 shrink-0">
                      <div>
                        <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                          <RotateCcw size={12} className="text-primary shrink-0" />
                          Preview: Selected vs. Currently Deployed
                        </h4>
                        <p className="text-[10px] text-text-3 mt-0.5">
                          Left = version you selected · Right = what is live on ServiceNow now
                        </p>
                      </div>
                      {!selectedVersion.hasScript && (
                        <span className="text-[10px] bg-warning/10 border border-warning/30 text-warning px-2.5 py-1 rounded font-bold shrink-0">
                          ⚠ No extractable script in this version
                        </span>
                      )}
                    </div>
                    {/* Diff Body */}
                    <div className="flex-1 min-h-0 p-3 overflow-hidden">
                      <DiffViewer oldCode={selectedVersionScript} newCode={currentScript} fullHeight={true} />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="shrink-0 border-t border-glass-border">

              {/* SUCCESS banner */}
              {rollbackState === 'success' && (
                <div className="bg-success/10 border-b border-success/20 px-5 py-3 flex items-center gap-3 animate-fade-in">
                  <div className="w-8 h-8 rounded-full bg-success/20 border border-success/40 flex items-center justify-center shrink-0">
                    <ShieldCheck size={16} className="text-success" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-success">Rollback committed successfully!</p>
                    <p className="text-[11px] text-success/70 mt-0.5 break-all">
                      The ServiceNow script on <span className="font-mono font-bold">{selectedChange.tableName}/{selectedChange.recordSysId}</span> has been reverted to the version from {selectedVersion && new Date(selectedVersion.createdOn).toLocaleString()}.
                    </p>
                  </div>
                  <button onClick={() => setRollbackState('idle')} className="p-1 text-success/60 hover:text-success cursor-pointer shrink-0"><X size={14} /></button>
                </div>
              )}

              {/* ERROR banner */}
              {rollbackState === 'error' && (
                <div className="bg-danger/10 border-b border-danger/20 px-5 py-3 flex items-center gap-3 animate-fade-in">
                  <AlertTriangle size={16} className="text-danger shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-danger">Rollback failed</p>
                    <p className="text-[11px] text-danger/70 mt-0.5 font-mono break-all">{rollbackError}</p>
                  </div>
                  <button onClick={() => setRollbackState('idle')} className="p-1 text-danger/60 hover:text-danger cursor-pointer shrink-0"><X size={14} /></button>
                </div>
              )}

              {/* CONFIRM prompt */}
              {rollbackState === 'confirm' && (
                <div className="bg-warning/5 border-b border-warning/20 px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 animate-fade-in">
                  <div className="flex items-start gap-3 flex-1">
                    <AlertTriangle size={18} className="text-warning shrink-0 mt-0.5" />
                    <p className="text-xs text-warning font-medium">
                      This will overwrite the live script on ServiceNow with the version from <span className="font-bold">{selectedVersion && new Date(selectedVersion.createdOn).toLocaleString()}</span>. This cannot be automatically undone. Are you sure?
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2 shrink-0">
                    <button
                      onClick={handleCancelConfirm}
                      className="clay-btn px-3 py-1.5 text-xs border border-glass-border text-text-2 cursor-pointer hover:bg-white/10"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleConfirmRollback}
                      className="clay-btn clay-btn-primary px-4 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw size={12} /> Yes, Rollback Now
                    </button>
                  </div>
                </div>
              )}

              {/* DEPLOYING state */}
              {rollbackState === 'deploying' && (
                <div className="bg-primary/5 border-b border-primary/20 px-5 py-3 flex items-center gap-3 animate-fade-in">
                  <Loader2 size={16} className="animate-spin text-primary shrink-0" />
                  <p className="text-xs text-primary font-medium">Deploying rollback to ServiceNow... please wait.</p>
                </div>
              )}

              {/* Footer Buttons */}
              <div className="px-5 py-4 flex flex-wrap justify-between items-center gap-3 bg-white/[0.02]">
                <button
                  onClick={handleCloseRollback}
                  className="clay-btn px-4 py-2 text-xs font-bold uppercase tracking-wider text-text-2 border border-glass-border cursor-pointer hover:bg-white/10"
                >
                  {rollbackState === 'success' ? 'Done' : 'Close'}
                </button>

                {selectedVersion && rollbackState !== 'confirm' && rollbackState !== 'deploying' && (
                  <div className="flex flex-wrap items-center gap-3 justify-end">
                    {!canRollback && (
                      <span className="text-[10px] text-text-3 font-medium italic">
                        {isSelectedCurrent ? 'This is the currently deployed version.' : 'No script data available for this version.'}
                      </span>
                    )}
                    <button
                      onClick={handleRequestConfirm}
                      disabled={!canRollback}
                      className={`clay-btn px-5 py-2.5 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all ${canRollback
                        ? 'clay-btn-primary text-white cursor-pointer'
                        : 'bg-white/5 text-text-3 border-transparent cursor-not-allowed opacity-50'
                        }`}
                    >
                      {rollbackState === 'success' ? <Check size={13} /> : <RotateCcw size={13} />}
                      {rollbackState === 'success' ? 'Rolled Back' : 'Rollback to this Version'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Audit Log Diff Modal ── */}
      {selectedAuditLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div 
            className="clay-card border-glass-border shadow-2xl w-full max-w-4xl flex flex-col overflow-hidden"
            style={{ height: '60vh', minHeight: '380px', maxHeight: '520px' }}
          >
            {/* Modal Header */}
            <div className="p-4 md:p-5 bg-white/5 border-b border-glass-border flex justify-between items-center gap-4 shrink-0">
              <div className="min-w-0">
                <h3 className="text-lg md:text-xl font-bold text-white flex items-center gap-2">
                  <FileCode size={18} className="text-primary shrink-0" /> Audit Log: Script Changes
                </h3>
                <p className="text-xs text-text-3 mt-0.5 font-mono flex flex-wrap items-center gap-x-1.5 gap-y-0.5 break-all">
                  <span className="text-white font-bold">{selectedAuditLog.tableName}</span>
                  <span className="text-glass-border">·</span>
                  <span className="text-primary font-bold">{selectedAuditLog.fieldName}</span>
                  <span className="text-glass-border">·</span>
                  <span className="text-text-2">sys_id: {selectedAuditLog.documentKey}</span>
                </p>
              </div>
              <button
                onClick={() => setSelectedAuditLog(null)}
                className="p-1.5 rounded-lg text-text-3 hover:text-white bg-white/5 border border-glass-border cursor-pointer hover:bg-white/10 shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 bg-[#050509] p-3 overflow-hidden">
              <DiffViewer oldCode={selectedAuditLog.oldValue || ''} newCode={selectedAuditLog.newValue || ''} fullHeight={true} />
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-4 flex justify-between items-center bg-white/[0.02] shrink-0 border-t border-glass-border">
              <span className="text-[10px] text-text-3 font-mono">
                Changed by: <span className="text-white font-bold">{selectedAuditLog.createdBy || 'System'}</span> on {new Date(selectedAuditLog.createdOn).toLocaleString()}
              </span>
              <button
                onClick={() => setSelectedAuditLog(null)}
                className="clay-btn px-4 py-2 text-xs font-bold uppercase tracking-wider text-text-2 border border-glass-border cursor-pointer hover:bg-white/10"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
