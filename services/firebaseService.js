const admin = require('firebase-admin');
require('dotenv').config();

let db = null;
let initialized = false;

try {
  let saStr = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!saStr && process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    saStr = Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8');
  }

  if (saStr && !saStr.includes('...') && saStr.trim() !== '') {
    const serviceAccount = JSON.parse(saStr);
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
    }
    db = admin.firestore();
    initialized = true;
    console.log('[Firebase] Admin SDK initialized successfully.');
  } else {
    console.warn('[Firebase] FIREBASE_SERVICE_ACCOUNT missing or placeholder. Admin SDK disabled.');
  }
} catch (e) {
  console.warn('[Firebase] Could not initialize Firebase Admin SDK:', e.message);
}

module.exports = {
  admin,
  db,
  initialized,
};
