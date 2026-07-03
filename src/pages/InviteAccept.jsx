import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UserCheck, AlertTriangle, Loader2, CheckCircle2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';

export default function InviteAccept() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token');

  const [inviteInfo, setInviteInfo] = useState(null);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'accepting' | 'done' | 'error'
  const [errorMsg, setErrorMsg] = useState('');
  const [currentUser, setCurrentUser] = useState(null);

  // Watch auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, user => setCurrentUser(user));
    return () => unsub();
  }, []);

  // Fetch invite info (public endpoint — no auth needed)
  useEffect(() => {
    if (!token) {
      setStatus('error');
      setErrorMsg('Invalid invite link — no token found.');
      return;
    }

    fetch(`/api/teams/invite/info/${token}`)
      .then(r => r.json())
      .then(data => {
        if (data.error) {
          setStatus('error');
          setErrorMsg(data.error);
        } else if (data.status !== 'pending') {
          setStatus('error');
          setErrorMsg(`This invite has already been ${data.status}.`);
        } else {
          setInviteInfo(data);
          setStatus('ready');
        }
      })
      .catch(() => {
        setStatus('error');
        setErrorMsg('Failed to load invite info. Please try again.');
      });
  }, [token]);

  const handleAccept = async () => {
    if (!currentUser) {
      // Redirect to login, then come back
      navigate(`/auth?redirect=/app/invite/accept?token=${token}`);
      return;
    }

    setStatus('accepting');
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/teams/accept', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Accept failed');
      setStatus('done');
      setTimeout(() => navigate('/app/settings?tab=teammates'), 2500);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err.message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg px-4">
      <div className="glass border border-glass-border rounded-[28px] p-10 max-w-md w-full shadow-glow-primary text-center animate-fade-in-up">
        {/* Logo / Brand */}
        <div className="flex justify-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shadow-glow-primary">
            <UserCheck size={28} className="text-primary" />
          </div>
        </div>

        <p className="text-[10px] uppercase tracking-[0.2em] text-text-3 font-bold mb-1">ServiceNow Instance Scan</p>
        <h1 className="text-2xl font-light text-text-h mb-6">Team Invitation</h1>

        {/* Loading state */}
        {status === 'loading' && (
          <div className="flex flex-col items-center gap-4 py-4">
            <Loader2 size={32} className="text-primary animate-spin" />
            <p className="text-sm text-text-3">Loading invite details…</p>
          </div>
        )}

        {/* Invite info — ready to accept */}
        {(status === 'ready' || status === 'accepting') && inviteInfo && (
          <div className="space-y-6">
            <div className="bg-black/20 border border-glass-border rounded-2xl p-5 text-left space-y-3">
              <div>
                <span className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Invited by</span>
                <p className="text-sm font-medium text-text-h">{inviteInfo.ownerName}</p>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Your name</span>
                <p className="text-sm font-medium text-text-h">{inviteInfo.inviteeName}</p>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Email</span>
                <p className="text-sm font-mono text-text-2">{inviteInfo.inviteeEmail}</p>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-text-3 tracking-widest">Role</span>
                <p className="text-sm font-medium text-primary">{inviteInfo.role}</p>
              </div>
            </div>

            {!currentUser && (
              <p className="text-xs text-warning bg-warning-bg border border-warning/20 rounded-xl px-4 py-3">
                You'll be asked to sign in or create an account before joining.
              </p>
            )}

            <button
              onClick={handleAccept}
              disabled={status === 'accepting'}
              className="btn-primary w-full py-3.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {status === 'accepting' ? (
                <><Loader2 size={16} className="animate-spin" /> Joining Team…</>
              ) : (
                <><UserCheck size={16} /> Accept Invitation</>
              )}
            </button>
          </div>
        )}

        {/* Success */}
        {status === 'done' && (
          <div className="flex flex-col items-center gap-4 py-4">
            <CheckCircle2 size={48} className="text-success" />
            <h2 className="text-lg font-semibold text-text-h">You're in!</h2>
            <p className="text-sm text-text-3">Welcome to the team. Redirecting to your settings…</p>
          </div>
        )}

        {/* Error */}
        {status === 'error' && (
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="w-12 h-12 rounded-xl bg-danger-bg border border-danger/20 flex items-center justify-center">
              <AlertTriangle size={24} className="text-danger" />
            </div>
            <h2 className="text-lg font-semibold text-text-h">Invite Unavailable</h2>
            <p className="text-sm text-text-3">{errorMsg}</p>
            <button
              onClick={() => navigate('/app')}
              className="btn-primary px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Go to Dashboard
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
