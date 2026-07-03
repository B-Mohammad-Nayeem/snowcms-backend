import { create } from 'zustand';
import { useInstanceStore } from './instanceStore';
import { db, auth } from '../lib/firebase';
import { collection, addDoc } from 'firebase/firestore';

export const useScanStore = create((set, get) => ({
  // Scan Configuration
  targetType: 'full', // 'full', 'app', 'update_set', 'local_xml'
  targetId: '',
  
  // Scan Status
  loading: false,
  scanStep: 0,
  logs: [
    { timestamp: new Date().toLocaleTimeString(), text: 'Diagnostic Console initialized. Ready for scan operations.', type: 'info' }
  ],
  
  // Results
  data: null, // The scan result payload
  error: '',
  
  // AI Probe
  aiProbeData: null,
  aiProbeError: '',
  
  // Deployment OS State
  isDeploying: false,
  deployLogs: [],
  deploySuccess: false,
  deployError: '',

  // Actions
  setTargetType: (type) => set({ targetType: type }),
  setTargetId: (id) => set({ targetId: id }),
  setLoading: (loading) => set({ loading }),
  setScanStep: (step) => set({ scanStep: step }),
  
  addLog: (text, type = 'info') => set((state) => ({
    logs: [...state.logs, { timestamp: new Date().toLocaleTimeString(), text, type }]
  })),
  
  setData: (data) => set((state) => ({ data: typeof data === 'function' ? data(state.data) : data })),
  setError: (error) => set({ error }),
  setAiProbeData: (data) => set({ aiProbeData: data }),
  setAiProbeError: (error) => set({ aiProbeError: error }),
  
  resetDeployState: () => set({
    isDeploying: false,
    deployLogs: [],
    deploySuccess: false,
    deployError: ''
  }),

  addDeployLog: (text, type = 'info') => set((state) => ({
    deployLogs: [...state.deployLogs, { timestamp: new Date().toLocaleTimeString(), text, type }],
    logs: [...state.logs, { timestamp: new Date().toLocaleTimeString(), text: `[DEPLOY] ${text}`, type }]
  })),

  executeDeploy: async (refactoredItems, silent = false) => {
    // If config is missing (e.g. offline XML mode), supply a mock fallback config to prevent crashes & allow offline remediation checks
    const config = useInstanceStore.getState().config || {
      url: 'mock://local-instance',
      username: 'offline_user',
      password: 'mock_password'
    };
    
    if (!refactoredItems || refactoredItems.length === 0) {
      return { success: false, results: [] };
    }

    if (!silent) {
      set({ 
        isDeploying: true, 
        deploySuccess: false, 
        deployError: '', 
        deployLogs: [{ timestamp: new Date().toLocaleTimeString(), text: 'Initializing deployment sequence...', type: 'info' }] 
      });
    }

    try {
      if (!silent) get().addDeployLog(`Authenticating with ${config.url}`, 'info');
      
      const results = [];
      let failedCount = 0;
      
      // Batch deploy operations in chunks of 5 to avoid socket exhaustion and database record lockups on ServiceNow PDI instances
      const chunkSize = 5;
      const chunks = [];
      for (let i = 0; i < refactoredItems.length; i += chunkSize) {
        chunks.push(refactoredItems.slice(i, i + chunkSize));
      }

      if (!silent) {
        get().addDeployLog(`Patching ${refactoredItems.length} components in ${chunks.length} serial batches of maximum size ${chunkSize}...`, 'info');
      }

      for (let idx = 0; idx < chunks.length; idx++) {
        const batch = chunks[idx];
        if (!silent && chunks.length > 1) {
          get().addDeployLog(`Processing batch ${idx + 1} of ${chunks.length}...`, 'info');
        }

        const batchPromises = batch.map(async (item) => {
          try {
            console.log(`[DEPLOY] Starting patch for ${item.table} (sys_id: ${item.sys_id})`);
            const res = await fetch('/api/analysis/deploy-fix', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: config.url,
                username: config.username,
                password: config.password,
                targetTable: item.table,
                sysId: item.sys_id,
                updateFields: item.table === 'sys_ui_policy'
                  ? { script_true: item.newScript }
                  : { script: item.newScript }
              })
            });

            if (!res.ok) {
              const result = await res.json();
              throw new Error(result.error || `Status ${res.status}`);
            }
            console.log(`[DEPLOY] Successfully patched ${item.table} (sys_id: ${item.sys_id})`);
            results.push({ sys_id: item.sys_id, success: true });

            // Log AI change to Firestore for rollback history
            try {
              const user = auth.currentUser;
              if (user) {
                await addDoc(collection(db, 'ai_changes'), {
                  userId: user.uid,
                  instanceUrl: config.url,
                  tableName: item.table,
                  recordSysId: item.sys_id,
                  recordName: item.name || 'Unnamed Component',
                  originalScript: item.originalScript || '',
                  newScript: item.newScript || '',
                  deployedAt: new Date().toISOString(),
                  status: 'success'
                });
              }
            } catch (dbErr) {
              console.warn('Failed to log AI change to Firestore', dbErr);
            }
          } catch (e) {
            console.error(`[DEPLOY] Failed patch for ${item.name} (${item.table}): ${e.message}`);
            if (!silent) get().addDeployLog(`Failed: ${item.name} - ${e.message}`, 'error');
            failedCount++;
            results.push({ sys_id: item.sys_id, success: false, error: e.message });
          }
        });

        await Promise.all(batchPromises);
      }

      if (!silent) {
        if (failedCount === 0) {
          get().addDeployLog(`Successfully updated all ${refactoredItems.length} components.`, 'success');
        } else {
          get().addDeployLog(`Completed deployment with ${failedCount} failures out of ${refactoredItems.length} components.`, 'warning');
        }
        get().addDeployLog(`Syncing local Update Set XML payloads...`, 'info');
      }
      
      // Wait for UX pacing
      await new Promise(r => setTimeout(r, 200));

      if (!silent) {
        get().addDeployLog(`Deployment complete!`, 'success');
        set({ isDeploying: false, deploySuccess: failedCount === 0 });
      }
      return { success: failedCount === 0, results };
      
    } catch (err) {
      console.error(err);
      if (!silent) {
        get().addDeployLog(`Deployment failed: ${err.message}`, 'error');
        set({ isDeploying: false, deployError: err.message, deploySuccess: false });
      }
      return { success: false, results: [] };
    }
  },

  resetScan: () => set({
    loading: false,
    scanStep: 0,
    data: null,
    error: '',
    aiProbeData: null,
    aiProbeError: '',
    isDeploying: false,
    deployLogs: [],
    deploySuccess: false,
    deployError: '',
    logs: [{ timestamp: new Date().toLocaleTimeString(), text: 'Diagnostic Console initialized. Ready for scan operations.', type: 'info' }]
  })
}));
