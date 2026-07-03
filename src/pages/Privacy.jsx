import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft } from 'lucide-react';

export default function Privacy() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background text-text-1 font-sans selection:bg-primary-glow">
      <nav className="px-6 md:px-8 py-5 flex items-center justify-between border-b border-glass-border/40 backdrop-blur-md sticky top-0 bg-background/80 z-50">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/')}>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-primary to-[#ec4899] flex items-center justify-center shadow-[0_0_15px_rgba(139,92,246,0.4)]">
            <Activity size={18} className="text-white" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-text-h">
            SNOW <span className="font-light text-text-2">Diagnostics</span>
          </span>
        </div>
        <button
          onClick={() => navigate('/')}
          className="btn-secondary px-4 py-2 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 transition-all cursor-pointer"
        >
          <ArrowLeft size={14} /> Back to Home
        </button>
      </nav>

      <main className="max-w-4xl mx-auto px-6 md:px-8 py-16">
        <h1 className="text-4xl md:text-5xl font-light text-text-h mb-4">Privacy Policy & Data Processing Agreement</h1>
        <p className="text-sm text-text-3 font-medium mb-12">Effective Date: {new Date().toLocaleDateString()}</p>

        <div className="space-y-12 text-text-2 font-light text-sm leading-relaxed">
          
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">1. Introduction and Scope</h2>
            <p>
              Cynosure IT Innovations ("we," "us," or "our"), operating as SNOW Diagnostics, is committed to protecting your privacy and ensuring the highest level of security for your proprietary code. This Privacy Policy outlines our practices regarding the collection, use, processing, and disclosure of information when you use our SaaS application, website, and associated services.
            </p>
            <p>
              Given the nature of our product—analyzing proprietary ServiceNow architecture—this policy specifically details our **Zero Code Retention Architecture** and how we handle third-party AI integrations.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">2. Full Transparency: The Zero Code Retention Architecture</h2>
            <p>We operate under a strict philosophy of minimal data footprint. Here is exactly how your data and credentials flow through our systems:</p>
            <div className="bg-black/20 border border-glass-border p-6 rounded-2xl space-y-4">
              <div>
                <h3 className="font-bold text-primary mb-1">A. Credential Handling (Strictly Local)</h3>
                <p>Your ServiceNow Instance URL, Username, and Password are <strong>NEVER</strong> written to any cloud database, server log, or disk controlled by Cynosure IT Innovations. When you input them, they are encrypted and held exclusively within your browser's local or session storage architecture (DOM Storage).</p>
              </div>
              <div className="h-px bg-glass-border/30 w-full"></div>
              <div>
                <h3 className="font-bold text-primary mb-1">B. The Stateless API Proxy</h3>
                <p>Web browsers are restricted by CORS (Cross-Origin Resource Sharing) from communicating directly with your ServiceNow instance. To bypass this, when you initiate a scan, your browser securely transmits a transient payload to our Vercel Node.js backend. This backend acts purely as a stateless pass-through proxy. It connects to ServiceNow, runs the regex and AST diagnostics in memory, pipes the JSON report back to your browser, and <strong>immediately terminates the memory thread</strong>. Your code and credentials never touch a hard drive.</p>
              </div>
              <div className="h-px bg-glass-border/30 w-full"></div>
              <div>
                <h3 className="font-bold text-primary mb-1">C. What We Actually Store (Firestore)</h3>
                <p>The only data persistently stored in our secure Firebase database includes: your user profile (email address, full name), your subscription status (e.g., active, canceled), Razorpay Customer IDs (for billing reference), and aggregate, anonymized scan metrics (e.g., "Scan #123 found 5 High-severity conflicts"). <strong>We strictly do not save business rules, client scripts, or any metadata payloads.</strong></p>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">3. Information We Collect</h2>
            <p>While we do not store your code, we do collect specific types of personal and usage data to operate the business:</p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Account Information:</strong> Name, email address, and authentication tokens provided via Google or direct signup.</li>
              <li><strong>Billing Information:</strong> Processed securely via Razorpay. We do not collect or store full credit card numbers or CVV codes.</li>
              <li><strong>Usage Telemetry:</strong> Anonymized data regarding how you use the application (e.g., button clicks, time spent on page) to help us improve the UI/UX.</li>
              <li><strong>Device & Log Data:</strong> Standard server logs including IP addresses, browser types, and timestamped crash reports.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">4. Third-Party Sub-Processors</h2>
            <p>We utilize industry-leading third-party infrastructure to deliver SNOW Diagnostics. By using our service, you acknowledge that these sub-processors may handle transient data:</p>
            <ul className="list-disc pl-6 space-y-3">
              <li>
                <strong>Google Gemini AI:</strong> If you actively choose to use the "AI Deep Dive" refactoring feature, the specific flagged ServiceNow code snippet is transmitted to the Google Gemini API. This is necessary to generate the refactored XML. By triggering this feature, you consent to this specific snippet being processed by Google's language models. If your corporate policy forbids this, you must rely solely on our local offline XML scans.
              </li>
              <li><strong>Vercel Inc.:</strong> Hosts our frontend and serverless Node.js backend proxy.</li>
              <li><strong>Firebase (Google Cloud Platform):</strong> Provides our secure NoSQL database (Firestore) and authentication infrastructure.</li>
              <li><strong>Razorpay:</strong> Acts as our Merchant of Record for subscription billing.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">5. Cookies and Tracking Technologies</h2>
            <p>
              We use first-party cookies and Local Storage to maintain your session state, persist your theme preferences (dark mode/light mode), and securely hold your transient ServiceNow connection variables across page reloads. We do not use third-party tracking cookies for advertising or cross-site profiling.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">6. Data Subject Rights (GDPR & CCPA Compliance)</h2>
            <p>Depending on your jurisdiction, you have specific rights regarding your personal data:</p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Right to Access:</strong> You may request a copy of the personal data we hold about you.</li>
              <li><strong>Right to Erasure (Right to be Forgotten):</strong> You may request the complete deletion of your account and associated telemetry data from our Firebase servers.</li>
              <li><strong>Right to Rectification:</strong> You may correct inaccurate profile data via your Account Settings.</li>
            </ul>
            <p>To exercise any of these rights, please email us directly at the address below. We respond to all data subject requests within 30 days.</p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">7. Changes to this Privacy Policy</h2>
            <p>
              We may update our Privacy Policy from time to time. We will notify you of any material changes by posting the new Privacy Policy on this page and updating the "Effective Date" at the top. For substantial changes affecting how we handle your ServiceNow data, we will provide prominent notice via email or within the application dashboard.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">8. Contact Information</h2>
            <p>
              For any questions, concerns, or data deletion requests regarding this Privacy Policy, please contact our Data Protection Officer at: <strong>privacy@gocynosure.com</strong>
            </p>
          </section>

        </div>
      </main>
    </div>
  );
}
