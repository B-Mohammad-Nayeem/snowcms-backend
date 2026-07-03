const firebaseService = require('./firebaseService');
const ResolutionAgent = require('./resolutionAgent');
const os = require('os');

const db = firebaseService.db;
const workerId = `${os.hostname()}-${process.pid}`;

// In-memory queue state for local fallback
const jobsInMemory = new Map();
const jobListeners = new Map();

function notifyJobListeners(jobId) {
  const job = jobsInMemory.get(jobId);
  if (!job) return;
  const list = jobListeners.get(jobId) || [];
  list.forEach(cb => cb(job));
}

function subscribeToJobInMemory(jobId, callback) {
  if (!jobListeners.has(jobId)) {
    jobListeners.set(jobId, []);
  }
  jobListeners.get(jobId).push(callback);

  // Trigger callback immediately if job already has state
  const job = jobsInMemory.get(jobId);
  if (job) {
    callback(job);
  }

  return () => {
    const list = jobListeners.get(jobId) || [];
    const index = list.indexOf(callback);
    if (index > -1) {
      list.splice(index, 1);
    }
  };
}

/**
 * Enqueue a new resolution job in Firestore, falling back to in-memory in dev environments.
 */
async function enqueueJob(jobId, jobData) {
  if (!db) {
    const job = {
      jobId,
      table: jobData.table || '',
      status: 'queued',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payload: {
        table: jobData.table,
        conflictContext: jobData.conflictContext,
        businessRules: jobData.businessRules || [],
        scriptIncludes: jobData.scriptIncludes || [],
        uiPolicies: jobData.uiPolicies || [],
        clientScripts: jobData.clientScripts || [],
        provider: jobData.provider || 'gemini'
      },
      transcript: []
    };
    jobsInMemory.set(jobId, job);
    console.log(`[Queue] Enqueued job in-memory: ${jobId}`);

    // Asynchronously claim and process the in-memory job
    processInMemoryJob(jobId).catch(err => {
      console.error(`[Queue] Failed to execute in-memory job ${jobId}:`, err);
    });
    return;
  }

  await db.collection('remediations').doc(jobId).set({
    jobId,
    table: jobData.table || '',
    status: 'queued',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    payload: {
      table: jobData.table,
      conflictContext: jobData.conflictContext,
      businessRules: jobData.businessRules || [],
      scriptIncludes: jobData.scriptIncludes || [],
      uiPolicies: jobData.uiPolicies || [],
      clientScripts: jobData.clientScripts || [],
      provider: jobData.provider || 'gemini'
    },
    transcript: []
  });
}

/**
 * Process a job from the in-memory queue.
 */
async function processInMemoryJob(jobId) {
  const job = jobsInMemory.get(jobId);
  if (!job || job.status !== 'queued') return;

  job.status = 'running';
  job.updatedAt = new Date().toISOString();
  notifyJobListeners(jobId);

  const { table, conflictContext, businessRules, scriptIncludes, uiPolicies, clientScripts, provider } = job.payload || {};
  const context = { businessRules, scriptIncludes, uiPolicies, clientScripts };
  const agent = new ResolutionAgent(context, provider);

  try {
    const result = await agent.resolveConflict(conflictContext, async (event) => {
      job.transcript.push(event);
      job.updatedAt = new Date().toISOString();
      notifyJobListeners(jobId);
    });

    if (result.success) {
      if (!result.refactoredItems || result.refactoredItems.length === 0) {
        let items = [];
        if (conflictContext && typeof conflictContext === 'object' && conflictContext.involvedItems) {
          items = conflictContext.involvedItems.map(item => ({
            sys_id: item.sys_id,
            name: item.name,
            newScript: result.resolvedCode,
            table: item.table || 'sys_script'
          }));
        } else {
          const firstBR = businessRules && businessRules[0];
          const firstCS = clientScripts && clientScripts[0];
          const target = firstBR || firstCS;
          if (target) {
            items.push({
              sys_id: target.sys_id,
              name: target.name,
              newScript: result.resolvedCode,
              table: target.table || (firstBR ? 'sys_script' : 'sys_script_client')
            });
          }
        }
        result.refactoredItems = items;
      }

      job.status = 'completed';
      job.result = result;
      job.updatedAt = new Date().toISOString();
      notifyJobListeners(jobId);
      console.log(`[Queue] In-memory job ${jobId} completed successfully.`);
    } else {
      job.status = 'failed';
      job.error = result.error || 'Agent failed to resolve conflict.';
      job.updatedAt = new Date().toISOString();
      notifyJobListeners(jobId);
      console.log(`[Queue] In-memory job ${jobId} failed. Error: ${job.error}`);
    }
  } catch (err) {
    console.error(`[Queue] Exception in in-memory job ${jobId} run:`, err);
    job.status = 'failed';
    job.error = err.message;
    job.updatedAt = new Date().toISOString();
    notifyJobListeners(jobId);
  }
}

