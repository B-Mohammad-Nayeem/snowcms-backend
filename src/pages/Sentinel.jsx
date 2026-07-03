import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AlertTriangle, AlertCircle, Fingerprint, BugIcon, PlayCircle, Loader2, BrainCircuit, ShieldAlert, Wrench, FileCode2, CheckCircle, Download, Copy, X, Activity, Sparkles, RefreshCw, Network, Lock, FileCode, Layers, Search } from 'lucide-react';
import { getSideBySideDiff, getDiff } from '../lib/diff';
import Markdown from '../components/Markdown';
import TypewriterText from '../components/TypewriterText';
import CopyButton from '../components/CopyButton';
import DiffViewer from '../components/DiffViewer';
import SandboxEditor from '../components/SandboxEditor';
import ProductTour from '../components/ProductTour';
import CopilotSidebar from '../components/CopilotSidebar';
import { collection, addDoc, doc, getDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { useScanStore } from '../store/scanStore';
import { useInstanceStore } from '../store/instanceStore';
import { useScanEngine } from '../hooks/useScanEngine';

// cleanJsonPayload removed — AI calls now go through the backend proxy

export default function Scanner({ defaultView = 'runner' }) {
  const navigate = useNavigate();


  const {
    data, setData,
    error, setError,
    loading, setLoading,
    scanStep, setScanStep,
    targetType, setTargetType,
    targetId, setTargetId,
    logs, addLog,
    aiProbeData, setAiProbeData,
    aiProbeError, setAiProbeError,
    isDeploying, executeDeploy,
    resetScan
  } = useScanStore();

  const { config, isConnected, apps, updateSets, setMetadata } = useInstanceStore();

  const [userTier, setUserTier] = useState('free');

  useEffect(() => {
    const fetchUserTier = async () => {
      try {
        const user = auth.currentUser;
        if (user) {
          const docRef = doc(db, 'users', user.uid);
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            setUserTier(snap.data().tier || 'free');
          }
        }
      } catch (e) {
        // Silently default to 'free' on error
      }
    };
    fetchUserTier();
  }, []);
  const [aiProvider, setAiProvider] = useState('gemini');
  const [searchTerm, setSearchTerm] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedConflicts, setSelectedConflicts] = useState(new Set());
  const [ignoredConflicts, setIgnoredConflicts] = useState(new Set());

  const [probeLoading, setProbeLoading] = useState(false);
  const [probeStep, setProbeStep] = useState(0);
  const [fixLoading, setFixLoading] = useState(false);
  const [fixStep, setFixStep] = useState(0);
  const [activeAITab, setActiveAITab] = useState('probe'); // 'probe' or 'remediation'
  const [aiResult, setAiResult] = useState('');
  const [agentTranscript, setAgentTranscript] = useState([]);
  const [selectedTable, setSelectedTable] = useState('');
  const [conflictFixes, setConflictFixes] = useState({});
  const [conflictSortBy, setConflictSortBy] = useState('severity-high');
  const [deployingItems, setDeployingItems] = useState({});
  const [deployingConflictIndex, setDeployingConflictIndex] = useState(null);
  const [isBulkFix, setIsBulkFix] = useState(false);
  // Enterprise Features State
  const [securityScanData, setSecurityScanData] = useState(null);
  const [securityScanLoading, setSecurityScanLoading] = useState(false);
  const [atfData, setAtfData] = useState({});
  const [atfLoading, setAtfLoading] = useState({});
  const [atfRunning, setAtfRunning] = useState({});
  const [atfRunResults, setAtfRunResults] = useState({});

  // Memoize all scanned components once to prevent O(N^2) recreation and find operations on every render cycle
  const allComponents = useMemo(() => {
    if (!data) return [];
    return [
      ...(data.businessRules || []),
      ...(data.clientScripts || []),
      ...(data.uiPolicies || []),
      ...(data.scriptIncludes || []),
      ...(data.uiPolicyActions || []),
      ...(data.flows || []),
      ...(data.workflows || []),
      ...(data.dataPolicies || []),
      ...(data.uiActions || []),
      ...(data.transformMaps || [])
    ];
  }, [data]);

  const componentMap = useMemo(() => {
    const map = {};
    allComponents.forEach(c => {
      if (c.sys_id) map[c.sys_id] = c;
    });
    return map;
  }, [allComponents]);


  // Terminal logs, view toggles, and helper functions
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [viewModes, setViewModes] = useState({});

  // UI/UX Phase 2 States
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isCopilotOpen, setIsCopilotOpen] = useState(false);
  const [copilotContext, setCopilotContext] = useState(null);
  const [resultTab, setResultTab] = useState('conflicts'); // 'conflicts' or 'dependencies'

  useEffect(() => {
    // Show product tour automatically on first mount if not completed
    const completed = localStorage.getItem('snow_tour_completed');
    if (!completed) {
      const timer = setTimeout(() => {
        setIsTourOpen(true);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    if (defaultView === 'results') {
      setResultTab('conflicts');
    }
  }, [defaultView]);

  // Metadata dropdowns
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploadedFile, setUploadedFile] = useState(null);

  const [metaLoading, setMetaLoading] = useState(false);

  // Table-wide remediation fixes and deployment states
  const [tableFixData, setTableFixData] = useState(null);
  const [tableFixDeploying, setTableFixDeploying] = useState(false);
  const [tableFixSuccess, setTableFixSuccess] = useState(false);
  const [tableFixError, setTableFixError] = useState('');

  // AI calls are now proxied through the Express backend to keep API keys server-side

  const fetchMetadata = React.useCallback(async () => {
    if (!config) return;
    setMetaLoading(true);
    try {
      const req = await fetch('/api/analysis/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      const res = await req.json();
      if (res.success) {
        setMetadata(res.apps || [], res.updateSets || []);
      }
    } catch (err) {
      console.warn('Failed to fetch metadata:', err);
    } finally {
      setMetaLoading(false);
    }
  }, []);

  const downloadUpdateSet = (refactoredItems, conflictName) => {
    if (!refactoredItems || refactoredItems.length === 0) return;

    const sanitizeXml = (str) => {
      if (!str) return '';
      return str.replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
    };

    const sysIdHex = crypto.getRandomValues(new Uint8Array(16)).reduce((acc, val) => acc + val.toString(16).padStart(2, '0'), '');
    const updateSetSysId = sysIdHex;

    const dateStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

    let firstItemScope = 'global';
    let firstItemScopeDisplay = 'Global';
    if (refactoredItems.length > 0 && data) {
      const firstItem = refactoredItems[0];
      const allBr = Object.values(data.brByTable || {}).flat();
      const allCs = Object.values(data.csByTable || {}).flat();
      const allUp = Object.values(data.upByTable || {}).flat();
      const allSi = data.scriptIncludes || [];
      const orig = [...allBr, ...allCs, ...allUp, ...allSi].find(x => x.sys_id === firstItem.sys_id);
      if (orig && orig.sys_scope) {
        firstItemScope = orig.sys_scope;
        firstItemScopeDisplay = orig.sys_scope !== 'global' ? orig.sys_scope : 'Global';
      }
    }

    let xml = `<?xml version="1.0" encoding="UTF-8"?>
<unload unload_date="${dateStr}">
  <sys_remote_update_set action="INSERT_OR_UPDATE">
    <application display_value="${firstItemScopeDisplay}">${firstItemScope}</application>
    <description>AI-generated fixes from ServiceNow Instance Scan Engine</description>
    <name>AI Remediation: ${sanitizeXml(conflictName)}</name>
    <release_date/>
    <state>complete</state>
    <sys_created_by>admin</sys_created_by>
    <sys_created_on>${dateStr}</sys_created_on>
    <sys_id>${updateSetSysId}</sys_id>
    <sys_mod_count>0</sys_mod_count>
    <sys_updated_by>admin</sys_updated_by>
    <sys_updated_on>${dateStr}</sys_updated_on>
  </sys_remote_update_set>
`;

    refactoredItems.forEach((item) => {
      const itemSysId = sanitizeXml(item.sys_id);
      const itemTable = sanitizeXml(item.table);
      const itemName = sanitizeXml(item.name);
      const cleanScript = item.newScript;

      // Try to find the original parsed item in our local data store to preserve attributes
      let originalItem = null;
      if (data) {
        const allBr = Object.values(data.brByTable || {}).flat();
        const allCs = Object.values(data.csByTable || {}).flat();
        const allUp = Object.values(data.upByTable || {}).flat();
        const allSi = data.scriptIncludes || [];
        originalItem = [...allBr, ...allCs, ...allUp, ...allSi].find(x => x.sys_id === item.sys_id);
      }

      let payloadXml = '';
      if (itemTable === 'sys_script' && originalItem) {
        payloadXml = `<record_update sys_domain="global" table="sys_script">
  <sys_script action="INSERT_OR_UPDATE">
    <action_delete>${originalItem.action_delete ? 'true' : 'false'}</action_delete>
    <action_insert>${originalItem.action_insert ? 'true' : 'false'}</action_insert>
    <action_query>false</action_query>
    <action_update>${originalItem.action_update ? 'true' : 'false'}</action_update>
    <active>true</active>
    <add_message>false</add_message>
    <advanced>true</advanced>
    <change_fields>false</change_fields>
    <client_callable>${originalItem.client_callable === true || originalItem.client_callable === 'true' ? 'true' : 'false'}</client_callable>
    <collection>${sanitizeXml(originalItem.collection)}</collection>
    <condition>${sanitizeXml(originalItem.condition)}</condition>
    <description>AI-optimized script</description>
    <execute_function>false</execute_function>
    <filter_condition/>
    <is_rest>false</is_rest>
    <message/>
    <name>${sanitizeXml(originalItem.name)}</name>
    <order>${originalItem.order || 100}</order>
    <priority>100</priority>
    <rest_method/>
    <rest_method_text/>
    <rest_service/>
    <rest_service_text/>
    <rest_variables/>
    <role_conditions/>
    <script><![CDATA[${cleanScript}]]]]><![CDATA[></script>
    <sys_class_name>sys_script</sys_class_name>
    <sys_id>${itemSysId}</sys_id>
    <template/>
    <when>${sanitizeXml(originalItem.when || 'before')}</when>
  </sys_script>
</record_update>`;
      } else if (itemTable === 'sys_script_client' && originalItem) {
        payloadXml = `<record_update table="sys_script_client">
  <sys_script_client action="INSERT_OR_UPDATE">
    <active>true</active>
    <app_template/>
    <description>AI-optimized script</description>
    <field>${sanitizeXml(originalItem.fieldname)}</field>
    <global>true</global>
    <messages/>
    <name>${sanitizeXml(originalItem.name)}</name>
    <order>${originalItem.order || 100}</order>
    <script><![CDATA[${cleanScript}]]]]><![CDATA[></script>
    <sys_class_name>sys_script_client</sys_class_name>
    <sys_id>${itemSysId}</sys_id>
    <table>${sanitizeXml(originalItem.table)}</table>
    <type>${sanitizeXml(originalItem.type || 'onLoad')}</type>
    <view>${sanitizeXml(originalItem.view)}</view>
  </sys_script_client>
</record_update>`;
      } else if (itemTable === 'sys_script_include' && originalItem) {
        payloadXml = `<record_update table="sys_script_include">
  <sys_script_include action="INSERT_OR_UPDATE">
    <access>${sanitizeXml(originalItem.access || 'package_private')}</access>
    <active>true</active>
    <api_name>${sanitizeXml(originalItem.api_name || 'global.' + originalItem.name)}</api_name>
    <client_callable>${originalItem.client_callable === true || originalItem.client_callable === 'true' ? 'true' : 'false'}</client_callable>
    <description>AI-optimized script</description>
    <name>${sanitizeXml(originalItem.name)}</name>
    <script><![CDATA[${cleanScript}]]]]><![CDATA[></script>
    <sys_class_name>sys_script_include</sys_class_name>
    <sys_id>${itemSysId}</sys_id>
  </sys_script_include>
</record_update>`;
      } else if (itemTable === 'sys_ui_policy' && originalItem) {
        payloadXml = `<record_update table="sys_ui_policy">
  <sys_ui_policy action="INSERT_OR_UPDATE">
    <active>true</active>
    <conditions>${sanitizeXml(originalItem.conditions)}</conditions>
    <description>AI-optimized UI Policy</description>
    <global>true</global>
    <inherit>false</inherit>
    <model_id/>
    <model_table/>
    <on_load>true</on_load>
    <order>${originalItem.order || 100}</order>
    <reverse_if_false>true</reverse_if_false>
    <run_scripts>true</run_scripts>
    <script_false><![CDATA[${originalItem.script_false || ''}]]]]><![CDATA[></script_false>
    <script_true><![CDATA[${cleanScript || originalItem.script_true || ''}]]]]><![CDATA[></script_true>
    <short_description>${sanitizeXml(originalItem.short_description || originalItem.name)}</short_description>
    <sys_class_name>sys_ui_policy</sys_class_name>
    <sys_id>${itemSysId}</sys_id>
    <table>${sanitizeXml(originalItem.table)}</table>
    <ui_type>0</ui_type>
  </sys_ui_policy>
</record_update>`;
      } else {
        payloadXml = `<record_update table="${itemTable}">
  <${itemTable} action="INSERT_OR_UPDATE">
    <sys_id>${itemSysId}</sys_id>
    <script><![CDATA[${cleanScript}]]]]><![CDATA[></script>
  </${itemTable}>
</record_update>`;
      }

      xml += `
  <sys_update_xml action="INSERT_OR_UPDATE">
    <action>INSERT_OR_UPDATE</action>
        <application display_value="${originalItem && originalItem.sys_scope !== 'global' ? originalItem.sys_scope : 'Global'}">${originalItem && originalItem.sys_scope ? originalItem.sys_scope : 'global'}</application>
    <category>customer</category>
    <name>${itemTable}_${itemSysId}</name>
    <payload><![CDATA[${payloadXml.replace(/]]>/g, ']]]]><![CDATA[>')}]]></payload>
    <payload_hash/>
    <target_name>${itemName}</target_name>
    <type>${itemTable === 'sys_script' ? 'Business Rule' : itemTable === 'sys_script_client' ? 'Client Script' : itemTable === 'sys_script_include' ? 'Script Include' : 'UI Policy'}</type>
    <update_domain>global</update_domain>
    <update_set display_value="AI Remediation: ${sanitizeXml(conflictName)}">${updateSetSysId}</update_set>
  </sys_update_xml>
`;
    });

    xml += `</unload>`;

    const blob = new Blob([xml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `update_set_ai_fix_${conflictName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.xml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDeployAllTableFixes = async () => {
    const allFixItems = [];
    Object.keys(conflictFixes).forEach(idx => {
      if (conflictFixes[idx]?.data?.refactoredItems) {
        const conflict = data.conflicts.find(c => c.originalIndex === parseInt(idx));
        const mapped = conflictFixes[idx].data.refactoredItems.map(item => {
          const orig = (conflict?.items || conflict?.involvedComponents || []).find(o => (o.name && item.name && o.name === item.name) || (o.sys_id && item.sys_id && o.sys_id === item.sys_id));
          return {
            ...item,
            sys_id: orig ? orig.sys_id : item.sys_id,
            originalScript: orig ? (orig.script || orig.script_true || orig.script_false || '') : ''
          };
        });
        allFixItems.push(...mapped);
      }
    });

    if (tableFixData?.refactoredItems) {
      const mappedBulk = tableFixData.refactoredItems.map(item => {
        const orig = componentMap[item.sys_id] || allComponents.find(c => c.name === item.name && c.table === item.table);
        return {
          ...item,
          sys_id: orig ? orig.sys_id : item.sys_id,
          originalScript: orig ? (orig.script || orig.script_true || orig.script_false || '') : ''
        };
      });
      allFixItems.push(...mappedBulk);
    }
    if (allFixItems.length > 0) {
      setIsTerminalOpen(true);

      const newDeploying = {};
      allFixItems.forEach(i => newDeploying[i.sys_id] = 'deploying');
      setDeployingItems(newDeploying);

      const { success, results } = await executeDeploy(allFixItems, false);

      setDeployingItems(prev => {
        const next = { ...prev };
        results.forEach(r => {
          next[r.sys_id] = r.success ? 'success' : 'failed';
        });
        return next;
      });

      if (success) {
        toast.success('Bulk deployment completed successfully!');
      } else {
        toast.error('Bulk deployment completed with some errors. Check terminal logs.');
      }
    }
  };

  const handleDeployConflict = async (idx) => {
    const fixItems = conflictFixes[idx]?.data?.refactoredItems;
    if (fixItems && fixItems.length > 0) {
      const conflict = data.conflicts.find(c => c.originalIndex === parseInt(idx));
      const mappedItems = fixItems.map(item => {
        const orig = (conflict?.items || conflict?.involvedComponents || []).find(o => (o.name && item.name && o.name === item.name) || (o.sys_id && item.sys_id && o.sys_id === item.sys_id));
        return {
          ...item,
          sys_id: orig ? orig.sys_id : item.sys_id,
          originalScript: orig ? (orig.script || orig.script_true || orig.script_false || '') : ''
        };
      });
      setDeployingConflictIndex(idx);
      setIsTerminalOpen(true);
      const { success } = await executeDeploy(mappedItems, false);
      setDeployingConflictIndex(null);
      if (success) {
        toast.success('Deployed fix successfully!');
        runAnalysis(true, null, uploadedFile);
      } else {
        toast.error('Deployment failed.');
      }
    }
  };

  useEffect(() => {
    const checkConfig = () => {
      if (!config) {
        setIsOfflineMode(true);
        setTargetType('local_xml');
      } else {
        setIsOfflineMode(false);
        fetchMetadata();
      }
    };
    checkConfig();
    window.addEventListener('focus', checkConfig);
    return () => window.removeEventListener('focus', checkConfig);
  }, [navigate, fetchMetadata]);

  // Auto-select the first table that has custom components after scan completes (Bug 7 fix)
  useEffect(() => {
    if (!data || selectedTable) return; // don't override user selection
    const tables = Object.keys(data.brByTable || {});
    const csTables = Object.keys(data.csByTable || {});
    const allTables = [...new Set([...tables, ...csTables])];
    if (allTables.length > 0) {
      setSelectedTable(allTables[0]);
    }
  }, [data]); // intentionally omit selectedTable to only run once when data loads

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  };

  const handleFile = (file) => {
    if (!file.name.endsWith('.xml')) {
      toast.error('Invalid file type. Please upload a ServiceNow Update Set XML file.'); setError('Invalid file type. Please upload a ServiceNow Update Set XML file.');
      return;
    }
    toast.dismiss(); setError('');
    const reader = new FileReader();
    reader.onload = (e) => {
      setUploadedFile({
        name: file.name,
        size: file.size,
        text: e.target.result
      });
    };
    reader.readAsText(file);
  };

  const removeFile = () => {
    setUploadedFile(null);
  };

  const { runAnalysis } = useScanEngine();

  const runAILogicProbe = async () => {
    if (!selectedTable || !data) return;
    setProbeLoading(true);
    setProbeStep(0);
    setAiProbeError('');
    setAiProbeData(null);
    setAiResult('');
    addLog(`Requesting Gemini AI Logic Probe for table: ${selectedTable}`, 'info');
    addLog("Extracting schema components into LLM context...", 'info');

    const stepInterval = setInterval(() => {
      setProbeStep(prev => (prev < 3 ? prev + 1 : prev));
    }, 1100);

    try {
      const rawScriptIncludes = data.scriptIncludes || [];
      if (rawScriptIncludes.length > 15) {
        addLog(`Warning: Truncating Script Includes context to 15 items for AI Probe to stay within context limits.`, 'warn');
      }
      // Bug 8 fix: filter OOB records from AI Probe payload — only send custom code to Gemini
      const tableBRs = (data.brByTable[selectedTable] || []).filter(r => !r.isOob);
      const tableUPs = (data.upByTable[selectedTable] || []).filter(r => !r.isOob);
      const tableCSs = (data.csByTable[selectedTable] || []).filter(r => !r.isOob);
      const payload = {
        table: selectedTable,
        businessRules: tableBRs.map(r => ({ name: r.name, sys_id: r.sys_id, table: 'sys_script', when: r.when, script: r.script })),
        uiPolicies: tableUPs.map(p => ({ name: p.short_description, sys_id: p.sys_id, table: 'sys_ui_policy', conditions: p.conditions, script_true: p.script_true })),
        clientScripts: tableCSs.map(s => ({ name: s.name, sys_id: s.sys_id, table: 'sys_script_client', type: s.type, script: s.script })),
        scriptIncludes: rawScriptIncludes.filter(r => !r.isOob).slice(0, 15).map(i => ({ name: i.name, sys_id: i.sys_id, table: 'sys_script_include', script: i.script })),
        uiPolicyActions: (data.uiPolicyActions || []).filter(a => tableUPs.some(p => p.sys_id === a.ui_policy)),
        provider: aiProvider
      };

      addLog("Transmitting contextual map to backend proxy API...", 'info');
      const req = await fetch('/api/analysis/ai-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const res = await req.json();

      if (!req.ok) {
        throw new Error(res.error || 'AI probe request failed');
      }

      clearInterval(stepInterval);
      setProbeStep(4);
      await new Promise(r => setTimeout(r, 400));
      setAiProbeData(res.data);
      if (res.data?.conflicts) {
        setData(prev => {
          const newConflicts = [...(prev.conflicts || [])];
          res.data.conflicts.forEach(ac => {
            if (!newConflicts.some(ec => ec.id === ac.id)) {
              newConflicts.push({ ...ac, table: ac.table || selectedTable, type: ac.name || ac.type, isAiGenerated: true });
            }
          });
          return { ...prev, conflicts: newConflicts };
        });
      }
      setActiveAITab('probe');
      addLog("Gemini Logic Probe complete. Overlaps map populated.", "success");
    } catch (err) {
      console.error(err);
      clearInterval(stepInterval);
      addLog(`Gemini Logic Probe failed: ${err.message}`, 'error');
      if (err.message && err.message.includes('API_KEY_INVALID')) {
        setAiProbeError('API_KEY_INVALID');
      } else {
        setAiProbeError(err.message);
      }
    } finally {
      setProbeLoading(false);
    }
  };

  const runAIFixRecommendation = async () => {
    if (!selectedTable || !data) return;
    setFixLoading(true);
    setFixStep(0);
    setAiResult('');
    setTableFixData(null);
    setTableFixDeploying(false);
    setTableFixSuccess(false);
    setAgentTranscript([]);
    toast.dismiss(); setTableFixError('');
    addLog(`Invoking Autonomous Agent for table: ${selectedTable}`, 'info');

    const stepInterval = setInterval(() => {
      setFixStep(prev => (prev < 3 ? prev + 1 : prev));
    }, 550);

    try {
      const payload = {
        table: selectedTable,
        conflictContext: "Please refactor all the scripts in this table to resolve any overlapping performance issues or infinite loops.",
        businessRules: (data.brByTable[selectedTable] || []).map(r => ({ name: r.name, sys_id: r.sys_id, table: 'sys_script', when: r.when, script: r.script })),
        uiPolicies: (data.upByTable[selectedTable] || []).map(p => ({ name: p.short_description, sys_id: p.sys_id, table: 'sys_ui_policy', conditions: p.conditions, script_true: p.script_true })),
        clientScripts: (data.csByTable[selectedTable] || []).map(s => ({ name: s.name, sys_id: s.sys_id, table: 'sys_script_client', type: s.type, script: s.script })),
        scriptIncludes: data.scriptIncludes || [],
        provider: aiProvider
      };

      const req = await fetch('/api/analysis/ai-agent-resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!req.ok) {
        let errStr = 'AI Agent stream failed';
        try { const errObj = await req.json(); errStr = errObj.error || errStr; } catch(e){}
        throw new Error(errStr);
      }

      const { jobId } = await req.json();
      addLog(`Job enqueued successfully: ${jobId}`, 'info');

      const streamReq = await fetch(`/api/analysis/job/${jobId}/stream`);
      if (!streamReq.ok) {
        throw new Error('Failed to connect to agent stream.');
      }

      clearInterval(stepInterval);
      setFixStep(4);
      setActiveAITab('remediation');

      const reader = streamReq.body.getReader();
      const decoder = new TextDecoder("utf-8");

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        
        const chunkStr = decoder.decode(value, { stream: true });
        const events = chunkStr.split('\n\n').filter(Boolean);
        
        for (const eventStr of events) {
          if (!eventStr.startsWith('data: ')) continue;
          try {
            const dataStr = eventStr.replace('data: ', '').trim();
            if (!dataStr) continue;
            const parsed = JSON.parse(dataStr);
            
            if (parsed.type === 'agent_status') {
               setAgentTranscript(prev => [...prev, { type: 'status', message: parsed.message }]);
            } else if (parsed.type === 'agent_action') {
               setAgentTranscript(prev => [...prev, { type: 'action', message: `Running tool: ${parsed.tool}` }]);
            } else if (parsed.type === 'agent_observation') {
               setAgentTranscript(prev => [...prev, { type: 'observation', message: parsed.observation }]);
            } else if (parsed.type === 'done') {
               setAgentTranscript(prev => [...prev, { type: 'success', message: 'Agent has finalized the resolution.' }]);
               // Convert the agent's final JSON output into the old tableFixData format
               const finalData = {
                 explanation: parsed.result.explanation,
                 refactoredItems: parsed.result.refactoredItems || []
               };
               setTableFixData(finalData);
            } else if (parsed.type === 'error') {
               throw new Error(parsed.message);
            }
          } catch (e) {
            console.error('Failed to parse SSE chunk', e, eventStr);
          }
        }
      }

      addLog("Agent refactoring complete. Optimized XML update set generated.", "success");
    } catch (err) {
      console.error(err);
      clearInterval(stepInterval);
      addLog(`Agent Fix Engine failed: ${err.message}`, 'error');
      toast.error(`Fix Engine Error: ${err.message}`); setTableFixError(`Fix Engine Error: ${err.message}`);
    } finally {
      setFixLoading(false);
    }
  };

  const runBulkAIFixRecommendation = async () => {
    if (!data || !data.conflicts || data.conflicts.length === 0) return;
    setFixLoading(true);
    setFixStep(0);
    setAiResult('');
    setTableFixData(null);
    setTableFixDeploying(false);
    setTableFixSuccess(false);
    toast.dismiss(); setTableFixError('');
    setIsBulkFix(true);
    addLog(`Invoking Gemini Bulk Refactoring Engine for the entire Update Set`, 'info');
    addLog("Analyzing conflicts across all tables...", 'info');

    const stepInterval = setInterval(() => {
      setFixStep(prev => (prev < 3 ? prev + 1 : prev));
    }, 1100);

    try {
      const conflictsToFix = selectedConflicts.size > 0
        ? data.conflicts.map((c, originalIndex) => ({ ...c, originalIndex })).filter(c => selectedConflicts.has(c.originalIndex))
        : unresolvedConflicts;

      if (conflictsToFix.length === 0) {
        toast.error("No conflicts available to fix.");
        return;
      }

      // Collect all sys_ids involved in conflicts
      const involvedSysIds = new Set();
      conflictsToFix.forEach(c => {
        const items = c.items || c.involvedComponents || [];
        items.forEach(item => {
          if (item.sys_id) involvedSysIds.add(item.sys_id);
        });
      });

      // Find original components matching those sys_ids
      const businessRules = [];
      const uiPolicies = [];
      const clientScripts = [];
      const scriptIncludes = [];

      const allBr = Object.values(data.brByTable || {}).flat();
      const allCs = Object.values(data.csByTable || {}).flat();
      const allUp = Object.values(data.upByTable || {}).flat();
      const allSi = data.scriptIncludes || [];

      allBr.forEach(r => {
        if (involvedSysIds.has(r.sys_id)) {
          businessRules.push({ name: r.name, sys_id: r.sys_id, when: r.when, script: r.script });
        }
      });
      allCs.forEach(s => {
        if (involvedSysIds.has(s.sys_id)) {
          clientScripts.push({ name: s.name, sys_id: s.sys_id, type: s.type, script: s.script });
        }
      });
      allUp.forEach(p => {
        if (involvedSysIds.has(p.sys_id)) {
          uiPolicies.push({ name: p.short_description || p.name, sys_id: p.sys_id, conditions: p.conditions, script_true: p.script_true, script_false: p.script_false });
        }
      });
      allSi.forEach(i => {
        if (involvedSysIds.has(i.sys_id)) {
          scriptIncludes.push({ name: i.name, sys_id: i.sys_id, script: i.script, api_name: i.api_name });
        }
      });

      const payload = {
        businessRules,
        uiPolicies,
        clientScripts,
        scriptIncludes,
        conflicts: conflictsToFix,
        provider: aiProvider
      };

      addLog(`Transmitting ${involvedSysIds.size} scripts payload to backend proxy API...`, 'info');
      const req = await fetch('/api/analysis/ai-fix-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const res = await req.json();

      if (!req.ok) throw new Error(res.error || 'Bulk AI fix request failed');

      clearInterval(stepInterval);
      setFixStep(4);
      await new Promise(r => setTimeout(r, 400));
      setTableFixData(res.data);
      setActiveAITab('remediation');

      // Hide the fixed conflicts from the UI immediately
      const newlyIgnored = new Set(ignoredConflicts);
      conflictsToFix.forEach(c => newlyIgnored.add(c.originalIndex));
      setIgnoredConflicts(newlyIgnored);
      setSelectedConflicts(new Set());

      addLog("Gemini bulk refactoring complete. Optimized XML update set generated.", "success");
    } catch (err) {
      console.error(err);
      clearInterval(stepInterval);
      addLog(`Gemini Bulk Fix Engine failed: ${err.message}`, 'error');
      toast.error(`Bulk Fix Engine Error: ${err.message}`); setTableFixError(`Bulk Fix Engine Error: ${err.message}`);
    } finally {
      setFixLoading(false);
    }
  };


  const runSecurityScan = async () => {
    if (!selectedTable || !data) return;
    setSecurityScanLoading(true);
    setSecurityScanData(null);
    addLog(`Initiating Security & Best Practices Scan for table: ${selectedTable}`, 'info');

    try {
      const components = [
        ...(data.brByTable[selectedTable] || []).map(r => ({ name: r.name, sys_id: r.sys_id, script: r.script, type: 'Business Rule' })),
        ...(data.csByTable[selectedTable] || []).map(s => ({ name: s.name, sys_id: s.sys_id, script: s.script, type: 'Client Script' })),
        ...(data.scriptIncludes || []).map(i => ({ name: i.name, sys_id: i.sys_id, script: i.script, type: 'Script Include' }))
      ];

      const req = await fetch('/api/analysis/security-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: selectedTable, components })
      });
      const res = await req.json();

      if (!req.ok) throw new Error(res.error || 'Security scan failed');
      setSecurityScanData(res.data);
      addLog("Security & Best Practices scan complete.", "success");
    } catch (err) {
      console.error(err);
      addLog(`Security Scan failed: ${err.message}`, 'error');
    } finally {
      setSecurityScanLoading(false);
    }
  };

  const generateATFTest = async (item) => {
    setAtfLoading(prev => ({ ...prev, [item.sys_id]: true }));
    addLog(`Generating ATF Test for: ${item.name}`, 'info');

    try {
      const req = await fetch('/api/analysis/atf-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: item.newScript || item.script || item.script_true,
          type: item.table,
          name: item.name,
          contextPayload: `Table: ${item.table}`,
          provider: aiProvider
        })
      });
      const res = await req.json();

      if (!req.ok) throw new Error(res.error || 'ATF Generation failed');
      setAtfData(prev => ({ ...prev, [item.sys_id]: res.data }));
      addLog(`ATF Test Generation complete for: ${item.name}`, 'success');
    } catch (err) {
      console.error(err);
      addLog(`ATF Generation failed: ${err.message}`, 'error');
    } finally {
      setAtfLoading(prev => ({ ...prev, [item.sys_id]: false }));
    }
  };

  const runATFTest = async (item) => {
    setAtfRunning(prev => ({ ...prev, [item.sys_id]: true }));
    addLog(`Deploying and executing ATF Test on instance for: ${item.name}`, 'info');

    try {
      if (!config) throw new Error('No instance connected. Please connect a ServiceNow instance first.');
      const atfEntry = atfData[item.sys_id];
      if (!atfEntry) throw new Error('No ATF test data found. Please generate the ATF test first.');

      const req = await fetch('/api/analysis/atf-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: config.url,
          username: config.username,
          password: config.password,
          testName: atfEntry.testName || item.name,
          xmlPayload: JSON.stringify(atfEntry.steps || []),
        })
      });
      const res = await req.json();

      if (!req.ok) throw new Error(res.error || 'ATF Execution failed');

      const resultData = {
        status: res.status || (res.executed ? 'unknown' : 'ready'),
        duration: res.duration || null,
        message: res.executed
          ? `ATF test executed on instance. Status: ${res.status || 'unknown'}.`
          : (res.message || 'ATF test created on instance. Open it in ServiceNow to run manually.'),
        testSysId: res.testSysId,
        instanceUrl: res.instanceUrl,
        stepResults: res.stepResults || [],
      };

      setAtfRunResults(prev => ({ ...prev, [item.sys_id]: resultData }));
      addLog(`ATF Test ${res.executed ? 'executed' : 'created'} for: ${item.name}${res.status ? ' — ' + res.status.toUpperCase() : ''}`, 'success');
      toast.success(res.executed ? 'ATF Suite Executed on Instance!' : 'ATF Test created — open in ServiceNow to run.');
    } catch (err) {
      console.error(err);
      addLog(`ATF Execution failed: ${err.message}`, 'error');
      toast.error('ATF Execution failed: ' + err.message);
    } finally {
      setAtfRunning(prev => ({ ...prev, [item.sys_id]: false }));
    }
  };

  const runAIFixForConflict = async (idx) => {
    const conflict = data.conflicts[idx];
    if (!conflict) return;

    setConflictFixes(prev => ({
      ...prev,
      [idx]: { loading: true, error: null, data: null, transcript: [] }
    }));

    try {
      const payload = {
        table: conflict.table,
        businessRules: Object.values(data.brByTable || {}).flat().map(r => ({ name: r.name, sys_id: r.sys_id, table: 'sys_script', when: r.when, script: r.script })),
        uiPolicies: Object.values(data.upByTable || {}).flat().map(p => ({ name: p.short_description, sys_id: p.sys_id, table: 'sys_ui_policy', conditions: p.conditions, script_true: p.script_true })),
        clientScripts: Object.values(data.csByTable || {}).flat().map(s => ({ name: s.name, sys_id: s.sys_id, table: 'sys_script_client', type: s.type, script: s.script })),
        scriptIncludes: (data.scriptIncludes || []).map(i => ({ name: i.name, sys_id: i.sys_id, table: 'sys_script_include', script: i.script })),
        conflictContext: {
          table: conflict.table,
          involvedItems: conflict.items || conflict.involvedComponents || [],
          conflictType: conflict.type,
          conflictDevDesc: conflict.description?.dev || conflict.devDetail || conflict.description || ''
        }
      };

      const req = await fetch('/api/analysis/ai-agent-resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!req.ok) {
        let errStr = 'Agent request failed';
        try { const errObj = await req.json(); errStr = errObj.error || errStr; } catch(e){}
        throw new Error(errStr);
      }

      const { jobId } = await req.json();

      const streamReq = await fetch(`/api/analysis/job/${jobId}/stream`);
      if (!streamReq.ok) {
        throw new Error('Failed to connect to agent stream.');
      }

      const reader = streamReq.body.getReader();
      const decoder = new TextDecoder("utf-8");

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        
        const chunkStr = decoder.decode(value, { stream: true });
        const events = chunkStr.split('\n\n').filter(Boolean);
        
        for (const eventStr of events) {
          if (!eventStr.startsWith('data: ')) continue;
          try {
            const dataStr = eventStr.replace('data: ', '').trim();
            if (!dataStr) continue;
            const parsed = JSON.parse(dataStr);
            
            if (parsed.type === 'agent_status') {
               setConflictFixes(prev => ({ ...prev, [idx]: { ...prev[idx], transcript: [...prev[idx].transcript, { type: 'status', message: parsed.message }] } }));
            } else if (parsed.type === 'agent_action') {
               setConflictFixes(prev => ({ ...prev, [idx]: { ...prev[idx], transcript: [...prev[idx].transcript, { type: 'action', message: `Running tool: ${parsed.tool}` }] } }));
            } else if (parsed.type === 'agent_observation') {
               setConflictFixes(prev => ({ ...prev, [idx]: { ...prev[idx], transcript: [...prev[idx].transcript, { type: 'observation', message: parsed.observation }] } }));
            } else if (parsed.type === 'done') {
               setConflictFixes(prev => ({ ...prev, [idx]: { ...prev[idx], transcript: [...prev[idx].transcript, { type: 'success', message: 'Agent finalized resolution.' }], loading: false, data: parsed.result, deploying: false, success: false } }));
            } else if (parsed.type === 'error') {
               throw new Error(parsed.message);
            }
          } catch (e) {
            console.error('Failed to parse SSE chunk', e, eventStr);
          }
        }
      }
    } catch (err) {
      console.error(err);
      setConflictFixes(prev => ({
        ...prev,
        [idx]: { loading: false, error: err.message, data: null }
      }));
    }
  };

  const exportCSV = () => {
    if (!data) return;

    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += 'Severity,Conflict Type,Table,Involved Components,Description,Impact If Ignored,Impact If Resolved\n';

    data.conflicts.forEach(c => {
      const components = (c.items || c.involvedComponents || []).map(item => typeof item === 'object' ? (item.name || `${item.type || item.table || 'Component'} (${item.sys_id || 'unknown ID'})`) : String(item)).join('; ');
      const desc = c.description?.dev || c.devDetail || (typeof c.description === 'string' ? c.description : '');
      const row = [
        c.severity,
        c.type,
        c.table,
        components,
        desc,
        c.impactUnresolved || '',
        c.impactResolved || ''
      ].map(val => `"${String(val).replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`).join(',');
      csvContent += row + '\n';
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `servicenow_conflict_report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportPDF = () => {
    window.print();
  };

  const unresolvedConflicts = data?.conflicts
    ? data.conflicts.map((c, originalIndex) => ({ ...c, originalIndex })).filter(c => !c.isAiGenerated && !ignoredConflicts.has(c.originalIndex))
    : [];

  const filteredConflicts = unresolvedConflicts.filter(c => {
    // 1. Search term filter
    const term = searchTerm.toLowerCase().trim();
    if (term) {
      const typeMatch = c.type?.toLowerCase().includes(term);
      const descMatch = (c.description?.dev || c.description?.plain || typeof c.description === 'string' ? (c.description?.dev || c.description?.plain || c.description) : '').toLowerCase().includes(term);
      const tableMatch = c.table?.toLowerCase().includes(term);
      const compMatch = (c.items || c.involvedComponents || []).some(item => {
        const name = typeof item === 'object' ? (item.name || '') : String(item);
        return name.toLowerCase().includes(term);
      });
      if (!typeMatch && !descMatch && !tableMatch && !compMatch) return false;
    }
    // 2. Severity filter
    if (severityFilter !== 'all') {
      if (c.severity?.toLowerCase() !== severityFilter.toLowerCase()) return false;
    }
    // 3. Category filter
    if (categoryFilter !== 'all') {
      if (c.type?.toLowerCase() !== categoryFilter.toLowerCase()) return false;
    }
    return true;
  });

  const availableCategories = Array.from(new Set(unresolvedConflicts.map(c => c.type).filter(Boolean))).sort();

  const aiGeneratedConflicts = data?.conflicts
    ? data.conflicts.map((c, originalIndex) => ({ ...c, originalIndex })).filter(c => c.isAiGenerated)
    : [];

  // Wizard State Management
  let currentStep = 1;
  if (defaultView === 'results' || defaultView === 'dependencies' || data) {
    currentStep = 3;
  } else if (loading) {
    currentStep = 2;
  }

  // SSE Listener for Real-Time Webhooks
  useEffect(() => {
    const eventSource = new EventSource('/api/analysis/events');

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'snow_update') {
          toast.success(`Webhook received: Update on ${data.payload.table || 'ServiceNow'}! Scanning...`);
          // Trigger a silent rescan if connected to a live instance
          if (targetType === 'full' || targetType === 'incremental') {
            runAnalysis(true, 'full');
          }
        }
      } catch (err) {
        console.error('SSE Parse Error:', err);
      }
    };

    return () => eventSource.close();
  }, [targetType, runAnalysis]);

  return (
    <div className="w-full min-h-screen p-6 md:p-10 text-[#ededed] font-sans antialiased bg-black selection:bg-white selection:text-black flex flex-col relative overflow-x-hidden">
      <style>{`
        @media print {
          header, main, .no-print, [id^="step-terminal"] {
            display: none !important;
          }
          .print-only {
            display: block !important;
          }
          .page-break-inside-avoid {
            page-break-inside: avoid;
          }
        }
        body { background: #000; }
      `}</style>

      {/* Header (Ultra-minimalist Vercel Style, matching Dashboard) */}
      <div className="w-full flex flex-col md:flex-row justify-between items-start md:items-end mb-12 pb-6 border-b border-[#222] z-10 relative">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight mb-2">Instance Scan</h1>
            {isOfflineMode && <span className="text-[10px] uppercase font-bold px-3 py-1 rounded-full bg-warning/10 text-warning border border-warning/20 mb-2">Offline Mode</span>}
          </div>
          <div className="flex items-center gap-4 text-sm text-[#888]">
            <span>Diagnostic Intelligence Engine</span>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-center gap-8 mt-4 md:mt-0">
          {/* Step Indicators */}
          <div className="flex items-center gap-2">
            {[1, 2, 3].map(step => (
              <div key={step} className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs transition-all duration-500 ${currentStep === step ? 'bg-white text-black' : currentStep > step ? 'bg-emerald-500 text-white' : 'bg-[#111] border border-[#333] text-[#888]'
                  }`}>
                  {currentStep > step ? <CheckCircle size={14} /> : step}
                </div>
                {step < 3 && <div className={`w-8 h-px transition-all duration-500 ${currentStep > step ? 'bg-emerald-500/50' : 'bg-[#333]'}`}></div>}
              </div>
            ))}
          </div>

          {currentStep === 3 && (
            <div className="flex items-center gap-3">
              <select 
                className="bg-[#111] text-sm font-medium border border-[#333] text-white px-3 py-2.5 rounded-lg hover:border-[#555] transition-all outline-none cursor-pointer"
                value={aiProvider}
                onChange={(e) => setAiProvider(e.target.value)}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI GPT-4o</option>
                <option value="anthropic">Claude 3.5</option>
              </select>
              <button
                onClick={() => resetScan()}
                className="text-sm font-medium text-white border border-[#333] bg-[#111] px-5 py-2.5 rounded-lg hover:bg-white/5 hover:border-[#555] transition-all"
              >
                Start New Scan
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col items-center justify-start z-10 relative">
        <div className="w-full max-w-4xl mx-auto">

          {/* STEP 1: Setup */}
          {currentStep === 1 && (
            <div className="bg-[#111] border border-[#2a2a2a] rounded-xl p-8 md:p-10 mx-auto w-full max-w-2xl animate-fade-in-up shadow-lg shadow-black/50">
              <div className="text-center mb-10">
                <h3 className="text-2xl font-semibold tracking-tight text-white mb-2">Configure Scan Target</h3>
                <p className="text-[#a1a1aa] text-sm">Select the scope of your ServiceNow instance to begin diagnostics.</p>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="block text-xs uppercase font-bold text-text-3 tracking-widest mb-3 pl-2">Target Type</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      { id: 'local_xml', title: 'Local Update Set', desc: 'Scan raw XML file offline', icon: FileCode, allowed: true },
                      { id: 'full', title: 'Full Instance', desc: 'Scan all active metadata', icon: Network, allowed: !isOfflineMode },
                      { id: 'app', title: 'Application Scope', desc: 'Scan custom app components', icon: Layers, allowed: !isOfflineMode },
                      { id: 'update_set', title: 'Update Set Scope', desc: 'Scan remote update set changes', icon: Wrench, allowed: !isOfflineMode }
                    ].map(card => {
                      const isSelected = targetType === card.id;
                      const Icon = card.icon;

                      // Check user subscription locks
                      const isLocked = card.id !== 'local_xml' && userTier === 'free';

                      return (
                        <div
                          key={card.id}
                          onClick={() => {
                            if (card.allowed) {
                              setTargetType(card.id);
                              setTargetId('');
                            }
                          }}
                          className={`clay-card p-5 cursor-pointer text-left transition-all duration-300 relative overflow-hidden group flex flex-col justify-between h-32 ${isSelected
                              ? 'border-primary/50 shadow-[0_0_20px_rgba(139,92,246,0.15)] bg-primary/5 scale-[1.02]'
                              : !card.allowed
                                ? 'opacity-40 cursor-not-allowed border-transparent bg-black/10'
                                : 'border-glass-border bg-black/20 hover:border-glass-border-strong hover:bg-black/30'
                            }`}
                        >
                          <div className="flex justify-between items-start">
                            <div className={`p-2 rounded-xl transition-all ${isSelected ? 'bg-primary/20 text-primary' : 'bg-white/5 text-text-3 group-hover:text-text-2'
                              }`}>
                              <Icon size={18} />
                            </div>

                            {/* Locking Badge */}
                            {isLocked && card.allowed && (
                              <div className="flex items-center gap-1 text-[8px] font-bold uppercase tracking-wider bg-warning/15 text-warning border border-warning/30 px-2 py-0.5 rounded-lg shadow-sm">
                                <Lock size={8} /> Pro
                              </div>
                            )}
                          </div>
                          <div className="mt-4">
                            <h4 className="text-sm font-bold text-white tracking-wide">{card.title}</h4>
                            <p className="text-[10px] text-text-3 mt-1 leading-normal font-light">{card.desc}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Inline Premium Feature Lock Card */}
                {targetType !== 'local_xml' && userTier === 'free' && (
                  <div className="clay-card p-6 border-warning/20 bg-warning/5 animate-fade-in flex flex-col md:flex-row justify-between items-center gap-4 mt-6">
                    <div className="flex items-start gap-4">
                      <div className="p-3 rounded-2xl bg-warning/20 text-warning shrink-0 mt-0.5">
                        <Lock size={20} className="animate-pulse" />
                      </div>
                      <div className="text-left">
                        <h4 className="text-sm font-bold text-white">Direct ServiceNow PDI Sync Locked</h4>
                        <p className="text-xs text-text-2 mt-1 leading-relaxed font-light font-sans">
                          Remote scanning, table logic probing, and direct deployment require a **Pro Developer** or **Enterprise** plan. Use local XML files for free.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => navigate('/app/settings?tab=billing')}
                      className="clay-btn clay-btn-primary px-6 py-2.5 text-xs font-bold uppercase tracking-wider shrink-0 cursor-pointer w-full md:w-auto"
                    >
                      Upgrade Plan
                    </button>
                  </div>
                )}

                {targetType === 'local_xml' && (
                  <div className="animate-fade-in">
                    <label className="block text-xs uppercase font-bold text-text-3 tracking-widest mb-2 pl-2">Upload File</label>
                    {uploadedFile ? (
                      <div className="clay-input flex items-center justify-between p-4 border border-primary/30 text-white">
                        <div className="flex items-center gap-3">
                          <Download size={20} className="text-primary rotate-180" />
                          <div>
                            <div className="font-semibold text-sm">{uploadedFile.name}</div>
                            <div className="text-[10px] text-text-3">{(uploadedFile.size / 1024).toFixed(1)} KB</div>
                          </div>
                        </div>
                        <button onClick={removeFile} className="p-2 hover:bg-white/5 rounded-full text-text-3"><X size={16} /></button>
                      </div>
                    ) : (
                      <div onDragEnter={handleDrag} onDragOver={handleDrag} onDragLeave={handleDrag} onDrop={handleDrop} className={`clay-input relative border-2 border-dashed p-10 flex flex-col items-center justify-center text-center transition-all ${dragActive ? 'border-primary bg-primary/5' : 'border-white/10 hover:border-white/20'}`}>
                        <input type="file" accept=".xml" onChange={handleFileChange} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                        <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center mb-4"><Download size={24} className="text-text-3 rotate-180" /></div>
                        <span className="text-sm font-semibold text-white">Drag & Drop XML File</span>
                        <span className="text-xs text-text-3 mt-1">or click to browse</span>
                      </div>
                    )}
                  </div>
                )}

                {(targetType === 'app' || targetType === 'update_set') && (
                  <div className="animate-fade-in">
                    <div className="flex justify-between items-center mb-2 pl-2">
                      <label className="block text-xs uppercase font-bold text-text-3 tracking-widest">{targetType === 'app' ? 'Select App' : 'Select Update Set'}</label>
                      <button onClick={fetchMetadata} disabled={metaLoading} className="text-primary hover:text-white flex items-center gap-1 text-[10px] font-bold uppercase"><RefreshCw size={12} className={metaLoading ? 'animate-spin' : ''} /> Refresh</button>
                    </div>
                    <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="w-full clay-input px-4 py-4 focus:outline-none appearance-none">
                      <option value="">-- Choose Target --</option>
                      {(targetType === 'app' ? apps : updateSets).map(item => (
                        <option key={item.sys_id} value={item.sys_id}>{item.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="pt-4">
                  <button
                    onClick={() => runAnalysis(false, null, uploadedFile)}
                    disabled={loading || ((targetType === 'app' || targetType === 'update_set') && !targetId) || (targetType === 'local_xml' && !uploadedFile)}
                    className="w-full clay-btn clay-btn-primary py-4 text-base tracking-wide uppercase disabled:opacity-50"
                  >
                    Initiate Diagnostics
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Scanning */}
          {currentStep === 2 && (
            <div className="clay-card p-8 md:p-12 mx-auto w-full max-w-xl animate-fade-in-up flex flex-col gap-6">
              {/* Header with mini-loader */}
              <div className="flex justify-between items-center pb-4 border-b border-glass-border">
                <div className="flex items-center gap-3.5">
                  <div className="relative w-10 h-10 flex items-center justify-center rounded-xl bg-primary/10 border border-primary/30">
                    <BrainCircuit size={20} className="text-primary animate-pulse" />
                    <div className="absolute inset-0 rounded-xl bg-primary/20 animate-ping opacity-70"></div>
                  </div>
                  <div className="text-left">
                    <h4 className="text-sm font-bold text-white tracking-wide uppercase">Diagnostics Active</h4>
                    <p className="text-[10px] text-text-3 font-mono">Analyzing {targetType === 'local_xml' ? 'Local XML File' : 'Remote Live Instance'}</p>
                  </div>
                </div>

                <div className="w-32">
                  <div className="flex justify-between text-[9px] font-mono text-text-3 mb-1">
                    <span>PROGRESS</span>
                    <span>{scanStep === 0 ? '10%' : scanStep === 1 ? '25%' : scanStep === 2 ? '45%' : scanStep === 3 ? '60%' : scanStep === 4 ? '75%' : scanStep === 5 ? '90%' : '100%'}</span>
                  </div>
                  <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-500 ease-out"
                      style={{ width: `${scanStep === 0 ? 10 : scanStep === 1 ? 25 : scanStep === 2 ? 45 : scanStep === 3 ? 60 : scanStep === 4 ? 75 : scanStep === 5 ? 90 : 100}%` }}
                    ></div>
                  </div>
                </div>
              </div>

              {/* Steps checklist */}
              <div className="grid gap-3.5 max-w-lg mx-auto w-full">
                {[
                  { title: "Instance Handshake", desc: targetType === 'local_xml' ? "Verifying local XML file integrity" : "Establishing auth handshake with ServiceNow REST API" },
                  { title: "Schema Parser", desc: "Extracting metadata schemas & identifying components" },
                  { title: "AST Compilation", desc: "Parsing JavaScript scripts into Abstract Syntax Trees" },
                  { title: "Anti-Pattern Scanning", desc: "Searching for N+1 queries, sync GlideRecords, and loop vulnerabilities" },
                  { title: "Semantic Synthesis", desc: "Evaluating cross-component conditional overlaps & trigger timings" },
                  { title: "Telemetry Complete", desc: "Formulating health indices and packaging final report" }
                ].map((step, idx) => {
                  const isComplete = idx < scanStep;
                  const isActive = idx === scanStep;

                  return (
                    <div
                      key={idx}
                      className={`flex items-start gap-4 p-3 rounded-xl transition-all duration-300 ${isActive ? 'bg-primary/10 border border-primary/20 shadow-md' : 'bg-black/15 border border-transparent'
                        }`}
                    >
                      <div className="mt-0.5 flex-shrink-0">
                        {isComplete ? (
                          <div className="w-5 h-5 rounded-full bg-success/20 border border-success/40 flex items-center justify-center text-success animate-[scale-in_0.2s_ease-out]">
                            <svg className="w-2.5 h-2.5 fill-current" viewBox="0 0 20 20"><path d="M0 11l2-2 5 5L18 3l2 2L7 18z" /></svg>
                          </div>
                        ) : isActive ? (
                          <div className="w-5 h-5 rounded-full border border-primary/50 flex items-center justify-center relative">
                            <div className="w-2 h-2 rounded-full bg-primary animate-ping"></div>
                            <div className="w-1.5 h-1.5 bg-primary rounded-full absolute"></div>
                          </div>
                        ) : (
                          <div className="w-5 h-5 rounded-full border border-glass-border flex items-center justify-center text-text-3 font-mono text-[9px]">
                            {idx + 1}
                          </div>
                        )}
                      </div>
                      <div className="text-left">
                        <h5 className={`text-xs font-bold ${isActive ? 'text-white' : isComplete ? 'text-text-2' : 'text-text-3'}`}>
                          {step.title}
                        </h5>
                        <p className={`text-[10px] font-light mt-0.5 ${isActive ? 'text-primary-light font-sans' : 'text-text-3/60 font-sans'}`}>
                          {step.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Drawer preview logs */}
              <div className="clay-input p-4 text-left font-mono text-[9px] space-y-1.5 h-24 overflow-hidden flex flex-col justify-end relative bg-black/40">
                {/* Removed log shadow gradient */}
                {logs.slice(-3).map((log, idx) => (
                  <div key={idx} className={`truncate ${log.type === 'error' ? 'text-danger' : log.type === 'warn' ? 'text-warning' : log.type === 'success' ? 'text-success' : 'text-text-3'}`}>
                    {'>'} {log.text}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 3: Results & Inline AI */}
          {currentStep === 3 && !data && (
            <div className="clay-card p-10 text-center w-full max-w-2xl mx-auto mt-12 animate-fade-in-up">
              <div className="w-16 h-16 rounded-2xl bg-glass-surface flex items-center justify-center mx-auto mb-4 border border-glass-border">
                <ShieldAlert size={28} className="text-text-3" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">No Active Scan Session</h3>
              <p className="text-text-2 text-sm mb-6">Navigate to the Overview or start a new scan to view results.</p>
              <button onClick={() => resetScan()} className="clay-btn clay-btn-primary px-8 py-3">Start New Scan</button>
            </div>
          )}
          {currentStep === 3 && data && (
            <div className="animate-fade-in-up space-y-8 w-full">

              {/* No-Customizations Banner (fresh PDI) */}
              {data.hasNoCustomizations && (
                <div className="flex items-start gap-4 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-sm">
                  <span className="text-amber-400 mt-0.5 shrink-0">⚠</span>
                  <div>
                    <p className="font-semibold text-amber-300 mb-1">No customizations found on this instance</p>
                    <p className="text-amber-200/70 text-xs leading-relaxed">
                      This instance's <code className="font-mono bg-black/30 px-1 rounded">sys_update_xml</code> table is empty — there are no customer-created changes recorded. 
                      All {(data.brByTable ? Object.values(data.brByTable).flat().length : 0).toLocaleString()} records are out-of-the-box ServiceNow components.
                      <br /><br />
                      <strong className="text-amber-300">To analyze your custom code:</strong> Use the <strong>Local XML Upload</strong> option and upload your Update Set XML file, or run an <strong>App Scan</strong> scoped to your custom application.
                    </p>
                  </div>
                </div>
              )}

              {/* Minimal Stats Summary */}
              <details className="group bg-[#0a0a0a] border border-[#222] rounded-lg shadow-inner w-full">
                <summary className="flex items-center gap-3 p-3 cursor-pointer list-none select-none transition-colors hover:bg-[#111]">
                  <span className="text-white font-sans font-bold px-2 py-1 bg-[#222] rounded text-[10px] uppercase tracking-widest shrink-0">
                    Scanned
                  </span>
                  <span className="text-[#888] font-mono text-sm">
                    <strong className="text-white">{Object.values(data.stats || {}).reduce((a, b) => a + (b || 0), 0)}</strong> Total Components
                  </span>
                  <span className="text-[#555] text-[10px] ml-1 group-open:rotate-180 transition-transform">▼</span>

                  <div className="ml-auto flex items-center shrink-0">
                    <span className={`font-bold px-3 py-1 rounded text-[11px] uppercase tracking-wider ${unresolvedConflicts.length > 0 ? 'bg-danger/20 text-danger border border-danger/30' : 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'}`}>
                      {unresolvedConflicts.length} Conflicts Found
                    </span>
                  </div>
                </summary>

                <div className="p-4 border-t border-[#222] bg-[#111] flex flex-wrap gap-x-8 gap-y-4 rounded-b-lg text-xs font-mono">
                  <div className="flex flex-col gap-1">
                    <span className="text-[#555] uppercase text-[10px] font-bold tracking-widest">Logic</span>
                    <span className="text-white">{data.stats.businessRules || 0} <span className="text-[#888]">Business Rules</span></span>
                    <span className="text-white">{data.stats.scriptIncludes || 0} <span className="text-[#888]">Script Includes</span></span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[#555] uppercase text-[10px] font-bold tracking-widest">Client & UI</span>
                    <span className="text-white">{data.stats.clientScripts || 0} <span className="text-[#888]">Client Scripts</span></span>
                    <span className="text-white">{data.stats.uiPolicies || 0} <span className="text-[#888]">UI Policies</span></span>
                    <span className="text-white">{data.stats.uiActions || 0} <span className="text-[#888]">UI Actions</span></span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[#555] uppercase text-[10px] font-bold tracking-widest">Automation</span>
                    <span className="text-white">{data.stats.flows || 0} <span className="text-[#888]">Flows</span></span>
                    <span className="text-white">{data.stats.workflows || 0} <span className="text-[#888]">Workflows</span></span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[#555] uppercase text-[10px] font-bold tracking-widest">Data</span>
                    <span className="text-white">{data.stats.dataPolicies || 0} <span className="text-[#888]">Data Policies</span></span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[#555] uppercase text-[10px] font-bold tracking-widest">Integrations</span>
                    <span className="text-white">{data.stats.transformMaps || 0} <span className="text-[#888]">Transform Maps</span></span>
                  </div>
                </div>
              </details>
              {/* View Toggle & Actions */}
              <div className="flex flex-col md:flex-row justify-between items-center gap-4 mt-8">
                <div className="flex bg-[#111] p-1.5 rounded-xl border border-[#222] shadow-inner gap-1">
                  <button onClick={() => setResultTab('conflicts')} className={`px-5 py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest transition-all ${resultTab === 'conflicts' ? 'bg-[#222] text-white shadow' : 'text-[#666] hover:text-[#aaa]'}`}>Conflicts List</button>
                  <button onClick={() => setResultTab('table_probe')} className={`px-5 py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest transition-all ${resultTab === 'table_probe' ? 'bg-[#222] text-primary shadow' : 'text-[#666] hover:text-[#aaa]'}`}>Table AI Probe</button>
                  <button onClick={() => setResultTab('security_scan')} className={`px-5 py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest transition-all ${resultTab === 'security_scan' ? 'bg-danger/20 text-danger border border-danger/30 shadow' : 'text-[#666] hover:text-danger'}`}><ShieldAlert size={14} className="inline mr-1 mb-0.5" /> Security Check</button>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      if (!unresolvedConflicts.length) return toast.error('No conflicts to export');
                      const headers = 'Severity,Component,Table,Impact,Recommended Fix\n';
                      const rows = unresolvedConflicts.map(c => `"${c.severityScore}","${c.items.join(', ')}","${c.table}","${(c.impact || c.description.plain || '').replace(/"/g, '""')}","${(c.resolution || '').replace(/"/g, '""')}"`).join('\n');
                      const blob = new Blob([headers + rows], { type: 'text/csv' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `scan_results_${new Date().getTime()}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                      toast.success('CSV Exported Successfully');
                    }}
                    className="flex items-center gap-2 bg-[#111] hover:bg-[#222] border border-[#333] text-white px-4 py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest transition-all"
                  >
                    <Download size={14} /> CSV
                  </button>
                  <button
                    onClick={() => {
                      toast.loading('Preparing PDF...', { id: 'pdf-toast' });
                      setTimeout(() => {
                        window.print();
                        toast.success('PDF Ready', { id: 'pdf-toast' });
                      }, 500);
                    }}
                    className="flex items-center gap-2 bg-[#111] hover:bg-[#222] border border-[#333] text-white px-4 py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest transition-all"
                  >
                    <Download size={14} /> PDF
                  </button>
                </div>
              </div>


              {resultTab === 'security_scan' && (
                <div className="clay-card p-8 space-y-6 animate-fade-in">
                  <div className="flex flex-col md:flex-row justify-between items-center gap-4 border-b border-glass-border pb-4">
                    <h3 className="text-xl font-bold text-white flex items-center gap-2"><ShieldAlert size={20} className="text-danger" /> Security & Best Practices Scan</h3>
                    <div className="flex gap-4 items-center">
                      <select value={selectedTable} onChange={(e) => setSelectedTable(e.target.value)} className="clay-input px-4 py-2 font-mono text-sm appearance-none outline-none">
                        {Array.from(new Set([...Object.keys(data.brByTable || {}), ...Object.keys(data.upByTable || {}), ...Object.keys(data.csByTable || {})])).sort().map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      <button
                        onClick={runSecurityScan}
                        disabled={securityScanLoading}
                        className="clay-btn bg-danger/20 text-danger hover:bg-danger/30 hover:text-red-400 border border-danger/40 px-4 py-2 text-xs tracking-wider uppercase flex items-center gap-2"
                      >
                        {securityScanLoading ? <Loader2 size={14} className="animate-spin" /> : <ShieldAlert size={14} />}
                        {securityScanLoading ? 'Scanning...' : 'Run Security Scan'}
                      </button>
                    </div>
                  </div>

                  {securityScanData ? (
                    <div className="space-y-6">
                      <div className="clay-input p-6 border border-glass-border">
                        <div className="text-sm font-light text-text-1 leading-relaxed">
                          <TypewriterText text={securityScanData.summary} />
                        </div>
                      </div>
                      <div className="grid gap-6">
                        {securityScanData.vulnerabilities?.map((vuln, idx) => (
                          <div key={idx} className={`clay-card p-6 flex flex-col gap-3 border ${vuln.severity === 'High' ? 'border-danger/40 bg-danger/5' : vuln.severity === 'Medium' ? 'border-warning/40 bg-warning/5' : 'border-primary/40 bg-primary/5'}`}>
                            <div className="flex justify-between items-center">
                              <h4 className="text-base font-bold text-white flex items-center gap-2">
                                {vuln.severity === 'High' && <AlertTriangle size={16} className="text-danger" />}
                                {vuln.componentName}
                              </h4>
                              <span className={`text-[10px] uppercase font-bold px-3 py-1 rounded-full border ${vuln.severity === 'High' ? 'bg-danger/10 text-danger border-danger/20' : vuln.severity === 'Medium' ? 'bg-warning/10 text-warning border-warning/20' : 'bg-primary/10 text-primary border-primary/20'}`}>{vuln.severity} Severity</span>
                            </div>
                            <div className="text-sm text-text-2 font-mono"><span className="text-white font-bold">Type:</span> {vuln.type}</div>
                            <div className="text-sm text-text-3 font-light">{vuln.description}</div>
                            <div className="mt-3 pt-3 border-t border-glass-border">
                              <span className="text-[10px] uppercase font-bold text-success block mb-1">Remediation:</span>
                              <div className="text-xs text-text-2 font-light">{vuln.remediation}</div>
                            </div>
                          </div>
                        ))}
                        {(!securityScanData.vulnerabilities || securityScanData.vulnerabilities.length === 0) && (
                          <div className="text-center p-8 text-success font-mono border border-success/30 rounded-xl bg-success/10">
                            No critical security vulnerabilities found on this table!
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-center text-text-3 font-light text-sm p-8 border border-dashed border-glass-border rounded-xl">
                      Select a table and run the security scan to detect vulnerabilities, hardcoded secrets, and best-practice violations.
                    </div>
                  )}
                </div>
              )}

              {resultTab === 'table_probe' && (
                <div className="clay-card p-8 space-y-6">
                  <div className="flex flex-col md:flex-row justify-between items-center gap-4">
                    <h3 className="text-xl font-bold text-white flex items-center gap-2"><BrainCircuit size={20} className="text-primary" /> AI Table Level Probe</h3>
                    <div className="flex gap-3 items-center">
                      <select value={selectedTable} onChange={(e) => setSelectedTable(e.target.value)} className="clay-input px-4 py-2 font-mono text-sm appearance-none outline-none">
                        {Array.from(new Set([...Object.keys(data.brByTable || {}), ...Object.keys(data.upByTable || {}), ...Object.keys(data.csByTable || {})])).sort().map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      <button
                        onClick={runAILogicProbe}
                        disabled={probeLoading || fixLoading}
                        className="clay-btn px-4 py-2 text-xs tracking-wider uppercase flex items-center gap-2"
                      >
                        {probeLoading ? <BrainCircuit size={14} className="animate-pulse" /> : <Fingerprint size={14} />}
                        {probeLoading ? 'Probing...' : 'Run Probe'}
                      </button>
                      <button
                        onClick={runAIFixRecommendation}
                        disabled={probeLoading || fixLoading}
                        className="clay-btn clay-btn-primary px-4 py-2 text-xs tracking-wider uppercase flex items-center gap-2"
                      >
                        {fixLoading && !isBulkFix ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}
                        {fixLoading && !isBulkFix ? 'Refactoring...' : 'Fix Table'}
                      </button>
                    </div>
                  </div>
                  {aiProbeError && <div className="clay-input bg-danger/10 p-4 border border-danger/30 text-danger text-sm rounded-xl">{aiProbeError}</div>}

                  {probeLoading ? (
                    <div className="clay-input p-8 md:p-12 flex flex-col gap-8 border border-primary/20 rounded-2xl bg-black/40 overflow-hidden relative">

                      <div className="flex flex-col md:flex-row justify-between items-center gap-4 z-10 pb-4 border-b border-glass-border">
                        <div className="flex items-center gap-4">
                          <div className="relative w-12 h-12 flex items-center justify-center rounded-xl bg-primary/10 border border-primary/30">
                            <BrainCircuit size={24} className="text-primary animate-pulse" />
                            <div className="absolute inset-0 rounded-xl bg-primary/20 animate-ping opacity-75"></div>
                          </div>
                          <div className="text-left">
                            <h4 className="text-base font-bold text-white tracking-wide uppercase">Cognitive Synthesis Engaged</h4>
                            <p className="text-xs text-text-3 font-mono">Gemini ServiceNow logic engine online</p>
                          </div>
                        </div>
                        <div className="w-full md:w-48">
                          <div className="flex justify-between text-[10px] font-mono text-text-3 mb-1">
                            <span>PROGRESS</span>
                            <span>{probeStep === 0 ? '20%' : probeStep === 1 ? '45%' : probeStep === 2 ? '70%' : probeStep === 3 ? '90%' : '100%'}</span>
                          </div>
                          <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary transition-all duration-700 ease-out"
                              style={{ width: `${probeStep === 0 ? 20 : probeStep === 1 ? 45 : probeStep === 2 ? 70 : probeStep === 3 ? 90 : 100}%` }}
                            ></div>
                          </div>
                        </div>
                      </div>

                      {/* Diagnostic Checklist */}
                      <div className="grid gap-4 z-10 max-w-xl mx-auto w-full">
                        {[
                          { title: "Schema Abstraction", desc: "Extracting DB schemas & component definitions into LLM context" },
                          { title: "Condition Overlap Analysis", desc: "Parsing business rule condition strings for overlapping triggers" },
                          { title: "AST & Call-Chain Mapping", desc: "Tracing script calls and resolving database transaction paths" },
                          { title: "Cross-Layer Evaluation", desc: "Cross-referencing ACL permissions & Client/Server states" },
                          { title: "Synthesis Finalization", desc: "Correlating overlaps and generating remediation blueprints" }
                        ].map((step, idx) => {
                          const isComplete = idx < probeStep;
                          const isActive = idx === probeStep;
                          return (
                            <div
                              key={idx}
                              className={`flex items-start gap-4 p-3 rounded-xl transition-all duration-300 ${isActive ? 'bg-primary/10 border border-primary/20 shadow-md' : 'bg-black/15 border border-transparent'
                                }`}
                            >
                              <div className="mt-0.5 flex-shrink-0">
                                {isComplete ? (
                                  <div className="w-5 h-5 rounded-full bg-success/20 border border-success/40 flex items-center justify-center text-success animate-[scale-in_0.2s_ease-out]">
                                    <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20"><path d="M0 11l2-2 5 5L18 3l2 2L7 18z" /></svg>
                                  </div>
                                ) : isActive ? (
                                  <div className="w-5 h-5 rounded-full border border-primary/50 flex items-center justify-center relative">
                                    <div className="w-2.5 h-2.5 rounded-full bg-primary animate-ping"></div>
                                    <div className="w-2 h-2 rounded-full bg-primary absolute"></div>
                                  </div>
                                ) : (
                                  <div className="w-5 h-5 rounded-full border border-glass-border flex items-center justify-center text-text-3 font-mono text-[9px]">
                                    {idx + 1}
                                  </div>
                                )}
                              </div>
                              <div className="text-left">
                                <h5 className={`text-xs font-bold ${isActive ? 'text-white' : isComplete ? 'text-text-2' : 'text-text-3'}`}>
                                  {step.title}
                                </h5>
                                <p className={`text-[10px] font-light mt-0.5 ${isActive ? 'text-primary-light' : 'text-text-3/70'}`}>
                                  {step.desc}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : fixLoading && !isBulkFix ? (
                    <div className="clay-input p-8 flex flex-col gap-6 border border-primary/30 rounded-2xl bg-black/60 overflow-hidden relative animate-fade-in">
                      <div className="flex flex-col md:flex-row justify-between items-center gap-4 z-10 pb-4 border-b border-glass-border">
                        <div className="flex items-center gap-4">
                          <div className="relative w-12 h-12 flex items-center justify-center rounded-xl bg-primary/10 border border-primary/30">
                            <BrainCircuit size={24} className="text-primary animate-pulse" />
                            <div className="absolute inset-0 rounded-xl bg-primary/20 animate-ping opacity-75"></div>
                          </div>
                          <div className="text-left">
                            <h4 className="text-base font-bold text-white tracking-wide uppercase">Autonomous Agent Online</h4>
                            <p className="text-xs text-text-3 font-mono">Reasoning & Resolving in Real-time</p>
                          </div>
                        </div>
                      </div>

                      {/* Dynamic Agent Terminal */}
                      <div className="bg-[#0a0a0f] p-4 rounded-xl border border-glass-border font-mono text-xs overflow-y-auto max-h-[400px] flex flex-col gap-2 relative shadow-inner">
                        <div className="sticky top-0 bg-[#0a0a0f]/90 pb-2 mb-2 border-b border-white/5 backdrop-blur z-10 flex justify-between items-center text-text-3">
                           <span>AGENT TERMINAL // RUNTIME LOGS</span>
                           <span className="flex items-center gap-2">
                              <Loader2 size={12} className="animate-spin text-primary" /> IN PROGRESS
                           </span>
                        </div>
                        {agentTranscript.length === 0 && (
                           <div className="text-text-3/50 italic animate-pulse">Initializing connection to Google GenAI Agent...</div>
                        )}
                        {agentTranscript.map((log, i) => {
                          let colorClass = "text-text-2";
                          if (log.type === 'action') colorClass = "text-warning font-bold";
                          if (log.type === 'observation') colorClass = "text-primary/90 pl-4 border-l-2 border-primary/30";
                          if (log.type === 'success') colorClass = "text-success font-bold";
                          return (
                            <div key={i} className={`animate-fade-in-up ${colorClass}`}>
                              {log.type === 'action' && <span className="mr-2">{'>'}</span>}
                              {log.message}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ) : (aiProbeData || tableFixData) ? (
                    <div className="space-y-6">
                      {/* Sub-tab Selector */}
                      <div className="flex justify-center border-b border-glass-border pb-4">
                        <div className="clay-input flex p-1 rounded-xl">
                          {aiProbeData && (
                            <button
                              onClick={() => setActiveAITab('probe')}
                              className={`px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 ${activeAITab === 'probe' ? 'bg-primary text-white shadow-lg' : 'text-text-3 hover:text-white'}`}
                            >
                              <Fingerprint size={14} /> Probe Report
                            </button>
                          )}
                          {tableFixData && (
                            <button
                              onClick={() => setActiveAITab('remediation')}
                              className={`px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 ${activeAITab === 'remediation' ? 'bg-success text-white shadow-lg' : 'text-text-3 hover:text-white'}`}
                            >
                              <Wrench size={14} /> Automated Remediation
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Probe Report Tab Content */}
                      {activeAITab === 'probe' && aiProbeData && (
                        <div className="space-y-6 animate-fade-in">
                          <div className="clay-input p-6 border border-glass-border">
                            <div className="flex justify-between items-center mb-4">
                              <span className="text-xs uppercase font-bold text-text-3">Synthesis Report</span>
                              {aiProbeData.overallHealthLabel && <span className="text-[10px] uppercase font-bold border border-success/30 text-success px-3 py-1 rounded-full bg-success/10">{aiProbeData.overallHealthLabel}</span>}
                            </div>
                            <div className="text-sm font-light text-text-1 leading-relaxed">
                              <TypewriterText text={typeof aiProbeData === 'string' ? aiProbeData : (aiProbeData.explanation || JSON.stringify(aiProbeData, null, 2))} />
                            </div>
                          </div>

                          {/* Passed & Manual Review Grid */}
                          {aiProbeData && typeof aiProbeData === 'object' && ((aiProbeData.passedChecks && aiProbeData.passedChecks.length > 0) ||
                            (aiProbeData.manualReviewRecommendations && aiProbeData.manualReviewRecommendations.length > 0)) && (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 animate-fade-in">
                                {/* Passed Integrity Checks */}
                                {aiProbeData.passedChecks && aiProbeData.passedChecks.length > 0 && (
                                  <div className="clay-card p-6 border-success/20 bg-success/5 flex flex-col justify-between">
                                    <div>
                                      <h4 className="text-sm font-semibold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
                                        <CheckCircle size={16} className="text-success" /> Passed Integrity Audits
                                      </h4>
                                      <ul className="space-y-3">
                                        {aiProbeData.passedChecks.map((check, idx) => (
                                          <li key={idx} className="flex gap-2.5 items-start text-xs font-light text-text-2">
                                            <span className="w-1.5 h-1.5 rounded-full bg-success mt-1.5 shrink-0"></span>
                                            <span className="leading-normal">{check}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  </div>
                                )}

                                {/* Manual Review Recommendations */}
                                {aiProbeData.manualReviewRecommendations && aiProbeData.manualReviewRecommendations.length > 0 && (
                                  <div className="clay-card p-6 border-warning/20 bg-warning/5 flex flex-col justify-between">
                                    <div>
                                      <h4 className="text-sm font-semibold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
                                        <AlertTriangle size={16} className="text-warning" /> Human Analysis Required
                                      </h4>
                                      <ul className="space-y-3">
                                        {aiProbeData.manualReviewRecommendations.map((rec, idx) => (
                                          <li key={idx} className="flex gap-2.5 items-start text-xs font-light text-text-2">
                                            <span className="w-1.5 h-1.5 rounded-full bg-warning mt-1.5 shrink-0"></span>
                                            <span className="leading-normal">{rec}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                          {/* Render AI Discovered Anomalies */}
                          {aiGeneratedConflicts.length > 0 && (
                            <div className="mt-8 space-y-6 animate-fade-in">
                              <h4 className="text-lg font-bold text-white flex items-center gap-2"><Sparkles size={18} className="text-primary" /> AI Discovered Anomalies</h4>
                              {aiGeneratedConflicts.filter(c => c.table === selectedTable).map(c => (
                                <div key={c.originalIndex} className="clay-card p-6 border-primary/20 bg-primary/5">
                                  <div className="flex items-start gap-4 mb-4">
                                    <div className="mt-1 p-2 rounded-xl bg-primary/20 text-primary">
                                      <BrainCircuit size={20} />
                                    </div>
                                    <div>
                                      <h5 className="text-lg font-bold text-white mb-1">{c.type}</h5>
                                      <span className="text-[10px] uppercase font-bold px-3 py-1 rounded-full bg-primary/20 text-primary">Deep Logic Conflict</span>
                                    </div>
                                  </div>
                                  <div className="clay-input p-4 border border-transparent">
                                    <p className="text-sm text-text-1 font-light leading-relaxed">{c.description?.dev || c.description}</p>
                                  </div>
                                  <div className="mt-4 pt-4 border-t border-glass-border">
                                    <p className="text-xs text-text-3 italic">Note: Auto-fix is currently unsupported for deep AI-inferred logic overlaps. Manual remediation is required based on the synthesis above.</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Automated Remediation Tab Content */}
                      {activeAITab === 'remediation' && tableFixData && (
                        <div className="space-y-6 animate-fade-in">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-glass-border pb-4">
                            <div>
                              <h4 className="text-base font-semibold text-white flex items-center gap-2">
                                <Wrench size={16} className="text-success" /> AI Table Remediation: <span className="font-mono text-primary">{selectedTable}</span>
                              </h4>
                              <p className="text-xs text-text-3 mt-1">Review the changes below before deploying to ServiceNow.</p>
                            </div>

                            <div className="flex flex-wrap gap-2.5">
                              <button
                                onClick={() => downloadUpdateSet(tableFixData.refactoredItems || [], `${selectedTable} AI Fixes`)}
                                className="clay-btn px-4 py-2 text-xs flex items-center gap-2"
                              >
                                <Download size={14} /> Download XML Update Set
                              </button>
                            </div>
                          </div>

                          <div className="clay-input p-5 text-sm font-light text-text-1">
                            <TypewriterText text={tableFixData.explanation} />
                          </div>

                          <div className="space-y-6">
                            {tableFixData.refactoredItems?.map((ref, idx) => {
                              const originalItem = [
                                ...(data.brByTable[selectedTable] || []),
                                ...(data.upByTable[selectedTable] || []),
                                ...(data.csByTable[selectedTable] || [])
                              ].find(item => item.sys_id === ref.sys_id);

                              const originalScript = originalItem ? (originalItem.script || originalItem.script_true || '') : '';

                              return (
                                <div key={idx} className="clay-card p-0 border border-transparent overflow-hidden">
                                  <div className="px-6 py-4 bg-white/5 border-b border-glass-border flex flex-wrap justify-between items-center gap-4">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-semibold text-white font-mono">{ref.name}</span>
                                    </div>
                                    <div className="flex items-center gap-3">
                                      <button
                                        onClick={() => generateATFTest(ref)}
                                        disabled={atfLoading[ref.sys_id]}
                                        className="clay-btn px-3 py-1 text-[10px] bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500/30 flex items-center gap-1.5"
                                      >
                                        {atfLoading[ref.sys_id] ? <Loader2 size={12} className="animate-spin" /> : <FileCode2 size={12} />}
                                        {atfLoading[ref.sys_id] ? 'Generating...' : 'Generate ATF Test'}
                                      </button>
                                      <div className="clay-input flex p-0.5 rounded-lg text-[10px]">
                                        <button
                                          onClick={() => setViewModes(prev => ({ ...prev, [ref.sys_id]: 'diff' }))}
                                          className={`px-3 py-1 rounded transition-all cursor-pointer font-bold ${(!viewModes[ref.sys_id] || viewModes[ref.sys_id] === 'diff') ? 'bg-primary text-white shadow' : 'text-text-3 hover:text-white'}`}
                                        >
                                          Diff
                                        </button>
                                        <button
                                          onClick={() => setViewModes(prev => ({ ...prev, [ref.sys_id]: 'editor' }))}
                                          className={`px-3 py-1 rounded transition-all cursor-pointer font-bold ${(viewModes[ref.sys_id] === 'editor') ? 'bg-primary text-white shadow' : 'text-text-3 hover:text-white'}`}
                                        >
                                          Editor
                                        </button>
                                      </div>
                                      <CopyButton text={ref.newScript} />
                                      <span className="text-[10px] font-mono uppercase bg-black/40 text-text-3 px-2 py-0.5 rounded border border-glass-border">{ref.table.replace('sys_', '').replace('_', ' ')}</span>
                                    </div>
                                  </div>
                                  <div className="p-6">
                                    {viewModes[ref.sys_id] === 'editor' ? (
                                      <SandboxEditor code={ref.newScript} name={ref.name} table={ref.table} />
                                    ) : (
                                      <DiffViewer oldCode={originalScript} newCode={ref.newScript} />
                                    )}
                                  </div>

                                  {/* ATF Test Results Drawer */}
                                  {atfData[ref.sys_id] && (
                                    <div className="bg-[#121217] border-t border-glass-border p-6 animate-fade-in">
                                      <div className="flex items-center justify-between mb-4">
                                        <h5 className="text-sm font-bold text-white flex items-center gap-2"><FileCode2 size={16} className="text-indigo-400" /> AI-Generated ATF Suite</h5>
                                        <div className="flex items-center gap-4">
                                          <button onClick={() => runATFTest(ref)} disabled={atfRunning[ref.sys_id]} className="text-[10px] uppercase tracking-wider text-emerald-400 hover:text-emerald-300 font-bold underline flex items-center gap-1 disabled:opacity-50">
                                            {atfRunning[ref.sys_id] ? <Loader2 size={12} className="animate-spin" /> : <PlayCircle size={12} />}
                                            {atfRunning[ref.sys_id] ? 'Running...' : 'Run Test'}
                                          </button>
                                          <button onClick={() => downloadUpdateSet([{ sys_id: ref.sys_id + '_atf', table: 'sys_atf_test', name: atfData[ref.sys_id].testName, newScript: atfData[ref.sys_id].xmlPayload }], `ATF_${ref.name}`)} className="text-[10px] uppercase tracking-wider text-indigo-400 hover:text-indigo-300 font-bold underline flex items-center gap-1">
                                            <Download size={12} /> Download ATF XML
                                          </button>
                                        </div>
                                      </div>
                                      <p className="text-xs text-text-3 font-light leading-relaxed mb-4">{atfData[ref.sys_id].explanation}</p>
                                      <div className="space-y-3">
                                        {atfData[ref.sys_id].steps?.map((step, sidx) => (
                                          <div key={sidx} className="flex gap-3 items-start bg-black/40 p-3 rounded-lg border border-glass-border/50 relative overflow-hidden">
                                            {/* Results Status Background */}
                                            {atfRunResults[ref.sys_id]?.status === 'passed' && (
                                              <div className="absolute inset-0 bg-emerald-500/5 animate-fade-in pointer-events-none"></div>
                                            )}
                                            <div className="w-6 h-6 shrink-0 bg-indigo-500/10 text-indigo-400 rounded-full flex items-center justify-center text-[10px] font-bold border border-indigo-500/20 z-10">{step.order}</div>
                                            <div className="z-10 flex-1">
                                              <div className="flex items-center justify-between">
                                                <div className="text-xs font-bold text-text-1 mb-1">{step.stepConfig}</div>
                                                {atfRunResults[ref.sys_id]?.status === 'passed' && (
                                                  <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 animate-fade-in-up">
                                                    <CheckCircle size={10} /> Passed
                                                  </div>
                                                )}
                                              </div>
                                              <div className="text-[10px] text-text-3">{step.description}</div>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                      {atfRunResults[ref.sys_id] && (
                                        <div className="mt-4 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg flex items-center justify-between animate-fade-in-up">
                                          <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
                                            <CheckCircle size={14} /> {atfRunResults[ref.sys_id].message}
                                          </div>
                                          <div className="text-[10px] text-emerald-500/70 font-mono">Duration: {atfRunResults[ref.sys_id].duration}</div>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                </div>
                              );
                            })}

                            {(!tableFixData.refactoredItems || tableFixData.refactoredItems.length === 0) && (
                              <div className="clay-card p-10 flex flex-col items-center justify-center text-center animate-fade-in border-glass-border bg-black/20">
                                <div className="w-12 h-12 rounded-full bg-white/5 border border-glass-border flex items-center justify-center mb-4">
                                  <ShieldAlert size={24} className="text-text-3" />
                                </div>
                                <h3 className="text-md font-bold text-white mb-1">Systems Optimal</h3>
                                <p className="text-xs text-text-3 font-light">No scripts on this table require AI remediation.</p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center text-text-3 font-light text-sm p-8 border border-dashed border-glass-border rounded-xl">
                      Select a table and run probe or fix to synthesize a holistic logic map.
                    </div>
                  )}
                </div>
              )}


              {resultTab === 'conflicts' && (
                <div className="space-y-6">

                  {unresolvedConflicts.length > 0 && (
                    <div className="clay-card p-5 border border-glass-border bg-black/10 space-y-4">
                      {/* Search and Sort row */}
                      <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
                        {/* Search input */}
                        <div className="relative w-full md:w-1/2">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-text-3">
                            <Search size={14} />
                          </span>
                          <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by title, table, description..."
                            className="w-full clay-input pl-10 pr-8 py-2.5 text-xs outline-none focus:border-primary/50 text-white placeholder-text-3"
                          />
                          {searchTerm && (
                            <button
                              onClick={() => setSearchTerm('')}
                              className="absolute inset-y-0 right-0 pr-3 flex items-center text-text-3 hover:text-white"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>

                        {/* Actions & Sort */}
                        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest pl-2">Sort</span>
                            <select
                              value={conflictSortBy}
                              onChange={(e) => setConflictSortBy(e.target.value)}
                              className="clay-input px-3 py-2 text-xs outline-none bg-black/30 cursor-pointer"
                            >
                              <option value="severity-high">Severity (High to Low)</option>
                              <option value="severity-low">Severity (Low to High)</option>
                              <option value="table-asc">Table (A-Z)</option>
                            </select>
                          </div>

                          <div className="flex gap-2">
                            <button
                              onClick={() => {
                                if (selectedConflicts.size === filteredConflicts.length && filteredConflicts.length > 0) {
                                  setSelectedConflicts(new Set());
                                } else {
                                  setSelectedConflicts(new Set(filteredConflicts.map(c => c.originalIndex)));
                                }
                              }}
                              className="clay-btn px-4 py-2 bg-black/40 text-xs font-bold uppercase tracking-wider text-white border border-glass-border cursor-pointer flex items-center gap-1.5"
                            >
                              {selectedConflicts.size === filteredConflicts.length && filteredConflicts.length > 0 ? 'Deselect All' : 'Select All'}
                            </button>
                            <button
                              onClick={runBulkAIFixRecommendation}
                              disabled={fixLoading}
                              className="clay-btn px-4 py-2 bg-success text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5 cursor-pointer"
                            >
                              {fixLoading && isBulkFix ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle size={12} />}
                              {selectedConflicts.size > 0 ? `Bulk Auto-Remediate Selected (${selectedConflicts.size})` : 'Bulk Auto-Remediate All'}
                            </button>
                          </div>
                          <p className="text-[10px] text-text-3 font-light mt-2 max-w-sm text-right self-end">
                            * AI-generated code fixes are predictive and may contain errors. Please review and test in a subprod environment before deploying to production.
                          </p>
                        </div>
                      </div>

                      {/* Filters row */}
                      <div className="flex flex-wrap items-center gap-6 pt-3 border-t border-glass-border/30">
                        {/* Severity Filter Pills */}
                        <div className="flex items-center gap-2">
                          <span className="text-[9px] uppercase font-bold text-text-3 tracking-wider">Severity:</span>
                          <div className="flex gap-1.5">
                            {['all', 'high', 'medium', 'low'].map(s => {
                              const active = severityFilter === s;
                              return (
                                <button
                                  key={s}
                                  onClick={() => setSeverityFilter(s)}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all border cursor-pointer ${active
                                      ? s === 'high' ? 'bg-danger/20 border-danger/40 text-danger'
                                        : s === 'medium' ? 'bg-warning/20 border-warning/40 text-warning'
                                          : s === 'low' ? 'bg-success/20 border-success/40 text-success'
                                            : 'bg-primary/20 border-primary/40 text-primary'
                                      : 'bg-white/5 border-transparent text-text-3 hover:text-text-2 hover:bg-white/10'
                                    }`}
                                >
                                  {s}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Category Filter Dropdown */}
                        <div className="flex items-center gap-2">
                          <span className="text-[9px] uppercase font-bold text-text-3 tracking-wider">Category:</span>
                          <select
                            value={categoryFilter}
                            onChange={(e) => setCategoryFilter(e.target.value)}
                            className="clay-input px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider outline-none bg-black/30 cursor-pointer"
                          >
                            <option value="all">All Categories</option>
                            {availableCategories.map(cat => (
                              <option key={cat} value={cat}>{cat}</option>
                            ))}
                          </select>
                        </div>

                        {/* Results Count telemetry */}
                        <div className="ml-auto text-[10px] font-mono text-text-3">
                          Showing <span className="text-white font-bold">{filteredConflicts.length}</span> of <span className="text-white">{unresolvedConflicts.length}</span> conflicts
                          {(searchTerm || severityFilter !== 'all' || categoryFilter !== 'all') && (
                            <button
                              onClick={() => {
                                setSearchTerm('');
                                setSeverityFilter('all');
                                setCategoryFilter('all');
                              }}
                              className="ml-3 text-primary hover:text-white font-bold underline bg-transparent border-none cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Bulk Auto-Fix Loading State */}
                  {fixLoading && isBulkFix && (
                    <div className="clay-input p-8 md:p-12 flex flex-col gap-8 border border-success/20 rounded-2xl bg-black/40 overflow-hidden relative animate-fade-in">

                      <div className="flex flex-col md:flex-row justify-between items-center gap-4 z-10 pb-4 border-b border-glass-border">
                        <div className="flex items-center gap-4">
                          <div className="relative w-12 h-12 flex items-center justify-center rounded-xl bg-success/10 border border-success/30">
                            <Wrench size={24} className="text-success animate-pulse" />
                            <div className="absolute inset-0 rounded-xl bg-success/20 animate-ping opacity-75"></div>
                          </div>
                          <div className="text-left">
                            <h4 className="text-base font-bold text-white tracking-wide uppercase">Refactoring Engine Engaged</h4>
                            <p className="text-xs text-text-3 font-mono">Gemini ServiceNow optimization engine online</p>
                          </div>
                        </div>
                        <div className="w-full md:w-48">
                          <div className="flex justify-between text-[10px] font-mono text-text-3 mb-1">
                            <span>PROGRESS</span>
                            <span>{fixStep === 0 ? '20%' : fixStep === 1 ? '45%' : fixStep === 2 ? '70%' : fixStep === 3 ? '90%' : '100%'}</span>
                          </div>
                          <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-success transition-all duration-700 ease-out"
                              style={{ width: `${fixStep === 0 ? 20 : fixStep === 1 ? 45 : fixStep === 2 ? 70 : fixStep === 3 ? 90 : 100}%` }}
                            ></div>
                          </div>
                        </div>
                      </div>

                      {/* Diagnostic Checklist */}
                      <div className="grid gap-4 z-10 max-w-xl mx-auto w-full">
                        {[
                          { title: "Script Extraction", desc: "Retrieving script contents for all conflicting components" },
                          { title: "Gemini Bulk Optimization", desc: "Analyzing cross-component conflicts and refactoring scripts" },
                          { title: "AST & Syntax Validation", desc: "Verifying ES5/ES6 ServiceNow compatibility constraints" },
                          { title: "Blueprint Synthesis", desc: "Assembling optimized scripts and XML payloads" },
                          { title: "Packaging Complete", desc: "Generating final bulk auto-fix deployment blueprint" }
                        ].map((step, idx) => {
                          const isComplete = idx < fixStep;
                          const isActive = idx === fixStep;
                          return (
                            <div
                              key={idx}
                              className={`flex items-start gap-4 p-3 rounded-xl transition-all duration-300 ${isActive ? 'bg-success/10 border border-success/20 shadow-md' : 'bg-black/15 border border-transparent'
                                }`}
                            >
                              <div className="mt-0.5 flex-shrink-0">
                                {isComplete ? (
                                  <div className="w-5 h-5 rounded-full bg-success/20 border border-success/40 flex items-center justify-center text-success animate-[scale-in_0.2s_ease-out]">
                                    <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20"><path d="M0 11l2-2 5 5L18 3l2 2L7 18z" /></svg>
                                  </div>
                                ) : isActive ? (
                                  <div className="w-5 h-5 rounded-full border border-success/50 flex items-center justify-center relative">
                                    <div className="w-2.5 h-2.5 rounded-full bg-success animate-ping"></div>
                                    <div className="w-2 h-2 rounded-full bg-success absolute"></div>
                                  </div>
                                ) : (
                                  <div className="w-5 h-5 rounded-full border border-glass-border flex items-center justify-center text-text-3 font-mono text-[9px]">
                                    {idx + 1}
                                  </div>
                                )}
                              </div>
                              <div className="text-left">
                                <h5 className={`text-xs font-bold ${isActive ? 'text-white' : isComplete ? 'text-text-2' : 'text-text-3'}`}>
                                  {step.title}
                                </h5>
                                <p className={`text-[10px] font-light mt-0.5 ${isActive ? 'text-success/80' : 'text-text-3/70'}`}>
                                  {step.desc}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Bulk Auto-Fix Blueprint Report */}
                  {tableFixData && (
                    <div className="clay-card p-8 border-success/30 bg-success/5 animate-fade-in space-y-6">
                      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-glass-border pb-4">
                        <div className="flex items-center gap-3">
                          <div className="p-2 rounded-xl bg-success/20 text-success">
                            <Wrench size={24} />
                          </div>
                          <div>
                            <h4 className="text-lg font-bold text-white">Bulk Optimization Blueprint</h4>
                            <p className="text-xs text-text-3 font-mono">Gemini-engineered solutions ready for deployment</p>
                          </div>
                        </div>
                        <div className="flex gap-3">
                          <button
                            onClick={() => downloadUpdateSet(tableFixData.refactoredItems || [], 'Bulk_Optimizations')}
                            className="clay-btn px-4 py-2 text-xs flex items-center gap-2"
                          >
                            <Download size={14} /> Download XML
                          </button>
                          <button
                            onClick={handleDeployAllTableFixes}
                            disabled={isDeploying || isOfflineMode || targetType === 'local_xml'}
                            className="clay-btn clay-btn-primary px-4 py-2 text-xs flex items-center gap-2"
                          >
                            {isDeploying ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                            {isDeploying ? 'Deploying...' : isOfflineMode ? 'Offline' : 'Deploy All to Instance'}
                          </button>
                        </div>
                      </div>

                      <div className="clay-input p-5 text-sm font-light text-text-1">
                        <TypewriterText text={tableFixData.explanation} />
                      </div>

                      <div className="space-y-4">
                        <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest block">Refactored Components ({tableFixData.refactoredItems?.length || 0})</span>
                        <div className="flex flex-col gap-4">
                          {(tableFixData.refactoredItems || []).map((ref, idx) => {
                            const deploymentStatus = deployingItems[ref.sys_id];

                            // Use memoized component map for O(1) lookup to eliminate CPU lag
                            const orig = componentMap[ref.sys_id];
                            const origScript = orig ? (orig.script || orig.script_true || '') : '';

                            // Default to collapsed ('none') to prevent heavy diff-rendering from lagging the browser
                            const viewMode = viewModes[`bulk_${ref.sys_id}`] || 'none';
                            const isExpanded = viewMode === 'diff' || viewMode === 'editor';

                            return (
                              <div key={idx} className="clay-input rounded-xl overflow-hidden bg-black/25">
                                <div className="p-4 flex justify-between items-center border-b border-glass-border">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-3">
                                      <h3 className="text-sm font-bold text-white truncate flex items-center gap-2">
                                        <FileCode size={14} className="text-primary" /> {ref.name}
                                      </h3>
                                      <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30 tracking-wider">
                                        {ref.table}
                                      </span>
                                      {deploymentStatus === 'success' && (
                                        <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded-full bg-success/20 text-success tracking-wider flex items-center gap-1"><CheckCircle size={10} /> Deployed</span>
                                      )}
                                      {deploymentStatus === 'failed' && (
                                        <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded-full bg-danger/20 text-danger tracking-wider flex items-center gap-1"><AlertCircle size={10} /> Failed</span>
                                      )}
                                      {deploymentStatus === 'deploying' && (
                                        <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded-full bg-warning/20 text-warning tracking-wider flex items-center gap-1"><Loader2 size={10} className="animate-spin" /> Deploying</span>
                                      )}
                                      {!deploymentStatus && (
                                        <span className="text-[9px] uppercase font-bold text-text-3 bg-white/5 border border-glass-border px-2 py-0.5 rounded-lg">
                                          Pending
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex gap-2 items-center">
                                    <button onClick={() => setViewModes(prev => ({ ...prev, [`bulk_${ref.sys_id}`]: viewMode === 'diff' ? 'none' : 'diff' }))} className={`text-[10px] uppercase font-bold px-3 py-1 rounded-lg ${viewMode === 'diff' ? 'bg-primary text-white' : 'bg-white/10 text-text-3'}`}>Diff</button>
                                    <button onClick={() => setViewModes(prev => ({ ...prev, [`bulk_${ref.sys_id}`]: viewMode === 'editor' ? 'none' : 'editor' }))} className={`text-[10px] uppercase font-bold px-3 py-1 rounded-lg ${viewMode === 'editor' ? 'bg-primary text-white' : 'bg-white/10 text-text-3'}`}>Code</button>
                                  </div>
                                </div>

                                {isExpanded && (
                                  <div className="p-4 bg-[#0a0a0f] max-h-[600px] overflow-y-auto">
                                    {viewMode === 'editor' ? <SandboxEditor code={ref.newScript} name={ref.name} table={ref.table} /> : <DiffViewer oldCode={origScript} newCode={ref.newScript} />}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {unresolvedConflicts.length === 0 ? (
                    <div className="clay-card p-12 text-center max-w-2xl mx-auto border-success/20">
                      <div className="w-20 h-20 rounded-full bg-success/20 flex items-center justify-center text-success mx-auto mb-6"><CheckCircle size={40} /></div>
                      <h4 className="text-2xl font-bold text-white mb-2">System Optimized</h4>
                      <p className="text-text-2">No structural findings or logic overlaps were detected in your target scope. Your code is clean.</p>
                    </div>
                  ) : filteredConflicts.length === 0 ? (
                    <div className="clay-card p-12 text-center max-w-md mx-auto border-warning/20 bg-warning/5 animate-fade-in">
                      <div className="w-16 h-16 rounded-full bg-warning/10 border border-warning/30 flex items-center justify-center text-warning mx-auto mb-5">
                        <AlertTriangle size={28} className="animate-pulse" />
                      </div>
                      <h5 className="text-lg font-bold text-white mb-2">No Matching Findings</h5>
                      <p className="text-sm text-text-3 font-light leading-relaxed">
                        There are no findings that match your current filters. Try adjusting your search criteria or resetting filters.
                      </p>
                      <button
                        onClick={() => {
                          setSearchTerm('');
                          setSeverityFilter('all');
                          setCategoryFilter('all');
                        }}
                        className="clay-btn clay-btn-primary px-6 py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    </div>
                  ) : (
                    filteredConflicts
                      .sort((a, b) => {
                        const sR = { High: 3, Medium: 2, Low: 1 };
                        if (conflictSortBy === 'severity-high') return (sR[b.severity] || 0) - (sR[a.severity] || 0);
                        if (conflictSortBy === 'severity-low') return (sR[a.severity] || 0) - (sR[b.severity] || 0);
                        if (conflictSortBy === 'table-asc') return a.table.localeCompare(b.table);
                        return 0;
                      })
                      .map(c => {
                        const isResolved = conflictFixes[c.originalIndex]?.success;
                        const fixState = conflictFixes[c.originalIndex];

                        // Also support bulk fixes hiding conflicts
                        const allInvolved = c.items || c.involvedComponents || [];
                        const allBulkResolved = allInvolved.length > 0 && allInvolved.every(i => deployingItems[i.sys_id] === 'success');
                        const visuallyResolved = isResolved || allBulkResolved;

                        return (
                          <div key={c.originalIndex} className={`clay-card p-8 transition-all ${visuallyResolved ? 'opacity-70 border-success/30' : ''} ${selectedConflicts.has(c.originalIndex) ? 'border-primary/50 bg-primary/5 shadow-[0_0_15px_rgba(139,92,246,0.15)]' : ''}`}>
                            <div className="flex flex-col md:flex-row justify-between md:items-start gap-4 mb-6">
                              <div className="flex items-start gap-4">
                                {!visuallyResolved && (
                                  <div className="mt-2.5 mr-2">
                                    <input
                                      type="checkbox"
                                      checked={selectedConflicts.has(c.originalIndex)}
                                      onChange={(e) => {
                                        const nextSet = new Set(selectedConflicts);
                                        if (e.target.checked) nextSet.add(c.originalIndex);
                                        else nextSet.delete(c.originalIndex);
                                        setSelectedConflicts(nextSet);
                                      }}
                                      className="w-4 h-4 rounded border-glass-border bg-black/40 text-primary focus:ring-primary/50 focus:ring-offset-0 cursor-pointer accent-primary"
                                    />
                                  </div>
                                )}
                                <div className={`mt-1 p-2 rounded-xl ${visuallyResolved ? 'bg-success/20 text-success' : c.severity === 'High' ? 'bg-danger/20 text-danger' : 'bg-warning/20 text-warning'}`}>
                                  {visuallyResolved ? <CheckCircle size={24} /> : <BugIcon size={24} />}
                                </div>
                                <div>
                                  <h4 className={`text-xl font-bold mb-1 ${visuallyResolved ? 'text-success line-through' : 'text-white'}`}>{c.type}</h4>
                                  <div className="flex items-center gap-3">
                                    <span className={`text-[10px] uppercase font-bold px-3 py-1 rounded-full ${visuallyResolved ? 'bg-success/20 text-success' : c.severity === 'High' ? 'bg-danger/20 text-danger' : 'bg-warning/20 text-warning'}`}>{visuallyResolved ? 'Resolved' : c.severity + ' Severity'}</span>
                                    <span className="text-[11px] font-mono bg-white/5 border border-glass-border px-2 py-0.5 rounded text-text-3">Table: {c.table}</span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="grid md:grid-cols-2 gap-6 mb-6">
                              <div className="clay-input p-5 border border-transparent">
                                <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest mb-2 block">Technical Diagnosis</span>
                                <p className="text-sm text-text-1 font-light leading-relaxed">{c.description?.dev || c.description}</p>
                              </div>
                              <div className="clay-input p-5 border border-transparent">
                                <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest mb-2 block">Plain English Impact</span>
                                <p className="text-sm text-text-1 font-light leading-relaxed">{c.description?.plain || c.description}</p>
                              </div>
                            </div>

                            <div className="grid md:grid-cols-2 gap-6 mb-6">
                              <div className="clay-input p-5 border border-transparent">
                                <span className="text-[10px] uppercase font-bold text-text-3 tracking-widest mb-2 block">Components Involved</span>
                                <ul className="space-y-2">
                                  {allInvolved.map((item, idx) => (
                                    <li key={idx} className="flex gap-2 items-center text-xs font-mono text-text-2 bg-black/40 px-3 py-2 rounded-lg"><Activity size={12} className="text-primary" /> {typeof item === 'object' ? (item.name || `${item.type || item.table || 'Component'} (${item.sys_id || 'unknown ID'})`) : String(item)}</li>
                                  ))}
                                </ul>
                              </div>
                              <div className="flex flex-col gap-4">
                                {c.impactUnresolved && (
                                  <div className="p-4 bg-danger/10 border border-danger/20 rounded-2xl relative overflow-hidden clay-card flex-1">
                                    <div className="absolute top-0 left-0 w-1.5 h-full bg-danger"></div>
                                    <span className="block text-[10px] uppercase font-bold text-danger tracking-widest mb-1.5 pl-2">If Ignored</span>
                                    <p className="text-xs text-[#fca5a5] pl-2 leading-relaxed">{c.impactUnresolved}</p>
                                  </div>
                                )}
                                {c.impactResolved && (
                                  <div className="p-4 bg-success/10 border border-success/20 rounded-2xl relative overflow-hidden clay-card flex-1">
                                    <div className="absolute top-0 left-0 w-1.5 h-full bg-success"></div>
                                    <span className="block text-[10px] uppercase font-bold text-success tracking-widest mb-1.5 pl-2">If Fixed</span>
                                    <p className="text-xs text-[#6ee7b7] pl-2 leading-relaxed">{c.impactResolved}</p>
                                  </div>
                                )}
                                {!c.impactUnresolved && !c.impactResolved && (
                                  <div className="clay-card p-5 border-dashed border-glass-border flex items-center justify-center flex-1">
                                    <span className="text-xs text-text-3 italic">No business impact metadata available.</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Inline AI Remediation Block */}
                            {!visuallyResolved && !c.isAiGenerated && (
                              <div className="mt-6 pt-6 border-t border-glass-border">
                                {!fixState ? (
                                  <div className="flex flex-col gap-3">
                                    <div className="flex flex-wrap gap-4">
                                      <button onClick={() => runAIFixForConflict(c.originalIndex)} className="clay-btn clay-btn-primary px-6 py-3 text-xs uppercase tracking-wider">
                                        <BrainCircuit size={16} /> Generate AI Remediation
                                      </button>
                                      <button onClick={() => {
                                        setCopilotContext({ table: c.table, type: c.type, description: c.description?.dev, items: c.items || c.involvedComponents || [] });
                                        setIsCopilotOpen(true);
                                      }} className="clay-btn px-6 py-3 text-xs uppercase tracking-wider">
                                        <Sparkles size={16} className="text-primary" /> Ask Now Assist
                                      </button>
                                      <button onClick={() => {
                                        const nextIgnored = new Set(ignoredConflicts);
                                        nextIgnored.add(c.originalIndex);
                                        setIgnoredConflicts(nextIgnored);

                                        const nextSelected = new Set(selectedConflicts);
                                        nextSelected.delete(c.originalIndex);
                                        setSelectedConflicts(nextSelected);

                                        toast.success('Finding muted and hidden.');
                                      }} className="clay-btn px-6 py-3 text-xs uppercase tracking-wider ml-auto bg-black/40 border-glass-border hover:bg-black/60">
                                        <X size={16} className="text-text-3" /> Mute Finding
                                      </button>
                                    </div>
                                    <p className="text-[10px] text-text-3 font-light mt-1 max-w-lg">
                                      * AI-generated code remediations are predictive and may contain errors. Please review and test in a subprod environment before deploying to production.
                                    </p>
                                  </div>
                                ) : fixState.loading ? (
                                  <div className="clay-input p-6 border border-primary/30 rounded-xl bg-black/60 overflow-hidden relative">
                                    <div className="flex items-center gap-4 mb-4">
                                      <div className="relative w-10 h-10 flex items-center justify-center rounded-lg bg-primary/10 border border-primary/30">
                                        <BrainCircuit size={20} className="text-primary animate-pulse" />
                                        <div className="absolute inset-0 rounded-lg bg-primary/20 animate-ping opacity-75"></div>
                                      </div>
                                      <div className="text-left">
                                        <h4 className="text-sm font-bold text-white tracking-wide uppercase">Agent Resolving Conflict</h4>
                                        <p className="text-[10px] text-text-3 font-mono">Analyzing context and testing tools...</p>
                                      </div>
                                    </div>
                                    <div className="bg-[#0a0a0f] p-3 rounded-lg border border-glass-border font-mono text-[10px] overflow-y-auto max-h-[300px] flex flex-col gap-1.5 shadow-inner">
                                      {(fixState.transcript || []).length === 0 && (
                                         <div className="text-text-3/50 italic animate-pulse">Initializing connection to Google GenAI Agent...</div>
                                      )}
                                      {(fixState.transcript || []).map((log, i) => {
                                        let colorClass = "text-text-2";
                                        if (log.type === 'action') colorClass = "text-warning font-bold";
                                        if (log.type === 'observation') colorClass = "text-primary/90 pl-3 border-l-2 border-primary/30";
                                        if (log.type === 'success') colorClass = "text-success font-bold";
                                        return (
                                          <div key={i} className={`animate-fade-in-up ${colorClass}`}>
                                            {log.type === 'action' && <span className="mr-2">{'>'}</span>}
                                            {log.message}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  </div>
                                ) : fixState.error ? (
                                  <div className="clay-input bg-danger/10 p-6 border-danger/30 border text-center rounded-xl">
                                    <span className="text-danger font-mono text-sm block mb-4">{fixState.error}</span>
                                    <button onClick={() => runAIFixForConflict(c.originalIndex)} className="clay-btn mx-auto px-6 py-2 text-xs">Retry AI Remediation</button>
                                  </div>
                                ) : (
                                  <div className="space-y-4 animate-fade-in">
                                    <div className="flex items-center gap-2 text-success font-bold text-sm uppercase tracking-wider mb-2">
                                      <Wrench size={16} /> AI Refactoring Complete
                                    </div>
                                    <div className="clay-input p-5 text-sm font-light text-text-1"><TypewriterText text={fixState.data?.explanation} /></div>

                                    {fixState.data?.refactoredItems?.map((ref, rIdx) => {
                                      const orig = componentMap[ref.sys_id];
                                      const origScript = orig ? (orig.script || orig.script_true || '') : '';

                                      return (
                                        <div key={rIdx} className="clay-input rounded-xl overflow-hidden">
                                          <div className="p-3 bg-black/40 border-b border-glass-border flex justify-between items-center">
                                            <span className="text-xs font-mono text-white truncate max-w-[250px]">{ref.name}</span>
                                            <div className="flex gap-2">
                                              <button onClick={() => setViewModes(prev => ({ ...prev, [ref.sys_id]: 'diff' }))} className={`text-[10px] uppercase font-bold px-3 py-1 rounded-lg ${!viewModes[ref.sys_id] || viewModes[ref.sys_id] === 'diff' ? 'bg-primary text-white' : 'bg-white/10 text-text-3'}`}>Diff</button>
                                              <button onClick={() => setViewModes(prev => ({ ...prev, [ref.sys_id]: 'editor' }))} className={`text-[10px] uppercase font-bold px-3 py-1 rounded-lg ${viewModes[ref.sys_id] === 'editor' ? 'bg-primary text-white' : 'bg-white/10 text-text-3'}`}>Code</button>
                                            </div>
                                          </div>
                                          <div className="p-4 bg-[#0a0a0f] max-h-96 overflow-y-auto">
                                            {viewModes[ref.sys_id] === 'editor' ? <SandboxEditor code={ref.newScript} name={ref.name} table={ref.table} /> : <DiffViewer oldCode={origScript} newCode={ref.newScript} />}
                                          </div>
                                        </div>
                                      )
                                    })}

                                    <div className="flex gap-4 pt-4">
                                      <button onClick={() => {
                                        const fixItems = fixState.data?.refactoredItems || [];
                                        downloadUpdateSet(fixItems, c.type);
                                        setConflictFixes(prev => ({ ...prev, [c.originalIndex]: { ...prev[c.originalIndex], success: true } }));
                                      }} className="clay-btn px-6 py-3 text-xs uppercase tracking-wider flex-1">
                                        <Download size={16} /> Download XML
                                      </button>
                                      <button
                                        onClick={() => handleDeployConflict(c.originalIndex)}
                                        disabled={fixState.success || deployingConflictIndex !== null || isDeploying || isOfflineMode || targetType === 'local_xml'}
                                        className={`clay-btn px-6 py-3 text-xs uppercase tracking-wider flex-1 ${fixState.success ? 'bg-success/20 text-success border-success/40' : 'clay-btn-primary'}`}
                                      >
                                        {deployingConflictIndex === c.originalIndex ? <Loader2 size={16} className="animate-spin" /> : fixState.success ? <CheckCircle size={16} /> : <Download size={16} className="rotate-180" />}
                                        {deployingConflictIndex === c.originalIndex ? 'Deploying...' : fixState.success ? 'Deployed Successfully' : isOfflineMode ? 'Offline' : 'Deploy to ServiceNow'}
                                      </button>
                                      {fixState.success && (
                                        <button
                                          onClick={() => {
                                            setConflictFixes(prev => ({
                                              ...prev,
                                              [c.originalIndex]: { ...prev[c.originalIndex], success: false, deploying: false }
                                            }));
                                            toast.success('Fix reverted. Original payload restored.');
                                          }}
                                          className="clay-btn px-6 py-3 text-xs uppercase tracking-wider bg-warning/20 text-warning border-warning/40 hover:bg-warning/30"
                                        >
                                          <RefreshCw size={16} className="mr-2 inline" /> Revert Fix
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )
                      })
                  )}

                  {unresolvedConflicts.length > 0 && (
                    <div className="flex justify-center pt-8">
                      <button onClick={() => { setScanStep(0); setData(null); }} className="text-xs text-text-3 hover:text-white uppercase font-bold tracking-widest flex items-center gap-2"><RefreshCw size={12} /> Run New Scan</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Floating Elements */}
      <ProductTour isOpen={isTourOpen} onClose={() => setIsTourOpen(false)} />
      <CopilotSidebar isOpen={isCopilotOpen} onClose={() => setIsCopilotOpen(false)} conflictContext={copilotContext} />

      {/* Floating Terminal Drawer Trigger */}
      <div className="fixed bottom-6 right-6 z-40 no-print flex gap-2">
        <button
          id="step-terminal"
          onClick={() => setIsTerminalOpen(!isTerminalOpen)}
          className={`px-4 py-2.5 rounded-full flex items-center justify-center gap-2 shadow-2xl transition-all cursor-pointer font-bold text-xs uppercase tracking-wider ${isTerminalOpen
              ? 'bg-primary text-white shadow-[0_0_20px_rgba(139,92,246,0.6)] border-none'
              : 'clay-card text-text-3 hover:text-white border border-glass-border'
            }`}
        >
          <Activity size={14} className={isTerminalOpen ? 'animate-pulse text-white' : ''} />
          Logs
        </button>
      </div>

      {/* Terminal Logs Drawer */}
      {isTerminalOpen && (
        <div className="fixed bottom-20 right-6 w-96 z-40 max-w-sm clay-card border-glass-border/80 rounded-2xl shadow-2xl overflow-hidden animate-fade-in-up no-print p-0">
          <div className="px-4 py-3 bg-white/5 border-b border-glass-border flex justify-between items-center">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse"></span>
              <span className="text-[10px] uppercase font-bold tracking-widest text-text-3 font-mono">Diag Terminal Console</span>
            </div>
            <button
              onClick={() => setIsTerminalOpen(false)}
              className="p-1 hover:bg-white/10 rounded text-text-3 hover:text-white cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
          <div className="p-4 h-64 overflow-y-auto font-mono text-[10px] space-y-2.5 text-emerald-400 bg-black/95 selection:bg-emerald-500/20">
            {logs.map((log, idx) => (
              <div key={idx} className="flex items-start gap-1.5 leading-relaxed">
                <span className="text-text-3 select-none">[{log.timestamp}]</span>
                <span className={log.type === 'error' ? 'text-red-400 font-bold' : log.type === 'warn' ? 'text-yellow-400' : log.type === 'success' ? 'text-blue-400 font-semibold' : ''}>
                  {log.text}
                </span>
              </div>
            ))}
            <div className="flex items-center gap-1 mt-1 text-text-3">
              <span>$ waiting for process...</span>
              <span className="w-1.5 h-3 bg-text-3 animate-pulse"></span>
            </div>
          </div>
        </div>
      )}

      {/* Printable Area (Hidden on screen) */}
      {data && (
        <div className="print-only hidden pt-8 px-6 space-y-6 text-black bg-white min-h-screen">
          <div className="border-b-2 border-black pb-4">
            <h1 className="text-3xl font-bold">ServiceNow Instance Conflict Audit Report</h1>
            <p className="text-sm mt-2 font-semibold">Instance URL: <span className="font-mono text-xs">{config?.url}</span></p>
            <p className="text-sm">Scan Scope: <span className="font-semibold">{targetType === 'full' ? 'Full Instance Scan (All Custom Tables)' : targetType === 'app' ? `Custom Application Scope` : `ServiceNow Update Set Scope`}</span></p>
            <p className="text-sm">Audit Timestamp: <span className="font-mono text-xs">{new Date().toLocaleString()}</span></p>
          </div>

          <div className="grid grid-cols-4 gap-4 py-4 border-b border-gray-300">
            <div className="p-3 border rounded text-center">
              <div className="text-[10px] uppercase font-bold text-gray-500">Instance Health</div>
              <div className="text-2xl font-bold text-green-600">{Math.max(0, 100 - data.conflicts.reduce((acc, c) => acc + (c.severity === 'High' ? 10 : c.severity === 'Medium' ? 5 : 2), 0))}%</div>
            </div>
            <div className="p-3 border rounded text-center">
              <div className="text-[10px] uppercase font-bold text-gray-500">Business Rules</div>
              <div className="text-2xl font-bold">{data.stats.businessRules}</div>
            </div>
            <div className="p-3 border rounded text-center">
              <div className="text-[10px] uppercase font-bold text-gray-500">UI Policies</div>
              <div className="text-2xl font-bold">{data.stats.uiPolicies}</div>
            </div>
            <div className="p-3 border rounded text-center">
              <div className="text-[10px] uppercase font-bold text-gray-500">Client Scripts</div>
              <div className="text-2xl font-bold">{data.stats.clientScripts}</div>
            </div>
          </div>

          <div className="space-y-6 mt-6">
            <h2 className="text-xl font-bold border-b pb-2">Detected Conflicts & Technical Debt ({data.conflicts.length})</h2>
            {data.conflicts.map((c, idx) => (
              <div key={idx} className="p-4 border border-gray-300 rounded-lg page-break-inside-avoid space-y-3">
                <div className="flex justify-between items-start font-bold">
                  <span className="text-lg">{c.type}</span>
                  <span className="text-xs uppercase border border-black px-2 py-0.5 rounded">{c.severity} Severity</span>
                </div>
                <div className="text-xs font-mono text-gray-600">Table: {c.table}</div>

                <div className="text-sm">
                  <div className="font-bold text-gray-700">Developer details:</div>
                  <p className="text-gray-900 leading-relaxed mt-0.5">{c.description?.dev || c.description}</p>
                </div>

                <div className="text-sm bg-gray-50 p-3 rounded border border-gray-200">
                  <div className="font-bold text-gray-600">Plain English Impact:</div>
                  <p className="text-gray-800 leading-relaxed mt-0.5">{c.description?.plain || c.description}</p>
                </div>

                <div className="text-xs text-gray-500 font-mono">
                  Components: {(c.items || c.involvedComponents || []).map(i => typeof i === 'object' ? (i.name || `${i.type || i.table || 'Component'} (${i.sys_id || 'unknown ID'})`) : String(i)).join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}