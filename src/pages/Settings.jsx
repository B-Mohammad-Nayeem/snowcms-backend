import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Server, 
  Trash2, 
  CheckCircle, 
  Users, 
  CreditCard, 
  Settings as SettingsIcon, 
  UserPlus, 
  Download, 
  Building,
  Lock,
  ChevronRight,
  ShieldCheck,
  X,
  Link2,
  RefreshCw,
  Shield,
  UserMinus,
  AlertTriangle
} from 'lucide-react';
import { doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';

export default function Settings() {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [saved, setSaved] = useState(false);
  const [toastMessage, setToastMessage] = useState('Preferences Saved');
  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('tab') || 'prefs';
  });

  // User Profile from DB
  const [userTier, setUserTier] = useState('free');
  const [userProfile, setUserProfile] = useState(null);
  const [invoices, setInvoices] = useState([]);

  // Scanner preferences state
  const [preferences, setPreferences] = useState({
    flagSyncCalls: true,
    flagDomAccess: true,
    flagN1Queries: true,
    flagHardcodedSysIds: true
  });

  // Teammates state — loaded from /api/teams/members
  const [teammates, setTeammates] = useState([]);
  const [teammatesLoading, setTeammatesLoading] = useState(false);
  const [teammatesError, setTeammatesError] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState('Developer');
  const [inviteSending, setInviteSending] = useState(false);
  const [lastInviteUrl, setLastInviteUrl] = useState('');

  // Billing state
  const [billingCycle, setBillingCycle] = useState('monthly'); // 'monthly', 'yearly'
  const [cardDetails, setCardDetails] = useState({ last4: '4242', expMonth: '08', expYear: '29' });
  const [isEditingCard, setIsEditingCard] = useState(false);
  const [cardInput, setCardInput] = useState({ number: '', expiry: '', cvc: '' });

  // Stripe Checkout Simulator Modal State
  const [checkoutPlan, setCheckoutPlan] = useState(null); // { name: 'pro' | 'enterprise', price: '$49' | '$199' }
  const [checkoutCardNumber, setCheckoutCardNumber] = useState('');
  const [checkoutExpiry, setCheckoutExpiry] = useState('');
  const [checkoutCvc, setCheckoutCvc] = useState('');
  const [checkoutName, setCheckoutName] = useState('');

  useEffect(() => {
    // Read local params if any
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam) setActiveTab(tabParam);
  }, []);

  useEffect(() => {
    const storedConfig = sessionStorage.getItem('snow_config') || localStorage.getItem('snow_config');
    if (storedConfig) {
      try {
        setConfig(JSON.parse(storedConfig));
      } catch(e) {}
    }

    const storedPrefs = localStorage.getItem('snow_scanner_prefs');
    if (storedPrefs) {
      try {
        setPreferences(JSON.parse(storedPrefs));
      } catch(e) {}
    }
  }, []);

  // Fetch Firestore User Profile & Invoices
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const userDocRef = doc(db, 'users', user.uid);
          const userSnap = await getDoc(userDocRef);
          if (userSnap.exists()) {
            const data = userSnap.data();
            setUserProfile(data);
            setUserTier(data.tier || 'free');
          } else {
            // Initialize default user profile
            const newProfile = {
              displayName: user.displayName || user.email.split('@')[0],
              email: user.email,
              tier: 'free',
              createdAt: new Date().toISOString()
            };
            await setDoc(userDocRef, newProfile);
            setUserProfile(newProfile);
            setUserTier('free');
          }

          // Fetch Invoices
          const invoiceQuery = query(
            collection(db, 'invoices'),
            where('userId', '==', user.uid)
          );
          const invoiceSnap = await getDocs(invoiceQuery);
          const invoiceList = [];
          invoiceSnap.forEach((document) => {
            invoiceList.push(document.data());
          });
          // Sort invoices newest first
          invoiceList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          setInvoices(invoiceList);

        } catch (err) {
          console.warn('Failed to load user SaaS settings:', err);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  const triggerToast = (msg) => {
    setToastMessage(msg);
    setSaved(true);
  };

  const updatePreference = (key, value) => {
    setPreferences(prev => {
      const updated = { ...prev, [key]: value };
      localStorage.setItem('snow_scanner_prefs', JSON.stringify(updated));
      return updated;
    });
    triggerToast('Preferences Saved');
  };

  useEffect(() => {
    if (saved) {
      const timer = setTimeout(() => setSaved(false), 2000);
      return () => clearTimeout(timer);
    }
  }, [saved]);

  // ── Load real teammates from backend ──────────────────────────────────────
  const loadTeammates = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setTeammatesLoading(true);
    setTeammatesError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/teams/members', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load teammates');
      setTeammates(data.members || []);
    } catch (err) {
      setTeammatesError(err.message);
    } finally {
      setTeammatesLoading(false);
    }
  }, []);

  // Auto-load real teammates when tab becomes active
  useEffect(() => {
    if (activeTab === 'teammates') {
      const user = auth.currentUser;
      if (user) {
        loadTeammates();
      } else {
        const unsub = onAuthStateChanged(auth, (u) => {
          if (u) { loadTeammates(); unsub(); }
        });
      }
    }
  }, [activeTab, loadTeammates]);


  // ── Clear instance connection ──────────────────────────────────────────────
  const handleClearInstance = () => {
    if (window.confirm('Are you sure you want to unlink this instance connection?')) {
      sessionStorage.removeItem('snow_config');
      localStorage.removeItem('snow_config');
      setConfig(null);
      triggerToast('Instance Connection Cleared');
    }
  };

  // ── Send real invite ───────────────────────────────────────────────────────
  const handleInvite = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !inviteName.trim()) return;
    const user = auth.currentUser;
    if (!user) return;

    setInviteSending(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/teams/invite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          inviteeName: inviteName.trim(),
          inviteeEmail: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invite failed');

      setLastInviteUrl(data.acceptUrl || '');
      setInviteEmail('');
      setInviteName('');
      setInviteRole('Developer');
      triggerToast(data.message || `Invite sent to ${inviteEmail.trim()}`);
      // Refresh list
      await loadTeammates();
    } catch (err) {
      triggerToast(`Error: ${err.message}`);
    } finally {
      setInviteSending(false);
    }
  };

  // ── Remove teammate ────────────────────────────────────────────────────────
  const handleRemoveMember = async (memberId, memberName) => {
    if (!window.confirm(`Remove ${memberName} from the team?`)) return;
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/teams/members/${memberId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error);
      }
      setTeammates(prev => prev.filter(m => m.id !== memberId));
      triggerToast(`${memberName} removed from team`);
    } catch (err) {
      triggerToast(`Error: ${err.message}`);
    }
  };

  // ── Change role ────────────────────────────────────────────────────────────
  const handleRoleChange = async (memberId, newRole) => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/teams/members/${memberId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ role: newRole }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error);
      }
      setTeammates(prev => prev.map(m => m.id === memberId ? { ...m, role: newRole } : m));
      triggerToast(`Role updated to ${newRole}`);
    } catch (err) {
      triggerToast(`Error: ${err.message}`);
    }
  };

  const handleCardUpdate = (e) => {
    e.preventDefault();
    const digits = cardInput.number.replace(/\D/g, '');
    const last4 = digits.length >= 4 ? digits.slice(-4) : '4242';
    const [month, year] = cardInput.expiry.split('/');
    
    setCardDetails({
      last4,
      expMonth: month || '12',
      expYear: year || '28'
    });
    setIsEditingCard(false);
    setCardInput({ number: '', expiry: '', cvc: '' });
    triggerToast('Stripe payment details updated');
  };

  const [checkoutLoading, setCheckoutLoading] = useState(false);

  const handleUpgradeClick = async (tierName) => {
    const user = auth.currentUser;
    if (!user) {
      triggerToast('Please log in first');
      return;
    }

    setCheckoutLoading(true);
    try {
      const tierId = tierName.toLowerCase() === 'pro developer' || tierName.toLowerCase() === 'pro' ? 'pro' : 'enterprise';
      
      const idToken = await user.getIdToken();
      
      // 1. Load Razorpay script dynamically
      const loadScript = () => new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
      });
      const loaded = await loadScript();
      if (!loaded) throw new Error('Razorpay SDK failed to load');

      // 2. Create Subscription
      const res = await fetch('/api/billing/create-subscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          tier: tierId,
          interval: billingCycle,
          uid: user.uid,
          email: user.email
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create subscription');

      // 3. Open Razorpay Checkout Modal
      const options = {
        key: data.keyId,
        subscription_id: data.subscriptionId,
        name: 'ServiceNow Diagnostics',
        description: `${tierName} Plan (${billingCycle})`,
        prefill: {
          name: userProfile?.displayName || user.email.split('@')[0],
          email: user.email,
        },
        theme: {
          color: '#8B5CF6'
        },
        handler: function (response) {
          triggerToast('Subscription successful! Your account is being upgraded.');
          setTimeout(() => window.location.reload(), 2000);
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (response){
        triggerToast('Payment failed: ' + response.error.description);
      });
      rzp.open();
    } catch (err) {
      console.error('Checkout error:', err);
      triggerToast(err.message);
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!window.confirm('Are you sure you want to cancel your subscription?')) return;
    
    if (!userProfile?.stripeSubscriptionId) { 
      triggerToast('No active subscription found');
      return;
    }

    setCheckoutLoading(true);
    try {
      const res = await fetch('/api/billing/cancel-subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriptionId: userProfile.stripeSubscriptionId,
          uid: auth.currentUser.uid
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      triggerToast('Subscription canceled successfully. Downgraded to Free tier.');
      setUserTier('free');
    } catch (err) {
      triggerToast(err.message);
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Check for success/cancel params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('session_id')) {
      triggerToast('Subscription successful! Your account is being upgraded.');
      // Remove query param
      window.history.replaceState(null, '', window.location.pathname + '?tab=billing');
    }
    if (params.get('canceled')) {
      triggerToast('Checkout was canceled.');
      window.history.replaceState(null, '', window.location.pathname + '?tab=billing');
    }
  }, []);

  const handleUpgradeSubmit = async (e) => {
    e.preventDefault();
    // No longer used, handled by Stripe Checkout directly.
  };

  const handleDownloadInvoice = (invoiceId, date, amount, tier) => {
    const invoiceContent = `===========================================
SERVICENOW DIAGNOSTICS INC. - INVOICE
===========================================
Invoice ID: ${invoiceId}
Date: ${date}
Amount Paid: ${amount}
Subscription Plan: ${tier.toUpperCase()} Plan
Status: Paid (via Stripe Integration)
Customer ID: cus_QL89j20dxla9

Thank you for scanning with ServiceNow Instance Scan!
===========================================`;
    const blob = new Blob([invoiceContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${invoiceId}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    triggerToast(`Downloaded ${invoiceId}`);
  };

  return (
    <div className="flex flex-col h-full relative animate-fade-in-up">
      <header className="px-8 py-6 mb-4 mt-2 sticky top-0 z-10">
        <h2 className="text-3xl font-light tracking-tight text-text-h">Settings</h2>
        <p className="text-[11px] text-text-3 uppercase tracking-[0.15em] font-medium mt-2">Manage settings, teams, and billing tiers</p>
      </header>

      {/* Tabs list navigation */}
      <div className="px-8 mb-6">
        <div className="flex border-b border-glass-border">
          <button 
            onClick={() => setActiveTab('prefs')}
            className={`px-6 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'prefs' ? 'border-primary text-text-h' : 'border-transparent text-text-3 hover:text-text-2'}`}
          >
            <SettingsIcon size={14} /> Scanner Prefs
          </button>
          <button 
            onClick={() => setActiveTab('teammates')}
            className={`px-6 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'teammates' ? 'border-primary text-text-h' : 'border-transparent text-text-3 hover:text-text-2'}`}
          >
            <Users size={14} /> Teammates
          </button>
          <button 
            onClick={() => setActiveTab('billing')}
            className={`px-6 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'billing' ? 'border-primary text-text-h' : 'border-transparent text-text-3 hover:text-text-2'}`}
          >
            <CreditCard size={14} /> Billing & Stripe
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-8 pb-8 space-y-8 max-w-4xl">
        
        {/* Tab 1: Scanner Preferences */}
        {activeTab === 'prefs' && (
          <div className="space-y-8 animate-fade-in-up">
            {/* Instance Connection */}
            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Active Instance</h3>
              <div className="clay-card p-8 shadow-glow-primary">
                {config ? (
                  <div className="space-y-6">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-success-bg flex items-center justify-center text-success border border-[rgba(16,185,129,0.3)] shadow-[0_0_15px_rgba(16,185,129,0.15)]">
                        <Server size={24} />
                      </div>
                      <div>
                        <h4 className="text-lg font-medium text-text-h">Connected</h4>
                        <p className="text-[11px] text-text-3 uppercase tracking-widest font-mono mt-1">Authenticated to ServiceNow PDI</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-black/5 dark:bg-black/30 border border-glass-border rounded-xl p-4">
                        <span className="block text-[10px] uppercase text-text-3 font-bold tracking-widest mb-1">Instance URL</span>
                        <span className="text-sm font-mono text-text-1">{config.url}</span>
                      </div>
                      <div className="bg-black/5 dark:bg-black/30 border border-glass-border rounded-xl p-4">
                        <span className="block text-[10px] uppercase text-text-3 font-bold tracking-widest mb-1">Username</span>
                        <span className="text-sm font-mono text-text-1">{config.username}</span>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-glass-border flex justify-end">
                      <button 
                        onClick={handleClearInstance}
                        className="clay-btn px-4 py-2 text-danger hover:bg-danger-bg transition-colors cursor-pointer text-xs font-semibold uppercase tracking-wider"
                      >
                        <Trash2 size={16} /> Unlink Instance
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <Server size={40} className="text-text-3 mb-4 opacity-50" />
                    <h4 className="text-lg font-light text-text-h mb-2">No Instance Connected</h4>
                    <p className="text-sm text-text-2 mb-6 max-w-sm">Connect a ServiceNow instance to perform diagnostics.</p>
                    <button
                      onClick={() => navigate('/app/connect')}
                      className="clay-btn clay-btn-primary px-6 py-3 text-sm cursor-pointer"
                    >
                      Connect Now
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Scanner Preferences */}
            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Scanner Preferences</h3>
              <div className="clay-card p-8 space-y-6 shadow-glow-primary">
                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag Synchronous Calls</h4>
                    <p className="text-xs text-text-3 mt-1">Detect synchronous GlideRecord calls and g_form.getReference() without callback.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagSyncCalls', !preferences.flagSyncCalls)}
                    className={`glass-switch-bg ${preferences.flagSyncCalls ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag DOM Manipulation</h4>
                    <p className="text-xs text-text-3 mt-1">Flag direct DOM manipulation via document APIs, jQuery or $ references in client scripts.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagDomAccess', !preferences.flagDomAccess)}
                    className={`glass-switch-bg ${preferences.flagDomAccess ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag N+1 Queries</h4>
                    <p className="text-xs text-text-3 mt-1">Identify performance anti-patterns like instantiating GlideRecords inside loops.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagN1Queries', !preferences.flagN1Queries)}
                    className={`glass-switch-bg ${preferences.flagN1Queries ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag Hardcoded IDs</h4>
                    <p className="text-xs text-text-3 mt-1">Flag hardcoded 32-character sys_id patterns inside rule scripts.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagHardcodedSysIds', !preferences.flagHardcodedSysIds)}
                    className={`glass-switch-bg ${preferences.flagHardcodedSysIds ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag Recursive Updates</h4>
                    <p className="text-xs text-text-3 mt-1">Detect <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">current.update()</code> in before/display rules that cause infinite loops.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagUpdateInBeforeBR', !preferences.flagUpdateInBeforeBR)}
                    className={`glass-switch-bg ${preferences.flagUpdateInBeforeBR !== false ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag GlideRecord in Client</h4>
                    <p className="text-xs text-text-3 mt-1">Detect <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">new GlideRecord()</code> inside Client Scripts (use GlideAjax instead).</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagGlideRecordInClient', !preferences.flagGlideRecordInClient)}
                    className={`glass-switch-bg ${preferences.flagGlideRecordInClient !== false ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag Stray Debug Logs</h4>
                    <p className="text-xs text-text-3 mt-1">Detect <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">gs.log/info()</code> and <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">console.log()</code> statements left in code.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagDebugLogs', !preferences.flagDebugLogs)}
                    className={`glass-switch-bg ${preferences.flagDebugLogs !== false ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between pb-4 border-b border-glass-border">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag Eval Usage</h4>
                    <p className="text-xs text-text-3 mt-1">Flag dangerous <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">eval()</code> or <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">setTimeout(string)</code> security risks.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagEvalUsage', !preferences.flagEvalUsage)}
                    className={`glass-switch-bg ${preferences.flagEvalUsage !== false ? 'glass-switch-checked' : ''}`}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">Flag Missing setLimit(1)</h4>
                    <p className="text-xs text-text-3 mt-1">Detect single query lookups missing <code className="bg-[#111] px-1 py-0.5 rounded text-[10px]">.setLimit(1)</code> memory protections.</p>
                  </div>
                  <div 
                    onClick={() => updatePreference('flagMissingSetLimit', !preferences.flagMissingSetLimit)}
                    className={`glass-switch-bg ${preferences.flagMissingSetLimit !== false ? 'glass-switch-checked' : ''}`}
                  />
                </div>
              </div>
            </section>

            {/* Cache Management */}
            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Cache Management</h3>
              <div className="clay-card p-8 shadow-glow-primary">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-medium text-text-h">ServiceNow Script Cache</h4>
                    <p className="text-xs text-text-3 mt-1">
                      The application caches fetched ServiceNow code structures locally to enable fast scanning and differential checks.
                    </p>
                  </div>
                  <button 
                    onClick={async () => {
                      if (window.confirm('Are you sure you want to clear the local ServiceNow script cache? Next scans will fetch fresh records.')) {
                        try {
                          const req = await fetch('/api/analysis/clear-cache', { method: 'POST' });
                          const res = await req.json();
                          if (res.success) {
                            triggerToast('Cache Cleared Successfully');
                          }
                        } catch (e) {
                          console.error('Failed to clear cache:', e);
                        }
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 px-4 py-2.5 text-warning hover:bg-warning-bg rounded-xl border border-transparent hover:border-warning/30 text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Clear Cache File
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Tab 2: Teammates */}
        {activeTab === 'teammates' && (
          <div className="space-y-8 animate-fade-in-up">

            {/* Last invite URL banner */}
            {lastInviteUrl && (
              <div className="glass border border-primary/30 rounded-2xl px-5 py-4 flex items-center gap-4 animate-fade-in-up shadow-glow-primary">
                <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                  <Link2 size={16} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] uppercase font-bold text-primary tracking-widest mb-1">Invite Link Created</p>
                  <p className="text-xs font-mono text-text-2 truncate">{lastInviteUrl}</p>
                </div>
                <button
                  onClick={() => { navigator.clipboard.writeText(lastInviteUrl); triggerToast('Invite link copied!'); }}
                  className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-primary hover:underline cursor-pointer"
                >
                  Copy Link
                </button>
                <button onClick={() => setLastInviteUrl('')} className="shrink-0 text-text-3 hover:text-text-1 cursor-pointer"><X size={14} /></button>
              </div>
            )}

            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Workspace Coworkers</h3>
              
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                
                {/* Members list */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="clay-card p-6 shadow-glow-primary">
                    <div className="flex justify-between items-center mb-6">
                      <div>
                        <h4 className="text-sm font-semibold text-text-h">Active Seats</h4>
                        <p className="text-xs text-text-3 mt-0.5">Manage permissions and team access</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={loadTeammates}
                          disabled={teammatesLoading}
                          title="Refresh team list"
                          className="p-1.5 rounded-lg text-text-3 hover:text-text-1 hover:bg-black/20 transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <RefreshCw size={13} className={teammatesLoading ? 'animate-spin' : ''} />
                        </button>
                        <span className="text-[10px] uppercase font-bold tracking-widest px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary">
                          {teammates.length} seat{teammates.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>

                    {teammatesError && (
                      <div className="mb-4 px-4 py-3 rounded-xl bg-danger-bg border border-danger/20 text-xs text-danger flex items-center gap-2">
                        <AlertTriangle size={13} />
                        {teammatesError}
                        <button onClick={loadTeammates} className="ml-auto underline cursor-pointer">Retry</button>
                      </div>
                    )}

                    {teammatesLoading && teammates.length === 0 ? (
                      <div className="flex items-center gap-3 py-8 justify-center text-text-3">
                        <RefreshCw size={18} className="animate-spin" />
                        <span className="text-sm">Loading team…</span>
                      </div>
                    ) : teammates.length === 0 ? (
                      <div className="flex flex-col items-center py-8 text-center text-text-3">
                        <Users size={32} className="opacity-30 mb-3" />
                        <p className="text-sm">No team members yet</p>
                        <p className="text-xs mt-1">Send an invite to add your first coworker.</p>
                      </div>
                    ) : (
                      <div className="divide-y divide-glass-border/40">
                        {teammates.map(member => (
                          <div key={member.id} className="py-4 flex justify-between items-start gap-3 first:pt-0 last:pb-0">
                            {/* Avatar + info */}
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary text-xs font-bold shrink-0 uppercase">
                                {(member.name || '?')[0]}
                              </div>
                              <div className="min-w-0">
                                <h5 className="text-sm font-medium text-text-h truncate">{member.name}</h5>
                                <span className="block text-xs font-mono text-text-3 truncate">{member.email}</span>
                              </div>
                            </div>
                            
                            <div className="flex items-center gap-2 shrink-0">
                              {/* Role badge / selector */}
                              {member.role === 'Owner' ? (
                                <span className="text-[9px] uppercase font-mono tracking-widest px-2 py-0.5 rounded border bg-primary/10 text-primary border-primary/20">
                                  Owner
                                </span>
                              ) : (
                                <select
                                  value={member.role}
                                  onChange={(e) => handleRoleChange(member.id, e.target.value)}
                                  className="text-[9px] uppercase font-mono tracking-widest px-2 py-0.5 rounded clay-input text-text-2 cursor-pointer focus:outline-none"
                                >
                                  <option value="Developer">Developer</option>
                                  <option value="Auditor">Auditor</option>
                                  <option value="Admin">Admin</option>
                                </select>
                              )}
                              
                              {/* Status badge */}
                              <span className={`text-[9px] uppercase font-bold px-2 py-0.5 rounded ${
                                member.status === 'Active' 
                                  ? 'bg-success-bg text-success border border-success/10' 
                                  : 'bg-warning-bg text-warning border border-warning/10 animate-pulse'
                              }`}>
                                {member.status}
                              </span>

                              {/* Remove button (not for Owner) */}
                              {member.role !== 'Owner' && (
                                <button
                                  onClick={() => handleRemoveMember(member.id, member.name)}
                                  title="Remove from team"
                                  className="p-1 rounded-lg text-text-3 hover:text-danger hover:bg-danger-bg transition-colors cursor-pointer"
                                >
                                  <UserMinus size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Invite Teammate Form */}
                <div className="lg:col-span-5">
                  <div className="clay-card p-6 shadow-glow-primary">
                    <h4 className="text-sm font-semibold text-text-h uppercase tracking-widest pl-2 border-l-2 border-primary mb-4">
                      Invite Coworker
                    </h4>
                    <p className="text-xs text-text-3 leading-relaxed mb-6">
                      Add a coworker to your organization. They'll receive an email with a join link, or you can copy and send the link manually.
                    </p>

                    <form onSubmit={handleInvite} className="space-y-4">
                      <div className="flex flex-col gap-1.5">
                        <label className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Coworker Name</label>
                        <input
                          type="text"
                          required
                          value={inviteName}
                          onChange={(e) => setInviteName(e.target.value)}
                          placeholder="e.g. Marcus Vance"
                          className="text-xs clay-input px-3 py-2.5 text-text-1 placeholder-text-3 outline-none focus:outline-none focus:border-primary/50"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Email Address</label>
                        <input
                          type="email"
                          required
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="e.g. m.vance@globex.com"
                          className="text-xs clay-input px-3 py-2.5 text-text-1 placeholder-text-3 outline-none focus:outline-none focus:border-primary/50"
                        />
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Access Level / Role</label>
                        <select
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value)}
                          className="text-xs clay-input px-3 py-2.5 text-text-1 focus:outline-none cursor-pointer w-full"
                        >
                          <option value="Developer" className="bg-[#05050a] text-text-1">Developer (Read/Scan)</option>
                          <option value="Auditor" className="bg-[#05050a] text-text-1">Auditor (Read/Download Reports)</option>
                          <option value="Admin" className="bg-[#05050a] text-text-1">Admin (Full Access & Billing)</option>
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={inviteSending}
                        className="clay-btn clay-btn-primary w-full py-3 text-xs font-semibold uppercase tracking-wider cursor-pointer mt-4"
                      >
                        {inviteSending ? (
                          <><RefreshCw size={14} className="animate-spin" /> Sending…</>
                        ) : (
                          <><UserPlus size={14} /> Send Team Invitation</>
                        )}
                      </button>
                    </form>

                    <p className="text-[10px] text-text-3 mt-4 text-center leading-relaxed">
                      If email isn't configured, copy the invite link from the banner above.
                    </p>
                  </div>
                </div>

              </div>
            </section>
          </div>
        )}

        {/* Tab 3: Billing & Stripe */}
        {activeTab === 'billing' && (
          <div className="space-y-8 animate-fade-in-up">
            
            {/* SaaS Tiers Pricing Cards Selector */}
            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Subscription Plan Options</h3>
              
              <div className="flex justify-center mb-6">
                <div className="pricing-toggle-container">
                  <div 
                    className="pricing-toggle-slider" 
                    style={{ 
                      width: '90px', 
                      transform: billingCycle === 'yearly' ? 'translateX(90px)' : 'translateX(0px)' 
                    }} 
                  />
                  <button 
                    onClick={() => setBillingCycle('monthly')}
                    className={`relative z-10 px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer w-[90px] ${billingCycle === 'monthly' ? 'text-white' : 'text-text-3'}`}
                  >
                    Monthly
                  </button>
                  <button 
                    onClick={() => setBillingCycle('yearly')}
                    className={`relative z-10 px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer w-[90px] ${billingCycle === 'yearly' ? 'text-white' : 'text-text-3'}`}
                  >
                    Yearly
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                {/* Free Plan */}
                <div className={`clay-card p-6 flex flex-col justify-between relative overflow-hidden ${userTier === 'free' ? 'border-primary/45 shadow-glow-primary' : ''}`}>
                  {userTier === 'free' && <div className="absolute top-0 right-0 bg-primary text-text-h text-[8px] uppercase tracking-widest font-bold px-3 py-1 rounded-bl-xl">Active</div>}
                  <div>
                    <h4 className="text-base font-semibold text-text-h">Free Tier</h4>
                    <p className="text-xs text-text-3 mt-1 leading-relaxed">Basic local XML auditing.</p>
                    <div className="my-5 flex items-baseline gap-1">
                      <span className="text-3xl font-light text-text-h font-mono">$0</span>
                      <span className="text-xs text-text-3">/mo</span>
                    </div>
                    <ul className="text-xs text-text-2 space-y-2 border-t border-glass-border/30 pt-4 mb-6">
                      <li>✓ Parse local XML sets</li>
                      <li>✓ Dependency map trees</li>
                      <li>✓ Remediator code fixes</li>
                      <li className="text-text-3">✗ Link live instances</li>
                      <li className="text-text-3">✗ CI/CD command builder</li>
                    </ul>
                  </div>
                  <button disabled className="w-full py-2.5 rounded-xl border border-glass-border text-xs text-text-3 font-semibold uppercase tracking-wider bg-black/10">
                    {userTier === 'free' ? 'Current Plan' : 'Free Tier'}
                  </button>
                </div>

                {/* Pro Plan */}
                <div className={`clay-card p-6 flex flex-col justify-between relative overflow-hidden ${userTier === 'pro' ? 'border-primary/45 shadow-glow-primary' : ''}`}>
                  {userTier === 'pro' && <div className="absolute top-0 right-0 bg-primary text-text-h text-[8px] uppercase tracking-widest font-bold px-3 py-1 rounded-bl-xl">Active</div>}
                  <div>
                    <h4 className="text-base font-semibold text-text-h">Pro Developer</h4>
                    <p className="text-xs text-text-3 mt-1 leading-relaxed">Remote links & CI integration.</p>
                    <div className="my-5 flex items-baseline gap-1">
                      <span className="text-3xl font-light text-text-h font-mono">{billingCycle === 'monthly' ? '$49' : '$39'}</span>
                      <span className="text-xs text-text-3">/mo</span>
                    </div>
                    <ul className="text-xs text-text-2 space-y-2 border-t border-glass-border/30 pt-4 mb-6">
                      <li>✓ Parse local XML sets</li>
                      <li>✓ Link ServiceNow PDIs</li>
                      <li>✓ CI/CD CLI generator</li>
                      <li>✓ 5 Active user seats</li>
                      <li className="text-text-3">✗ System gateway logs</li>
                    </ul>
                  </div>
                  <button 
                    onClick={() => handleUpgradeClick('Pro', billingCycle === 'monthly' ? '$49' : '$470')}
                    disabled={userTier === 'pro'}
                    className={`w-full py-2.5 transition-colors cursor-pointer ${userTier === 'pro' ? 'clay-btn opacity-50 cursor-not-allowed text-text-3 bg-black/10' : 'clay-btn clay-btn-primary'}`}
                  >
                    {userTier === 'pro' ? 'Current Plan' : userTier === 'enterprise' ? 'Downgrade' : 'Upgrade to Pro'}
                  </button>
                </div>

                {/* Enterprise Plan */}
                <div className={`clay-card p-6 flex flex-col justify-between relative overflow-hidden ${userTier === 'enterprise' ? 'border-primary/45 shadow-glow-primary' : ''}`}>
                  {userTier === 'enterprise' && <div className="absolute top-0 right-0 bg-primary text-text-h text-[8px] uppercase tracking-widest font-bold px-3 py-1 rounded-bl-xl">Active</div>}
                  <div>
                    <h4 className="text-base font-semibold text-text-h">Enterprise</h4>
                    <p className="text-xs text-text-3 mt-1 leading-relaxed">Platform telemetry & active feeds.</p>
                    <div className="my-5 flex items-baseline gap-1">
                      <span className="text-3xl font-light text-text-h font-mono">{billingCycle === 'monthly' ? '$199' : '$159'}</span>
                      <span className="text-xs text-text-3">/mo</span>
                    </div>
                    <ul className="text-xs text-text-2 space-y-2 border-t border-glass-border/30 pt-4 mb-6">
                      <li>✓ Link ServiceNow PDIs</li>
                      <li>✓ CI/CD CLI generator</li>
                      <li>✓ Admin gateway latency logs</li>
                      <li>✓ Heartbeat logs telemetry</li>
                      <li>✓ Unlimited coworker seats</li>
                    </ul>
                  </div>
                  <button 
                    onClick={() => handleUpgradeClick('Enterprise', billingCycle === 'monthly' ? '$199' : '$1,910')}
                    disabled={userTier === 'enterprise'}
                    className={`w-full py-2.5 transition-colors cursor-pointer ${userTier === 'enterprise' ? 'clay-btn opacity-50 cursor-not-allowed text-text-3 bg-black/10' : 'clay-btn clay-btn-primary'}`}
                  >
                    {userTier === 'enterprise' ? 'Current Plan' : 'Upgrade to Enterprise'}
                  </button>
                </div>
              </div>
            </section>

            {/* Active Subscription Details */}
            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Active Subscription</h3>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-stretch">
                
                {/* Active Plan Detail Box */}
                <div className="md:col-span-7 flex flex-col justify-between">
                  <div className="clay-card p-6 relative overflow-hidden flex-1 flex flex-col justify-between shadow-glow-primary">
                    <div className="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-bl-full pointer-events-none"></div>
                    
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                          <Building size={20} />
                        </div>
                        <div>
                          <h4 className="text-base font-bold text-text-h capitalize">{userTier} Diagnostics License</h4>
                          <span className="text-[10px] text-text-3 uppercase tracking-wider">Subscription Tier Status</span>
                        </div>
                      </div>

                      <div className="flex items-baseline gap-2 py-2">
                        <span className="text-3xl font-light text-text-h font-mono">
                          {userTier === 'free' ? '$0' : userTier === 'pro' ? (billingCycle === 'monthly' ? '$49' : '$39') : (billingCycle === 'monthly' ? '$199' : '$159')}
                        </span>
                        <span className="text-xs text-text-3">/ user / month ({billingCycle === 'monthly' ? 'billed monthly' : 'billed annually'})</span>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-glass-border/30 text-xs">
                        <div className="flex justify-between">
                          <span className="text-text-2">Next Billing Date</span>
                          <span className="text-text-h font-medium">{userTier === 'free' ? 'N/A' : 'July 15, 2026'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-text-2">Registered Seats</span>
                          <span className="text-text-h font-medium">{userTier === 'enterprise' ? 'Unlimited active seats' : `${teammates.length} of 5 active seats`}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-text-2">Razorpay Subscription ID</span>
                          <span className="text-text-3 font-mono">{userProfile?.stripeSubscriptionId || 'Not registered'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Razorpay Management */}
                <div className="md:col-span-5 flex flex-col justify-between">
                  <div className="clay-card p-6 flex-1 flex flex-col justify-between shadow-glow-primary">
                    <div className="space-y-4">
                      <div className="flex justify-between items-center">
                        <h4 className="text-xs font-semibold uppercase tracking-widest text-text-3">Manage Subscription</h4>
                        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-success-bg text-success border border-success/20 text-[9px] uppercase font-bold">
                          <Lock size={9} /> Secure
                        </div>
                      </div>

                      <div className="bg-black/5 dark:bg-black/30 border border-glass-border rounded-xl p-6 flex flex-col items-center justify-center text-center">
                        <CreditCard size={32} className="text-text-3 mb-3 opacity-70" />
                        <h5 className="text-sm font-semibold text-text-h mb-1">Cancel Plan</h5>
                        <p className="text-[10px] text-text-2 mb-4 uppercase tracking-wider">Downgrade to free tier immediately</p>
                        
                        <button 
                          onClick={handleCancelSubscription}
                          disabled={checkoutLoading || !userProfile?.stripeSubscriptionId}
                          className="px-6 py-2.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50 w-full bg-danger-bg text-danger hover:bg-danger/20 border border-danger/30"
                        >
                          {checkoutLoading ? 'Processing...' : 'Cancel Subscription'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </section>

            {/* Invoices receipt list */}
            <section>
              <h3 className="text-sm font-semibold text-text-2 mb-4 uppercase tracking-widest pl-2 border-l-2 border-primary">Invoice Receipts</h3>
              
              <div className="clay-card p-6 shadow-glow-primary">
                {invoices.length === 0 ? (
                  <div className="py-6 text-center text-xs text-text-3 font-mono">
                    No billing transactions found.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-glass-border text-text-3 uppercase tracking-wider font-bold">
                          <th className="pb-3 font-semibold">Billing Date</th>
                          <th className="pb-3 font-semibold">Invoice Number</th>
                          <th className="pb-3 font-semibold text-right">Amount</th>
                          <th className="pb-3 font-semibold text-center">Status</th>
                          <th className="pb-3 text-right font-semibold">Receipt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-glass-border/40 font-mono text-text-2">
                        {invoices.map((inv) => (
                          <tr key={inv.invoiceId} className="hover:bg-glass-surface/10 transition-colors">
                            <td className="py-3 font-sans text-text-h">{new Date(inv.createdAt).toLocaleDateString()}</td>
                            <td className="py-3 text-text-3">{inv.invoiceId}</td>
                            <td className="py-3 text-right font-bold text-text-h">{inv.amount}</td>
                            <td className="py-3 text-center">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-success-bg text-success border border-success/15 text-[9px] uppercase font-bold">
                                Paid
                              </span>
                            </td>
                            <td className="py-3 text-right">
                              <button 
                                onClick={() => handleDownloadInvoice(inv.invoiceId, new Date(inv.createdAt).toLocaleDateString(), inv.amount, inv.tier)}
                                className="text-xs text-primary hover:text-primary-glow flex items-center justify-end gap-1 ml-auto cursor-pointer font-bold tracking-wider uppercase text-[10px]"
                              >
                                <Download size={12} /> Download
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>

          </div>
        )}

      </div>

      {/* Note: Stripe Checkout Simulator removed in favor of real integration */}

      {/* Auto-Saved Toast Feedback */}
      {saved && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-success-bg border border-success/30 text-success text-xs font-semibold tracking-wider uppercase shadow-glow-success animate-fade-in-up flex items-center gap-2">
          <CheckCircle size={14} className="text-success" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
