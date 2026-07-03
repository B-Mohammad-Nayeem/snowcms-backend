const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const nodemailer = require('nodemailer');
require('dotenv').config();

// ── Config ────────────────────────────────────────────────────────────────────
const FIREBASE_API_KEY =
  process.env.FIREBASE_API_KEY || 'AIzaSyA-eUgeUdw0UwDDulnj3TXgjVOzT8GBKl8';
const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID || 'snow-conflict-manager';

// Firestore REST base URL
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

const firebaseService = require('../services/firebaseService');
const admin = firebaseService.admin;
const db = firebaseService.db;

// ── Firestore REST helpers ────────────────────────────────────────────────────
// Convert a JS value to Firestore REST value object
function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) fields[k] = toFsValue(val);
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

// Convert a Firestore REST value object back to a JS value
function fromFsValue(v) {
  if (!v) return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const obj = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) obj[k] = fromFsValue(val);
    return obj;
  }
  return null;
}

// Convert Firestore document to plain JS object
function fromDoc(doc) {
  if (!doc || !doc.fields) return null;
  const obj = {};
  for (const [k, v] of Object.entries(doc.fields)) obj[k] = fromFsValue(v);
  return obj;
}

// Build a Firestore fields object from a plain JS object
function toFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) fields[k] = toFsValue(v);
  return { fields };
}

// GET a document (returns null if 404)
async function fsGet(path, idToken) {
  if (db) {
    const snap = await db.doc(path).get();
    return snap.exists ? snap.data() : null;
  }
  const r = await fetch(`${FS_BASE}/${path}`, {
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Firestore GET ${path} failed: ${r.status} ${await r.text()}`);
  return fromDoc(await r.json());
}

// SET (create/overwrite) a document
async function fsSet(path, data, idToken) {
  if (db) {
    await db.doc(path).set(data);
    return data;
  }
  const r = await fetch(`${FS_BASE}/${path}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(toFields(data)),
  });
  if (!r.ok) throw new Error(`Firestore SET ${path} failed: ${r.status} ${await r.text()}`);
  return fromDoc(await r.json());
}

