import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft } from 'lucide-react';

export default function Refund() {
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
        <h1 className="text-4xl md:text-5xl font-light text-text-h mb-4">Refund & Cancellation Policy</h1>
        <p className="text-sm text-text-3 font-medium mb-12">Effective Date: {new Date().toLocaleDateString()}</p>

        <div className="space-y-12 text-text-2 font-light text-sm leading-relaxed">
          
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">1. Subscription Cancellations</h2>
            <p>
              Cynosure IT Innovations operates SNOW Diagnostics on a recurring subscription basis (monthly or annually). You maintain total control over your subscription and may cancel it at any time directly through the "Billing" tab in your Account Settings. 
            </p>
            <p>
              When you cancel your subscription:
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li>Your auto-renewal will be immediately disabled.</li>
              <li>You will retain full access to all premium tier features until the conclusion of your current paid billing cycle.</li>
              <li>We do not automatically issue pro-rated refunds for the remaining time in your billing cycle after cancellation.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">2. Standard Refund Eligibility</h2>
            <p>
              Because SNOW Diagnostics provides immediate access to digital proprietary tools, AI processing, and proxy infrastructure upon subscription, our default policy is that all subscription fees are non-refundable. However, we strive for fairness and will issue full or partial refunds under the following specific, verifiable conditions:
            </p>
            <ul className="list-disc pl-6 space-y-3">
              <li>
                <strong>Initial Purchase Grace Period:</strong> If you are a new customer and request a refund within exactly seven (7) days of your initial subscription purchase because the software does not meet your expectations, we will issue a full refund, no questions asked.
              </li>
              <li>
                <strong>Service Level Failures (Downtime):</strong> If the SNOW Diagnostics platform (excluding your own ServiceNow instance's latency) experiences catastrophic downtime exceeding 48 continuous hours, preventing you from executing scans, you are eligible for a pro-rated credit or refund for that month.
              </li>
              <li>
                <strong>Accidental Renewals:</strong> If you forgot to cancel an annual subscription and contact us within 72 hours of the renewal charge, we will refund the renewal charge and immediately downgrade your account.
              </li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">3. Non-Refundable Scenarios</h2>
            <p>
              We cannot process refunds, credits, or chargebacks under the following circumstances:
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li>You request a refund for a monthly subscription renewal more than 24 hours after the charge was successfully processed.</li>
              <li>You simply ceased using the application during your billing cycle but forgot to cancel.</li>
              <li>Your account was permanently terminated or suspended by our administrative team due to a violation of our Terms of Service (e.g., using the proxy for malicious DDOS attacks against unauthorized instances).</li>
              <li>The diagnostic failures are due to your target ServiceNow instance being offline, hibernating, or actively rejecting API requests due to your corporate firewall policies.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">4. Plan Upgrades and Downgrades</h2>
            <p>
              <strong>Upgrades:</strong> If you upgrade your plan (e.g., from Developer to Team), you will be charged a pro-rated amount immediately, and your new billing cycle will adjust accordingly.
            </p>
            <p>
              <strong>Downgrades:</strong> If you downgrade your plan, the new lower rate will take effect at the start of your *next* billing cycle. We do not issue cash refunds or credits for downgrades made midway through an active cycle.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">5. Chargebacks and Disputes</h2>
            <p>
              We kindly ask that you contact our support team to resolve any billing issues before initiating a chargeback dispute with your credit card company or bank. Fraudulent or unwarranted chargebacks will result in immediate, permanent termination of your SNOW Diagnostics account and potential banning of your associated email domain.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">6. How to Request a Refund</h2>
            <p>
              To initiate a refund request under the eligible conditions listed above, please email our billing department at <strong>billing@gocynosure.com</strong>.
            </p>
            <p>
              Please include:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>Your registered account email address.</li>
              <li>The Razorpay transaction ID or the date of the charge.</li>
              <li>A brief, clear explanation of your request.</li>
            </ul>
            <p>
              Refund processing times vary depending on Razorpay and your financial institution, but typically take 5 to 10 business days to appear on your statement after approval.
            </p>
          </section>

        </div>
      </main>
    </div>
  );
}