/**
 * Start the background queue listener that claims and processes queued jobs.
 */
function startQueueWorker() {
  if (!db) {
    console.warn('[Queue] Firestore DB is not initialized. Queue worker disabled (using local in-memory fallback).');
    return;
  }

  console.log(`[Queue] Firestore-backed worker [${workerId}] online and listening for queued jobs...`);

  db.collection('remediations')
    .where('status', '==', 'queued')
    .orderBy('createdAt', 'asc')
    .onSnapshot(async (snapshot) => {
      for (const change of snapshot.docChanges()) {
        if (change.type === 'added') {
          const doc = change.doc;
          const jobId = doc.id;
          await claimAndProcessJob(jobId);
        }
      }
    }, (err) => {
      console.error('[Queue] Firestore listener subscription error:', err.message);
    });
}

/**
 * Claim the job atomically using a transaction to prevent multiple instances from running it.
 */
async function claimAndProcessJob(jobId) {
  const docRef = db.collection('remediations').doc(jobId);

  try {
    const success = await db.runTransaction(async (transaction) => {
      const sfDoc = await transaction.get(docRef);
      if (!sfDoc.exists) return false;

      const data = sfDoc.data();
      if (data.status !== 'queued') {
        return false;
      }

      transaction.update(docRef, {
        status: 'running',
        claimedBy: workerId,
        updatedAt: new Date().toISOString()
      });
      return true;
    });

    if (success) {
      const doc = await docRef.get();
      const jobData = doc.data();
      processJob(jobId, jobData).catch(err => {
        console.error(`[Queue] Failed to execute job ${jobId}:`, err);
      });
    }
  } catch (err) {
    console.log(`[Queue] Failed to claim job ${jobId} (likely claimed by another container):`, err.message);
  }
}

/**
 * Run the actual conflict resolution agent loop for Firestore jobs.
 */
async function processJob(jobId, jobData) {
  console.log(`[Queue] Processing job: ${jobId} (Worker: ${workerId})`);
  
  const docRef = db.collection('remediations').doc(jobId);
  const { table, conflictContext, businessRules, scriptIncludes, uiPolicies, clientScripts, provider } = jobData.payload || {};

  const transcript = [];

  const updateJobStatus = async (status, fields = {}) => {
    try {
      await docRef.set({
        status,
        updatedAt: new Date().toISOString(),
        ...fields
      }, { merge: true });
    } catch (err) {
      console.error(`[Queue] Error writing progress for job ${jobId}:`, err.message);
    }
  };

  const context = { businessRules, scriptIncludes, uiPolicies, clientScripts };
  const agent = new ResolutionAgent(context, provider);

  try {
    const result = await agent.resolveConflict(conflictContext, async (event) => {
      transcript.push(event);
      await updateJobStatus('running', { transcript });
    });

    if (result.success) {
      if (!result.refactoredItems || result.refactoredItems.length === 0) {
        let items = [];
        if (conflictContext && typeof conflictContext === 'object' && conflictContext.involvedItems) {
          items = conflictContext.involvedItems.map(item => ({
            sys_id: item.sys_id,
            name: item.name,
            newScript: result.resolvedCode,
            table: item.table || 'sys_script'
          }));
        } else {
          const firstBR = businessRules && businessRules[0];
          const firstCS = clientScripts && clientScripts[0];
          const target = firstBR || firstCS;
          if (target) {
            items.push({
              sys_id: target.sys_id,
              name: target.name,
              newScript: result.resolvedCode,
              table: target.table || (firstBR ? 'sys_script' : 'sys_script_client')
            });
          }
        }
        result.refactoredItems = items;
      }

      await updateJobStatus('completed', { result, transcript });
      console.log(`[Queue] Job ${jobId} completed successfully.`);
    } else {
      await updateJobStatus('failed', { error: result.error || 'Agent failed to resolve conflict.', transcript });
      console.log(`[Queue] Job ${jobId} failed. Error: ${result.error || 'Agent failed to resolve conflict.'}`);
    }
  } catch (err) {
    console.error(`[Queue] Exception in job ${jobId} run:`, err);
    await updateJobStatus('failed', { error: err.message, transcript });
  }
}

module.exports = {
  enqueueJob,
  startQueueWorker,
  subscribeToJobInMemory,
};