// UPDATE (merge) a document using fieldMask
async function fsUpdate(path, data, idToken) {
  if (db) {
    await db.doc(path).update(data);
    return data;
  }
  const keys = Object.keys(data);
  const mask = keys.map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const r = await fetch(`${FS_BASE}/${path}?${mask}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(toFields(data)),
  });
  if (!r.ok) throw new Error(`Firestore UPDATE ${path} failed: ${r.status} ${await r.text()}`);
  return fromDoc(await r.json());
}

// DELETE a document
async function fsDelete(path, idToken) {
  if (db) {
    await db.doc(path).delete();
    return;
  }
  const r = await fetch(`${FS_BASE}/${path}`, {
    method: 'DELETE',
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
  });
  if (!r.ok && r.status !== 404) throw new Error(`Firestore DELETE ${path} failed: ${r.status}`);
}

// LIST documents in a collection
async function fsList(path, idToken) {
  if (db) {
    const snap = await db.collection(path).get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }
  const r = await fetch(`${FS_BASE}/${path}`, {
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
  });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`Firestore LIST ${path} failed: ${r.status} ${await r.text()}`);
  const json = await r.json();
  if (!json.documents) return [];
  return json.documents.map(doc => {
    const id = doc.name.split('/').pop();
    return { id, ...fromDoc(doc) };
  });
}

// ── Email transport ───────────────────────────────────────────────────────────
function getTransporter() {
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

// ── Auth middleware: verify Firebase ID token via REST ────────────────────────
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }
  const idToken = authHeader.split('Bearer ')[1];
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    const data = await response.json();
    if (!response.ok || !data.users || data.users.length === 0) {
      console.error('[teams] Auth failed:', data.error?.message);
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    const user = data.users[0];
    req.uid = user.localId;
    req.email = user.email || '';
    req.displayName = user.displayName || user.email?.split('@')[0] || 'User';
    req.idToken = idToken; // pass through for Firestore REST calls
    next();
  } catch (err) {
    console.error('[teams] Token verification error:', err.message);
    return res.status(401).json({ error: 'Auth check failed: ' + err.message });
  }
}

// ── GET /api/teams/members ────────────────────────────────────────────────────
router.get('/members', requireAuth, async (req, res) => {
  try {
    const { uid, idToken } = req;

    // Load members subcollection
    const members = await fsList(`teams/${uid}/members`, idToken);

    // Load the owner's user profile
    const ownerData = await fsGet(`users/${uid}`, idToken) || {};
    const ownerEntry = {
      id: uid,
      uid,
      name: ownerData.displayName || req.displayName || 'Owner',
      email: ownerData.email || req.email || '',
      role: 'Owner',
      status: 'Active',
      joinedAt: ownerData.createdAt || new Date().toISOString(),
    };

    const allMembers = [ownerEntry, ...members.filter(m => m.uid !== uid)];
    res.json({ members: allMembers, teamOwnerId: uid });
  } catch (err) {
    console.error('[teams] /members error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/teams/invite ────────────────────────────────────────────────────
router.post('/invite', requireAuth, async (req, res) => {
  const { inviteeName, inviteeEmail, role } = req.body;
  if (!inviteeEmail || !inviteeName || !role) {
    return res.status(400).json({ error: 'inviteeName, inviteeEmail, and role are required' });
  }
  if (!['Developer', 'Auditor', 'Admin'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }

  try {
    const { uid, email, displayName, idToken } = req;
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    // Write invite document
    await fsSet(`invites/${token}`, {
      token, ownerUid: uid, ownerEmail: email, ownerName: displayName,
      inviteeName, inviteeEmail, role,
      status: 'pending', createdAt: now, expiresAt,
    }, idToken);

    // Add pending member record
    await fsSet(`teams/${uid}/members/${token}`, {
      id: token, uid: '', name: inviteeName, email: inviteeEmail,
      role, status: 'Pending', inviteToken: token, invitedAt: now,
    }, idToken);

    const baseUrl = process.env.FRONTEND_URL || `http://localhost:${process.env.PORT || 3000}`;
    const acceptUrl = `${baseUrl}/app/invite/accept?token=${token}`;

    // Send email if SMTP configured
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        await getTransporter().sendMail({
          from: `"ServiceNow Instance Scan" <${process.env.SMTP_USER}>`,
          to: `"${inviteeName}" <${inviteeEmail}>`,
          subject: `${displayName} invited you to ServiceNow Instance Scan`,
          html: `
            <div style="font-family:-apple-system,sans-serif;max-width:520px;margin:0 auto;background:#0f0f13;color:#e2e8f0;border-radius:16px;overflow:hidden">
              <div style="background:linear-gradient(135deg,#6366f1,#8b5cf6);padding:40px 32px;text-align:center">
                <h1 style="margin:0;font-size:24px;font-weight:300;color:white">ServiceNow Instance Scan</h1>
                <p style="margin:8px 0 0;font-size:12px;color:rgba(255,255,255,.7);text-transform:uppercase;letter-spacing:.1em">Team Invitation</p>
              </div>
              <div style="padding:40px 32px">
                <p style="margin:0 0 16px;font-size:15px">Hi ${inviteeName},</p>
                <p style="margin:0 0 24px;font-size:14px;color:#94a3b8;line-height:1.6">
                  <strong style="color:#e2e8f0">${displayName}</strong> invited you as <strong style="color:#a78bfa">${role}</strong>.
                </p>
                <a href="${acceptUrl}" style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:white;text-decoration:none;padding:14px 32px;border-radius:12px;font-weight:600">Accept Invitation →</a>
                <p style="margin:24px 0 0;font-size:11px;color:#475569">Expires in 7 days.</p>
              </div>
            </div>`,
        });
        console.log(`[teams] Invite email sent to ${inviteeEmail}`);
      } catch (mailErr) {
        console.warn('[teams] Email send failed:', mailErr.message);
      }
    } else {
      console.warn('[teams] SMTP not configured — invite link only');
    }

    res.json({
      success: true,
      message: process.env.SMTP_USER
        ? `Invite sent to ${inviteeEmail}`
        : `Invite created — share the link below (email not configured)`,
      token,
      acceptUrl,
    });
  } catch (err) {
    console.error('[teams] /invite error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/teams/accept ────────────────────────────────────────────────────
router.post('/accept', requireAuth, async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'token is required' });

  try {
    if (!db) {
      return res.status(500).json({ 
        error: 'Backend is missing FIREBASE_SERVICE_ACCOUNT_JSON configuration. Cannot accept invite securely.' 
      });
    }

    const { uid, email, displayName, idToken } = req;

    const invite = await fsGet(`invites/${token}`, idToken);
    if (!invite) return res.status(404).json({ error: 'Invite not found or already used' });
    if (invite.status !== 'pending') return res.status(409).json({ error: `Invite already ${invite.status}` });
    if (new Date(invite.expiresAt) < new Date()) return res.status(410).json({ error: 'Invite has expired' });

    // Activate member
    await fsUpdate(`teams/${invite.ownerUid}/members/${token}`, {
      uid, status: 'Active', joinedAt: new Date().toISOString(), name: displayName, email,
    }, idToken);

    // Mark invite accepted
    await fsUpdate(`invites/${token}`, {
      status: 'accepted', acceptedAt: new Date().toISOString(), acceptedByUid: uid,
    }, idToken);

    res.json({ success: true, ownerUid: invite.ownerUid, role: invite.role });
  } catch (err) {
    console.error('[teams] /accept error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/teams/members/:memberId ───────────────────────────────────────
router.delete('/members/:memberId', requireAuth, async (req, res) => {
  try {
    const { uid, idToken } = req;
    const { memberId } = req.params;

    const member = await fsGet(`teams/${uid}/members/${memberId}`, idToken);
    if (!member) return res.status(404).json({ error: 'Member not found' });

    await fsDelete(`teams/${uid}/members/${memberId}`, idToken);

    // Revoke pending invite if exists
    try {
      const invite = await fsGet(`invites/${memberId}`, idToken);
      if (invite && invite.status === 'pending') {
        await fsUpdate(`invites/${memberId}`, { status: 'revoked' }, idToken);
      }
    } catch (_) { /* invite may not exist */ }

    res.json({ success: true });
  } catch (err) {
    console.error('[teams] DELETE /members error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── PATCH /api/teams/members/:memberId ───────────────────────────────────────
router.patch('/members/:memberId', requireAuth, async (req, res) => {
  const { role } = req.body;
  if (!['Developer', 'Auditor', 'Admin'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  try {
    const { uid, idToken } = req;
    const { memberId } = req.params;

    const member = await fsGet(`teams/${uid}/members/${memberId}`, idToken);
    if (!member) return res.status(404).json({ error: 'Member not found' });

    await fsUpdate(`teams/${uid}/members/${memberId}`, { role }, idToken);
    res.json({ success: true });
  } catch (err) {
    console.error('[teams] PATCH /members error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/teams/invite/info/:token — public info (no auth) ─────────────────
router.get('/invite/info/:token', async (req, res) => {
  try {
    let invite = null;
    if (db) {
      const snap = await db.doc(`invites/${req.params.token}`).get();
      if (snap.exists) invite = snap.data();
    } else {
      const r = await fetch(`${FS_BASE}/invites/${req.params.token}`);
      if (r.ok) invite = fromDoc(await r.json());
    }

    if (!invite) return res.status(404).json({ error: 'Invite not found' });

    res.json({
      ownerName: invite.ownerName,
      inviteeName: invite.inviteeName,
      inviteeEmail: invite.inviteeEmail,
      role: invite.role,
      status: invite.status,
      expiresAt: invite.expiresAt,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
