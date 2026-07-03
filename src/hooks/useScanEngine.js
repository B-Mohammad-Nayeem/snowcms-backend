import { useNavigate } from 'react-router-dom';
import { collection, addDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { useScanStore } from '../store/scanStore';
import { useInstanceStore } from '../store/instanceStore';
import toast from 'react-hot-toast';

export function useScanEngine() {
  const navigate = useNavigate();
  const {
    targetType,
    targetId,
    setLoading,
    setScanStep,
    setData,
    setError,
    addLog
  } = useScanStore();
  const { config, apps, updateSets } = useInstanceStore();

  const runAnalysis = async (silent = false, overrideTargetType = null, uploadedFile = null, setSelectedTable = null, userTier = 'pro') => {
    const effectiveTargetType = overrideTargetType || targetType;
    const effectiveTargetId = overrideTargetType ? '' : targetId;

    // Shared preferences — loaded once, used by both branches
    let preferences = {
      flagSyncCalls: true,
      flagDomAccess: true,
      flagN1Queries: true,
      flagHardcodedSysIds: true,
      flagUpdateInBeforeBR: true,
      flagGlideRecordInClient: true,
      flagDebugLogs: true,
      flagEvalUsage: true,
      flagMissingSetLimit: true
    };
    try {
      const storedPrefs = localStorage.getItem('snow_scanner_prefs');
      if (storedPrefs) preferences = JSON.parse(storedPrefs);
    } catch (e) { }

    if (effectiveTargetType === 'local_xml') {
      if (!uploadedFile) return;

      if (!silent) {
        setLoading(true);
        setScanStep(0);
        setData(null);
      }
      toast.dismiss(); setError('');
      addLog(`Initializing local XML analysis: ${uploadedFile.name}`, 'info');
      addLog(`File Size: ${(uploadedFile.size / 1024).toFixed(1)} KB`, 'info');

      try {
        addLog("Sending XML string to parser API...", "info");

        const scanPromise = fetch('/api/analysis/scan-xml', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ xml: uploadedFile.text, preferences })
        }).then(async r => {
          const res = await r.json();
          if (!r.ok) throw new Error(res.error || 'Request failed');
          return res;
        });

        if (!silent) {
          await new Promise(r => setTimeout(r, 200));
          addLog("Connecting to metadata schema...", "info");
          setScanStep(1);
          await new Promise(r => setTimeout(r, 300));
          addLog("Parsing Business Rules...", "info");
          setScanStep(2);
          await new Promise(r => setTimeout(r, 300));
          addLog("Tokenizing Client Scripts and UI Policies...", "info");
          setScanStep(3);
          await new Promise(r => setTimeout(r, 300));
          addLog("Running logic verification...", "info");
          setScanStep(4);
        }

        const res = await scanPromise;

        if (!silent) {
          setScanStep(5);
          await new Promise(r => setTimeout(r, 400));
          setScanStep(6);
          await new Promise(r => setTimeout(r, 300));
        }

        setData(res);
        addLog(`Scan complete. Found ${res.conflicts.length} logic findings.`, res.conflicts.length > 0 ? 'warn' : 'success');

        try {
          const user = auth.currentUser;
          if (user) {
            const scanStats = {
              ...res.stats,
              targetType: 'local_xml',
              targetName: uploadedFile.name
            };
            await addDoc(collection(db, 'scans'), {
              instanceId: 'local_xml',
              instanceUrl: 'Local XML Upload',
              userId: user.uid,
              stats: scanStats,
              conflictsCount: res.conflicts.length,
              createdAt: new Date().toISOString()
            });
          }
        } catch (err) {
          console.warn('Failed to store scan history to Firestore', err);
        }

        if (setSelectedTable) {
          const tables = Array.from(new Set([
            ...Object.keys(res.brByTable || {}),
            ...Object.keys(res.upByTable || {}),
            ...Object.keys(res.csByTable || {})
          ])).sort();
          if (tables.length > 0) setSelectedTable(tables[0]);
        }
      } catch (err) {
        let msg = err.message;
        if (msg === 'fetch failed' || msg.includes('Failed to fetch')) {
          msg = 'Unable to reach the analysis API. Please check your network connection or VPN.';
        }
        if (!silent) { toast.error(msg); setError(msg); }
        addLog(`XML scan failed: ${msg}`, 'error');
      } finally {
        if (!silent) setLoading(false);
      }
      return;
    }

    if (!config) return navigate('/app/connect');

    if (userTier === 'free' && effectiveTargetType !== 'local_xml') {
      alert('Direct ServiceNow Instance diagnostics is a Pro feature. Please upgrade your plan in Settings > Billing to run remote scans.');
      navigate('/app/settings?tab=billing');
      return;
    }

    if (!silent) {
      setLoading(true);
      setScanStep(0);
      setData(null);
    }
    if (!silent) { toast.dismiss(); setError(''); }

    addLog(`Initiating remote scan of instance: ${config.url}`, 'info');
    addLog(`Target Scope: ${effectiveTargetType === 'full' ? 'Full Instance' : effectiveTargetType === 'app' ? 'Application' : 'Update Set'}`, 'info');

    try {
      addLog("Sending credentials to diagnostic proxy API...", "info");

      const scanPromise = fetch('/api/analysis/conflicts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, targetType: effectiveTargetType, targetId: effectiveTargetId, preferences })
      }).then(async r => {
        const res = await r.json();
        if (!r.ok) throw new Error(res.error || 'Request failed');
        return res;
      });

      if (!silent) {
        await new Promise(r => setTimeout(r, 300));
        addLog(`Scanning ${effectiveTargetType === 'full' ? 'complete instance' : effectiveTargetType === 'app' ? 'application scope' : 'update set'}`, 'info');
        setScanStep(1);
        await new Promise(r => setTimeout(r, 400));
        addLog("Parsing Business Rules and Access Controls...", "info");
        setScanStep(2);
        await new Promise(r => setTimeout(r, 400));
        addLog("Tokenizing Client Scripts and UI Policies...", "info");
        setScanStep(3);
        await new Promise(r => setTimeout(r, 400));
        addLog("Executing script dependency tree...", "info");
        setScanStep(4);
      }

      const res = await scanPromise;

      if (!silent) {
        setScanStep(5);
        await new Promise(r => setTimeout(r, 400));
        setScanStep(6);
        await new Promise(r => setTimeout(r, 300));
      }

      setData(res);
      addLog(`Remote scan complete. Found ${res.conflicts.length} logic findings.`, res.conflicts.length > 0 ? 'warn' : 'success');

      try {
        const user = auth.currentUser;
        if (user) {
          const scanStats = {
            ...res.stats,
            targetType: effectiveTargetType,
            targetName: effectiveTargetType === 'app'
              ? (apps.find(a => a.sys_id === effectiveTargetId)?.name || 'Custom Application')
              : effectiveTargetType === 'update_set'
                ? (updateSets.find(u => u.sys_id === effectiveTargetId)?.name || 'Update Set')
                : 'Full Scan'
          };
          await addDoc(collection(db, 'scans'), {
            instanceId: user.uid,
            instanceUrl: config.url,
            userId: user.uid,
            stats: scanStats,
            conflictsCount: res.conflicts.length,
            createdAt: new Date().toISOString()
          });
        }
      } catch (err) {
        console.warn('Failed to store scan history to Firestore', err);
      }

      if (setSelectedTable) {
        const tables = Array.from(new Set([
          ...Object.keys(res.brByTable || {}),
          ...Object.keys(res.upByTable || {}),
          ...Object.keys(res.csByTable || {})
        ])).sort();
        if (tables.length > 0) setSelectedTable(tables[0]);
      }

    } catch (err) {
      let msg = err.message;
      if (msg === 'fetch failed' || msg.includes('Failed to fetch')) {
        msg = 'Unable to reach the target ServiceNow instance. Please check your VPN, proxy settings, or firewall.';
      }
      if (!silent) { toast.error(msg); setError(msg); }
      addLog(`Remote scan failed: ${msg}`, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  return { runAnalysis };
}