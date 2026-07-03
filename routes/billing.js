const express = require('express');
const router = express.Router();
const Razorpay = require('razorpay');
const crypto = require('crypto');
require('dotenv').config();

// Initialize Razorpay with keys from .env
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock',
  key_secret: process.env.RAZORPAY_KEY_SECRET || 'secret_mock',
});

// Firebase references for the Webhook
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'snow-conflict-manager';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

// Helper: Convert JS to Firestore REST value
function toFsValue(v) {
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  return { stringValue: String(v) };
}

// ── GET /api/billing/config ───────────────────────────────────────────────────
router.get('/config', (req, res) => {
  res.json({ keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock' });
});

// ── POST /api/billing/create-subscription ────────────────────────────────────
router.post('/create-subscription', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }

  const { tier, interval, uid, email } = req.body;
  if (!uid || !email || !tier || !interval) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }

  // Plan IDs (Replace these with actual Plan IDs from your Razorpay Dashboard)
  const plans = {
    pro: {
      monthly: process.env.RAZORPAY_PLAN_PRO_MONTHLY || 'plan_mock_pro_monthly',
      yearly: process.env.RAZORPAY_PLAN_PRO_YEARLY || 'plan_mock_pro_yearly',
    },
    enterprise: {
      monthly: process.env.RAZORPAY_PLAN_ENT_MONTHLY || 'plan_mock_ent_monthly',
      yearly: process.env.RAZORPAY_PLAN_ENT_YEARLY || 'plan_mock_ent_yearly',
    }
  };

  const planId = plans[tier]?.[interval];
  if (!planId) {
    return res.status(400).json({ error: 'Invalid tier or interval selection' });
  }

  try {
    const subscription = await razorpay.subscriptions.create({
      plan_id: planId,
      customer_notify: 1,
      total_count: interval === 'yearly' ? 10 : 120,
      notes: {
        uid: uid,
        tier: tier
      }
    });

    res.json({ 
      subscriptionId: subscription.id,
      keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock'
    });
  } catch (err) {
    console.error('[razorpay] Create subscription error:', err);
    res.status(500).json({ error: err.message || 'Failed to create subscription' });
  }
});

// ── POST /api/billing/cancel-subscription ────────────────────────────────────
router.post('/cancel-subscription', async (req, res) => {
  const { subscriptionId, uid } = req.body;
  if (!subscriptionId || !uid) return res.status(400).json({ error: 'Missing required parameters' });

  try {
    await razorpay.subscriptions.cancel(subscriptionId);
    
    // Update user in Firestore to remove tier and sub ID
    const fields = {
      tier: toFsValue('free'),
      stripeSubscriptionId: toFsValue('') // We reuse this field name for Razorpay sub id for simplicity
    };
    
    const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    await fetch(`${FS_BASE}/users/${uid}?${mask}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields })
    });

    res.json({ success: true });
  } catch (err) {
    console.error('[razorpay] Cancel subscription error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/billing/webhook ────────────────────────────────────────────────
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || 'mock_secret';
  const signature = req.headers['x-razorpay-signature'];
  
  if (!signature) {
    return res.status(400).send('Missing Razorpay signature');
  }

  // Verify Signature
  const expectedSignature = crypto.createHmac('sha256', secret)
    .update(req.body)
    .digest('hex');

  if (expectedSignature !== signature) {
    if (process.env.RAZORPAY_WEBHOOK_SECRET) {
      return res.status(400).send('Invalid signature');
    } else {
      console.warn('[razorpay] Invalid signature, but secret not set. Allowing for local dev.');
    }
  }

  try {
    const event = JSON.parse(req.body.toString());

    if (event.event === 'subscription.activated' || event.event === 'subscription.charged') {
      const sub = event.payload.subscription.entity;
      const uid = sub.notes?.uid;
      const tier = sub.notes?.tier || 'pro';
      
      if (uid) {
        const fields = {
          tier: toFsValue(tier),
          stripeSubscriptionId: toFsValue(sub.id) // Reusing field name for compatibility
        };
        
        const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
        await fetch(`${FS_BASE}/users/${uid}?${mask}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields })
        });
        
        console.log(`[razorpay] User ${uid} upgraded to ${tier} via webhook`);
      }
    } else if (event.event === 'subscription.halted' || event.event === 'subscription.cancelled') {
      const sub = event.payload.subscription.entity;
      const uid = sub.notes?.uid;
      
      if (uid) {
        const fields = {
          tier: toFsValue('free'),
          stripeSubscriptionId: toFsValue('')
        };
        const mask = Object.keys(fields).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
        await fetch(`${FS_BASE}/users/${uid}?${mask}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields })
        });
        console.log(`[razorpay] User ${uid} downgraded to free via webhook`);
      }
    }

    res.json({ status: 'ok' });
  } catch (err) {
    console.error('[razorpay] Webhook handler error:', err);
    res.status(500).send('Webhook parsing failed');
  }
});

module.exports = router;
