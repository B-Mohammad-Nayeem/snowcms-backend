import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  updateProfile,
  onAuthStateChanged
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import { Mail, Lock, User, AlertCircle, Loader2, ShieldCheck } from 'lucide-react';

export default function Auth() {
  const navigate = useNavigate();
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Redirect if already logged in
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        const params = new URLSearchParams(window.location.search);
        const redirectTo = params.get('redirect') || '/app';
        navigate(redirectTo);
      }
    });
    return () => unsubscribe();
  }, [navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    
    if (!email.trim() || !password) {
      setError('Please fill in all required fields.');
      return;
    }
    if (!isLogin && !name.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setLoading(true);

    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(userCredential.user, { displayName: name.trim() });
      }
      const params = new URLSearchParams(window.location.search);
      const redirectTo = params.get('redirect') || '/app';
      navigate(redirectTo);
    } catch (err) {
      console.error(err);
      let errMsg = err.message;
      if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        errMsg = 'Invalid email or password credentials.';
      } else if (err.code === 'auth/email-already-in-use') {
        errMsg = 'An account with this email address already exists.';
      } else if (err.code === 'auth/weak-password') {
        errMsg = 'Password must be at least 6 characters.';
      } else if (err.code === 'auth/invalid-email') {
        errMsg = 'Please enter a valid email address.';
      } else if (err.code === 'auth/operation-not-allowed') {
        errMsg = 'Email/Password Authentication is disabled in your Firebase console. Go to Authentication > Sign-in method in Firebase Console and enable "Email/Password".';
      }
      setError(errMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-screen flex flex-col justify-center items-center p-4 relative overflow-hidden bg-bg">
      
      {/* Background radial glowing effects */}
      <div className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none"></div>

      <div className="w-full max-w-md relative z-10">
        
        {/* Glowing Logo */}
        <div className="flex items-center gap-3 justify-center mb-8 animate-fade-in-up">
          <div className="w-3.5 h-3.5 rounded-full bg-primary shadow-[0_0_15px_var(--color-primary-glow)]"></div>
          <h1 className="text-xl font-semibold tracking-widest text-text-h font-sans">
            SNOW <span className="font-light text-text-3">DIAGNOSTICS</span>
          </h1>
        </div>

        {/* Auth Clay Card */}
        <div className="clay-card p-8 shadow-glow-primary animate-fade-in-up">
          
          <div className="text-center mb-6">
            <h2 className="text-2xl font-light text-text-h tracking-tight">
              {isLogin ? 'Welcome Back' : 'Create Account'}
            </h2>
            <p className="text-xs text-text-3 mt-1.5 uppercase tracking-wider font-mono">
              {isLogin ? 'Instance Scan Engine Platform' : 'Start Auditor Team License'}
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 bg-danger-bg border border-danger/30 text-danger rounded-xl flex gap-2.5 items-start text-xs font-mono animate-fade-in">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            
            {/* Full Name (Sign Up only) */}
            {!isLogin && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] uppercase font-bold text-text-3 tracking-widest">Full Name</label>
                <div className="relative">
                  <User size={14} className="absolute left-3 top-3.5 text-text-3" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Marcus Vance"
                    className="w-full text-xs clay-input pl-9 pr-4 py-3 text-text-1 placeholder-text-3 outline-none focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Email Address */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] uppercase font-bold text-text-3 tracking-widest">Email Address</label>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-3.5 text-text-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="m.vance@globex.com"
                  className="w-full text-xs clay-input pl-9 pr-4 py-3 text-text-1 placeholder-text-3 outline-none focus:outline-none"
                />
              </div>
            </div>

            {/* Password */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] uppercase font-bold text-text-3 tracking-widest">Password</label>
              <div className="relative">
                <Lock size={14} className="absolute left-3 top-3.5 text-text-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full text-xs clay-input pl-9 pr-4 py-3 text-text-1 placeholder-text-3 outline-none focus:outline-none"
                />
              </div>
            </div>

            {/* Submit Action */}
            <button
              type="submit"
              disabled={loading}
              className="clay-btn clay-btn-primary w-full py-3.5 text-xs font-semibold uppercase tracking-wider cursor-pointer mt-6"
            >
              {loading ? (
                <>
                  <Loader2 size={14} className="animate-spin text-white" />
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={14} />
                  <span>{isLogin ? 'Sign In to Dashboard' : 'Register Account'}</span>
                </>
              )}
            </button>
          </form>

          {/* Toggle login/register mode */}
          <div className="mt-6 pt-5 border-t border-glass-border/30 text-center">
            <button
              onClick={() => {
                setIsLogin(!isLogin);
                setError('');
              }}
              className="text-xs text-text-3 hover:text-text-1 transition-colors cursor-pointer"
            >
              {isLogin ? (
                <>
                  New to SNOW Diagnostics?{' '}
                  <span className="text-primary font-bold hover:underline">Create an account</span>
                </>
              ) : (
                <>
                  Already have an auditor account?{' '}
                  <span className="text-primary font-bold hover:underline">Sign In</span>
                </>
              )}
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}
