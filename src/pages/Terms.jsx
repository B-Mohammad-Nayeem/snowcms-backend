import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft } from 'lucide-react';

export default function Terms() {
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
        <h1 className="text-4xl md:text-5xl font-light text-text-h mb-4">Terms and Conditions</h1>
        <p className="text-sm text-text-3 font-medium mb-12">Effective Date: {new Date().toLocaleDateString()}</p>

        <div className="space-y-12 text-text-2 font-light text-sm leading-relaxed">
          
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">1. Agreement to Terms</h2>
            <p>
              These Terms and Conditions constitute a legally binding agreement made between you, whether personally or on behalf of an entity ("you") and Cynosure IT Innovations ("we," "us," or "our"), operating the SNOW Diagnostics website and associated SaaS platform (the "Service"). You agree that by accessing the Service, you have read, understood, and agree to be bound by all of these Terms and Conditions. If you do not agree with all of these terms, you are expressly prohibited from using the Service and must discontinue use immediately.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">2. Intellectual Property Rights</h2>
            <p>
              Unless otherwise indicated, the Service is our proprietary property. All source code, databases, functionality, software, website designs, audio, video, text, photographs, and graphics on the Site (collectively, the "Content") and the trademarks, service marks, and logos contained therein are owned or controlled by us or licensed to us, and are protected by copyright and trademark laws. 
            </p>
            <p>
              <strong>Important Exception:</strong> We claim absolutely no ownership over any ServiceNow metadata, scripts, business rules, or configurations that you scan using our platform. Your proprietary ServiceNow code remains strictly your intellectual property.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">3. User Representations and Authorization</h2>
            <p>
              By using the Service, you represent and warrant that:
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li>All registration information you submit will be true, accurate, current, and complete.</li>
              <li>You have the legal capacity and you agree to comply with these Terms and Conditions.</li>
              <li><strong>Authorized Access:</strong> You possess explicit, legal authorization from your organization or the instance owner to execute API queries and scan the target ServiceNow instance. You agree not to use SNOW Diagnostics to scan, probe, or interact with any ServiceNow environment for which you do not possess administrative clearance.</li>
              <li>You will not use the Service for any illegal or unauthorized purpose.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">4. Software as a Service (SaaS) Subscriptions and Billing</h2>
            <p>
              Access to premium features requires a paid subscription. By selecting a premium tier, you agree to pay SNOW Diagnostics the subscription fees indicated for that service.
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Billing Cycle:</strong> Subscription fees are billed in advance on a monthly or annual basis, depending on your selected plan.</li>
              <li><strong>Payment Processing:</strong> Payments are processed securely via our third-party provider, Razorpay. We do not store your raw credit card information.</li>
              <li><strong>Auto-Renewal:</strong> Your subscription will automatically renew at the end of each billing cycle unless you cancel it through your account dashboard prior to the renewal date.</li>
              <li><strong>Fair Use:</strong> We reserve the right to monitor API usage and restrict access if automated, excessive queries threaten the stability of our proxy servers.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">5. Artificial Intelligence (AI) Disclaimer</h2>
            <p>
              Our Service utilizes the Google Gemini API to provide automated code refactoring suggestions and "Deep Dive" diagnostics. You acknowledge and agree that:
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li>AI-generated code fixes are predictive and may contain errors, logical flaws, or syntax issues.</li>
              <li>It is your sole responsibility to thoroughly peer-review, test in a sub-production environment, and validate any AI-generated code before deploying it to a production ServiceNow instance.</li>
              <li>SNOW Diagnostics bears zero liability for any instance downtime, data corruption, or operational failures resulting from the deployment of code suggested by our AI engine.</li>
            </ul>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">6. Limitation of Liability and Disclaimer of Warranties</h2>
            <p className="uppercase font-semibold text-text-1">
              THE SERVICE IS PROVIDED ON AN "AS-IS" AND "AS-AVAILABLE" BASIS. YOU AGREE THAT YOUR USE OF THE SERVICE WILL BE AT YOUR SOLE RISK.
            </p>
            <p>
              To the fullest extent permitted by law, we disclaim all warranties, express or implied, in connection with the Service and your use thereof, including, without limitation, the implied warranties of merchantability, fitness for a particular purpose, and non-infringement. We make no warranties or representations about the accuracy or completeness of the Service's diagnostic reports.
            </p>
            <p>
              In no event will we or our directors, employees, or agents be liable to you or any third party for any direct, indirect, consequential, exemplary, incidental, special, or punitive damages, including lost profit, lost revenue, loss of data, or other damages arising from your use of the Service, even if we have been advised of the possibility of such damages.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">7. Indemnification</h2>
            <p>
              You agree to defend, indemnify, and hold us harmless, including our subsidiaries, affiliates, and all of our respective officers, agents, partners, and employees, from and against any loss, damage, liability, claim, or demand, including reasonable attorneys' fees and expenses, made by any third party due to or arising out of: (1) your use of the Service; (2) breach of these Terms; (3) your violation of the rights of a third party; or (4) your unauthorized scanning or modification of a ServiceNow instance.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">8. Governing Law and Dispute Resolution</h2>
            <p>
              These Terms shall be governed by and defined following the laws of your jurisdiction of incorporation, without regard to its conflict of law principles. Any legal action of whatever nature brought by either you or us shall be commenced or prosecuted in the state and federal courts located within that jurisdiction, and the parties hereby consent to, and waive all defenses of lack of personal jurisdiction and forum non conveniens with respect to venue and jurisdiction.
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-semibold text-text-h">9. Contact Us</h2>
            <p>
              In order to resolve a complaint regarding the Service or to receive further information regarding use of the Service, please contact us at: <strong>legal@gocynosure.com</strong>
            </p>
          </section>

        </div>
      </main>
    </div>
  );
}
