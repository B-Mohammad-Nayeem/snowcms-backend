'use strict';

const express = require('express');
const router = express.Router();

const sseClients = new Set();

// SSE Endpoint
router.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sseClients.add(res);

  req.on('close', () => {
    sseClients.delete(res);
  });
});

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
require('dotenv').config();
const AIService = require('../services/aiService');
const ResolutionAgent = require('../services/resolutionAgent');
const crypto = require('crypto');
const queueService = require('../services/queueService');
const firebaseService = require('../services/firebaseService');
const db = firebaseService.db;

function extractJSCode(text) {
  if (!text) return '';
  
  // Try to find markdown code block
  const blockRegex = /```(?:javascript|js)?\s*([\s\S]*?)\s*```/i;
  const match = text.match(blockRegex);
  let code = text.trim();
  if (match && match[1]) {
    code = match[1].trim();
  } else {
    // Fallback: if there are no backticks, but the text contains a self-invoking function block
    // e.g. (function executeRule(...) { ... })(...)
    const wrapperRegex = /(\(function\b[\s\S]*?\)\s*\([\s\S]*?\);?)/;
    const wrapperMatch = text.match(wrapperRegex);
    if (wrapperMatch && wrapperMatch[1]) {
      code = wrapperMatch[1].trim();
    }
  }

  // Unescape literal \n, \t, \', \" if they are present in the code layout
  // (e.g. if the model escaped the script as a single-line string)
  if (code.includes('\\n') && !code.includes('\n')) {
    code = code.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\'/g, "'").replace(/\\"/g, '"');
  }

  return code;
}

const CACHE_FILE = path.join(__dirname, '../.cache.json');

/* ─────────────────────────────────────────────────────────────
   UTILITY HELPERS
───────────────────────────────────────────────────────────── */

/** Strip JS line and block comments to avoid regex false positives. */
const stripComments = (str) => {
  if (!str) return '';
  return str
    .replace(/\/\*[\s\S]*?\*\//g, ' ')   // block comments
    .replace(/\/\/.*/g, ' ');             // line comments
};

const decodeHtmlEntities = (str) => {
  if (!str) return '';
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
};

/** Parse XML CDATA or standard tags, reassembling split CDATA sections. */
const extractXmlTag = (xml, tag) => {
  if (!xml) return '';
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
  if (!match) return '';
  let raw = match[1];
  const cdataMatch = raw.match(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/);
  if (cdataMatch) raw = cdataMatch[1];
  raw = raw.replace(/\]\]\]\]><\!\[CDATA\[>/g, ']]>');
  return decodeHtmlEntities(raw.trim());
};

/** Safe JSON parse — strips Markdown fences Gemini sometimes emits. */
const safeJsonParse = (raw) => {
  const cleaned = raw
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned);
};

/** Unescape basic XML/HTML entity references. */
const unescapeHtml = (str) => {
  if (!str) return '';
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
};

/* ─────────────────────────────────────────────────────────────
   VARIABLE-AWARE SCRIPT ANALYSIS HELPERS
───────────────────────────────────────────────────────────── */

/** Helper to safely parse AST */
const getAST = (script) => {
  try {
    return acorn.parse(script, { ecmaVersion: 2020 });
  } catch (e) {
    return null;
  }
};

/**
 * Extract all GlideRecord variable names declared in a script.
 * e.g.  var gr = new GlideRecord('incident')  →  ['gr']
 */
const extractGlideRecordVars = (script) => {
  const ast = getAST(script);
  if (!ast) return [];
  const vars = [];
  walk.simple(ast, {
    VariableDeclarator(node) {
      if (node.id.type === 'Identifier' && node.init && node.init.type === 'NewExpression' && node.init.callee.name === 'GlideRecord') {
        vars.push(node.id.name);
      }
    },
    AssignmentExpression(node) {
      if (node.left.type === 'Identifier' && node.right && node.right.type === 'NewExpression' && node.right.callee.name === 'GlideRecord') {
        vars.push(node.left.name);
      }
    }
  });
  return vars;
};

/**
 * For each GlideRecord variable, check whether its .query() call is synchronous.
 */
const findSyncQueryVars = (script, vars) => {
  const ast = getAST(script);
  if (!ast) return [];
  const syncVars = new Set();
  walk.simple(ast, {
    CallExpression(node) {
      if (node.callee.type === 'MemberExpression' &&
        node.callee.property.name === 'query' &&
        node.callee.object.type === 'Identifier' &&
        vars.includes(node.callee.object.name)) {
        if (node.arguments.length === 0) {
          syncVars.add(node.callee.object.name);
        }
      }
    }
  });
  return Array.from(syncVars);
};

/**
 * Detect N+1: GlideRecord instantiation inside a loop, OR inside a function called from a loop.
 */
const hasN1Pattern = (script) => {
  const ast = getAST(script);
  if (!ast) return false;

  const functionsWithGR = new Set();

  walk.ancestor(ast, {
    NewExpression(node, ancestors) {
      if (node.callee.name === 'GlideRecord') {
        for (let i = ancestors.length - 1; i >= 0; i--) {
          const anc = ancestors[i];
          if (anc.type === 'FunctionDeclaration' && anc.id) {
            functionsWithGR.add(anc.id.name);
            break;
          } else if (anc.type === 'VariableDeclarator' && anc.id && (anc.init.type === 'FunctionExpression' || anc.init.type === 'ArrowFunctionExpression')) {
            functionsWithGR.add(anc.id.name);
            break;
          }
        }
      }
    }
  });

  let hasN1 = false;
  const loopTypes = ['ForStatement', 'WhileStatement', 'DoWhileStatement', 'ForInStatement', 'ForOfStatement'];

  walk.ancestor(ast, {
    NewExpression(node, ancestors) {
      if (node.callee.name === 'GlideRecord') {
        if (ancestors.some(anc => loopTypes.includes(anc.type))) hasN1 = true;
      }
    },
    CallExpression(node, ancestors) {
      if (node.callee.type === 'Identifier' && functionsWithGR.has(node.callee.name)) {
        if (ancestors.some(anc => loopTypes.includes(anc.type))) hasN1 = true;
      }
    }
  });
  return hasN1;
};

/**
 * Extract the set of field names a script writes via current.<field> = ...
 * or current.setValue('<field>', ...)
 */
const extractWrittenFields = (script) => {
  const ast = getAST(script);
  if (!ast) return new Set();
  const fields = new Set();
  const ignored = ['update', 'setAbortAction', 'setWorkflow', 'autoSysFields'];

  walk.simple(ast, {
    AssignmentExpression(node) {
      if (node.left.type === 'MemberExpression' && node.left.object.type === 'Identifier' && node.left.object.name === 'current' && node.left.property.type === 'Identifier') {
        if (!ignored.includes(node.left.property.name)) {
          fields.add(node.left.property.name);
        }
      }
    },
    CallExpression(node) {
      if (node.callee.type === 'MemberExpression' && node.callee.object.type === 'Identifier' && node.callee.object.name === 'current' && node.callee.property.name === 'setValue') {
        if (node.arguments.length > 0 && node.arguments[0].type === 'Literal') {
          fields.add(node.arguments[0].value);
        }
      }
    }
  });
  return fields;
};

/**
 * Detect synchronous g_form.getReference() — one argument only.
 */
const hasSyncGetReference = (script) => {
  const ast = getAST(script);
  if (!ast) return false;
  let hasSync = false;
  walk.simple(ast, {
    CallExpression(node) {
      if (node.callee.type === 'MemberExpression' && node.callee.object.type === 'Identifier' && node.callee.object.name === 'g_form' && node.callee.property.name === 'getReference') {
        if (node.arguments.length === 1) {
          hasSync = true;
        }
      }
    }
  });
  return hasSync;
};

/**
 * Detect DOM access — excludes $scope / $http / $rootScope / $q etc.
 */
const hasDomAccess = (script) => {
  const ast = getAST(script);
  if (!ast) return false;
  let hasDom = false;
  walk.simple(ast, {
    MemberExpression(node) {
      if (node.object.type === 'Identifier' && node.object.name === 'document' && node.property.type === 'Identifier') {
        if (['getElementById', 'querySelector', 'querySelectorAll', 'body', 'write', 'createElement'].includes(node.property.name)) {
          hasDom = true;
        }
      }
    },
    CallExpression(node) {
      if (node.callee.type === 'Identifier' && (node.callee.name === 'jQuery' || node.callee.name === '$')) {
        hasDom = true;
      }
    }
  });
  return hasDom;
};

/**
 * Detect hardcoded 32-char hex sys_ids in string literals.
 */
const findHardcodedSysIds = (script) => {
  const ast = getAST(script);
  if (!ast) return [];
  const matches = [];
  const re = /^[0-9a-fA-F]{32}$/;
  walk.simple(ast, {
    Literal(node) {
      if (typeof node.value === 'string' && re.test(node.value)) {
        matches.push(node.value);
      }
    }
  });
  return matches;
};

/**
 * Detect hardcoded ServiceNow instance URLs.
 */
const hasHardcodedUrl = (script) => {
  return /https?:\/\/[\w-]+\.service-now\.com/.test(script);
};

/**
 * Detect missing .isValidRecord() guard after .get() calls.
 */
const hasMissingIsValidRecord = (script) => {
  const ast = getAST(script);
  if (!ast) return false;
  let hasGet = false;
  let hasIsValid = false;
  walk.simple(ast, {
    CallExpression(node) {
      if (node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier') {
        if (node.callee.property.name === 'get') hasGet = true;
        if (node.callee.property.name === 'isValidRecord') hasIsValid = true;
      }
    }
  });
  return hasGet && !hasIsValid;
};

/**
 * Detect possible GlideRecord injection: user-controlled input passed directly
 * into addQuery / addEncodedQuery without encoding.
 * Heuristic: look for g_form.getValue / request.getParameter feeding directly into addQuery.
 */
const hasGlideInjectionRisk = (script) => {
  const ast = getAST(script);
  if (!ast) return false;
  let risk = false;
  walk.simple(ast, {
    CallExpression(node) {
      if (node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier') {
        if (node.callee.property.name === 'addQuery' || node.callee.property.name === 'addEncodedQuery') {
          node.arguments.forEach(arg => {
            walk.simple(arg, {
              CallExpression(innerNode) {
                if (innerNode.callee.type === 'MemberExpression' && innerNode.callee.property.type === 'Identifier') {
                  if (innerNode.callee.property.name === 'getValue' || innerNode.callee.property.name === 'getParameter') {
                    risk = true;
                  }
                }
              }
            });
          });
        }
      }
    }
  });
  return risk;
};

/**
 * Check if two Business Rule trigger sets (actions + when) overlap.
 * Returns true if they can fire in the same transaction.
 */
const triggersOverlap = (brA, brB) => {
  if (brA.when !== brB.when) return false;
  const ops = ['action_insert', 'action_update', 'action_delete'];
  return ops.some(op => brA[op] && brB[op]);
};

/**
 * Rough condition-overlap check.
 * Returns true when we cannot rule out that both conditions can be true simultaneously.
 * We flag as Suspected when either condition is empty (fires unconditionally),
 * or when conditions are non-empty but we can't parse them.
 */
const conditionsCanOverlap = (condA, condB) => {
  if (!condA || !condB) return true;
  if (condA === condB) return true;

  const parseCond = (cond) => {
    const parts = cond.split('^').filter(p => !p.includes('NQ'));
    const map = {};
    parts.forEach(p => {
      const match = p.match(/^([a-zA-Z0-9_]+)(=|!=|<|>|<=|>=)(.*)$/);
      if (match) map[match[1]] = { op: match[2], val: match[3] };
    });
    return map;
  };

  const mapA = parseCond(condA);
  const mapB = parseCond(condB);

  for (const field in mapA) {
    if (mapB[field]) {
      const a = mapA[field];
      const b = mapB[field];
      if (a.op === '=' && b.op === '=' && a.val !== b.val) return false;
      if (a.op === '=' && b.op === '!=' && a.val === b.val) return false;
      if (a.op === '!=' && b.op === '=' && a.val === b.val) return false;
    }
  }

  return true;
};

/* ─────────────────────────────────────────────────────────────
   CORE ANALYSIS ENGINE
───────────────────────────────────────────────────────────── */

/**
 * analyzeComponents
 *
 * Runs a multi-layer static analysis across all four component types.
 * Returns a structured conflicts array plus the grouping maps for the AI layer.
 */
const analyzeComponents = (businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions = [], prefs = {}) => {
  const conflicts = [];
  let conflictSeq = 0;

  const mkId = (prefix) => `${prefix}-${String(++conflictSeq).padStart(2, '0')}`;

  const addConflict = (obj) => conflicts.push(obj);

  /* ── GROUP BY TABLE ─────────────────────────────────────── */
  const groupBy = (items, key) =>
    items.reduce((acc, item) => {
      const k = item[key] || 'global';
      (acc[k] = acc[k] || []).push(item);
      return acc;
    }, {});

  const brByTable = groupBy(businessRules, 'collection');
  const upByTable = groupBy(uiPolicies, 'table');
  const csByTable = groupBy(clientScripts, 'table');
  const upaByPolicy = groupBy(uiPolicyActions, 'ui_policy');

  // For conflict analysis, only examine custom (non-OOB) records.
  // brByTable/csByTable/upByTable intentionally include ALL records for the Impact Radius dropdown.
  const customBR = businessRules.filter(r => !r.isOob);
  const customCS = clientScripts.filter(r => !r.isOob);
  const customUP = uiPolicies.filter(r => !r.isOob);
  const customSI = scriptIncludes.filter(r => !r.isOob);

  /* ══════════════════════════════════════════════════════════
     PASS 0 — GLOBAL DUPLICATION CHECK
  ══════════════════════════════════════════════════════════ */
  const logicHashes = {};

  const checkDuplication = (items, typeName, tableCol, hashBuilder) => {
    items.forEach(item => {
      if (!item.active && item.active !== undefined) return;
      const hashData = hashBuilder(item);
      if (!hashData || hashData.length < 15) return; // ignore empty scripts

      const hash = require('crypto').createHash('md5').update(hashData).digest('hex');
      if (logicHashes[hash]) {
        const existing = logicHashes[hash];
        if (existing.sys_id !== item.sys_id) {
          addConflict({
            id: mkId(`dup-${item.sys_id}`),
            type: 'Duplicate Logic / Overlapping Component',
            severity: 'High',
            severityScore: 10,
            confidence: 'Confirmed',
            category: 'Architecture',
            table: item[tableCol] || 'global',
            description: {
              dev: `Duplicate logic detected. The ${typeName} "${item.name}" has the exact same conditions and logic footprint as "${existing.name}".`,
              plain: `The system found two identical rules ("${item.name}" and "${existing.name}") doing the exact same thing on this table. One of them should be removed.`
            },
            remediation: `Review both components and delete or disable the redundant one. If they have slightly different use cases, consolidate them into a single script.`,
            impactUnresolved: 'Redundant execution causes performance drops and makes the system harder to maintain.',
            impactResolved: 'Clean architecture with single-source-of-truth logic.',
            affectedTransactions: `Any transaction on ${item[tableCol] || 'global'}`,
            items: [
              { sys_id: existing.sys_id, name: existing.name, table: existing._tableType, type: existing._componentType, isActive: true },
              { sys_id: item.sys_id, name: item.name, table: item._tableType, type: typeName, isActive: true }
            ]
          });
        }
      } else {
        logicHashes[hash] = {
          sys_id: item.sys_id,
          name: item.name,
          _tableType: item._tableType,
          _componentType: typeName
        };
      }
    });
  };

  customBR.forEach(i => { i._tableType = 'sys_script'; });
  customCS.forEach(i => { i._tableType = 'sys_script_client'; });
  customUP.forEach(i => { i._tableType = 'sys_ui_policy'; });

  checkDuplication(customBR, 'Business Rule', 'collection', item => `${item.collection}|${item.when}|${item.action_insert}|${item.action_update}|${item.action_delete}|${item.script?.trim()}`);
  checkDuplication(customCS, 'Client Script', 'table', item => `${item.table}|${item.type}|${item.script?.trim()}`);
  checkDuplication(customUP, 'UI Policy', 'table', item => `${item.table}|${item.conditions?.trim()}`);

  /* ══════════════════════════════════════════════════════════
     PASS 1 — BUSINESS RULE CHECKS
  ══════════════════════════════════════════════════════════ */

  // 1a. Per-rule static checks (custom records only — OOB are excluded from conflict analysis)
  customBR.forEach(rule => {
    if (!rule.active && rule.active !== undefined) return; // skip inactive
    const raw = rule.script || '';
    const script = stripComments(raw);

    try {
      if (raw) acorn.parse(raw, { ecmaVersion: 2020 });
    } catch (syntaxErr) {
      addConflict({
        id: mkId('br-syntax-error'),
        type: 'Syntax Error',
        severity: 'High',
        severityScore: 12,
        confidence: 'Confirmed',
        category: 'Syntax Error',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" contains a JavaScript syntax error: ${syntaxErr.message}. The script will fail to compile and throw an error on every transaction that triggers it.`,
          plain: `Rule "${rule.name}" has broken code that will crash every time it runs. Users will see errors or the action will silently fail.`
        },
        remediation: `Fix the syntax error: ${syntaxErr.message}. Use the ServiceNow script editor's syntax checker or a local JS linter before saving.`,
        impactUnresolved: 'Every transaction triggering this rule will throw a script error, potentially blocking record saves or causing partial data updates.',
        impactResolved: 'The script compiles and executes its intended logic.',
        affectedTransactions: `Every ${[rule.action_insert && 'insert', rule.action_update && 'update', rule.action_delete && 'delete'].filter(Boolean).join('/')} on ${rule.collection}`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
      return; // Skip further static checks for this broken script
    }

    // Recursive current.update() in before / display / query rules
    if (prefs.flagUpdateInBeforeBR !== false && ['before', 'display', 'query'].includes(rule.when) &&
      /\bcurrent\s*\.\s*update\s*\(\s*\)/.test(script)) {
      addConflict({
        id: mkId('br-recursive-update'),
        type: 'Infinite Loop Risk',
        severity: 'High',
        severityScore: 11,
        confidence: 'Confirmed',
        category: 'Recursive Loop',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" calls current.update() inside a "${rule.when}" context. This re-triggers the same BR recursively with no natural exit, causing a stack overflow or runaway transaction on the "${rule.collection}" table.`,
          plain: `Rule "${rule.name}" tries to save a record while it is already mid-save. The system gets trapped in an endless loop and may crash.`
        },
        remediation: 'Remove current.update() from before/display/query Business Rules entirely — the platform commits the record automatically after "before" rules complete. If you need a secondary update, use an "after" Business Rule with current.setWorkflow(false) to suppress re-triggering, or use a Script Action.',
        impactUnresolved: 'Recursive loops under high transaction load cause instance thread exhaustion, making the platform unresponsive for all users.',
        impactResolved: 'Removing the redundant update halves transaction time and eliminates the runaway risk.',
        affectedTransactions: `Every ${[rule.action_insert && 'insert', rule.action_update && 'update', rule.action_delete && 'delete'].filter(Boolean).join('/')} on ${rule.collection}`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }



    // N+1 GlideRecord inside a loop
    if (prefs.flagN1Queries !== false && hasN1Pattern(script)) {
      addConflict({
        id: mkId('br-n1-query'),
        type: 'N+1 Query Anti-pattern',
        severity: 'High',
        severityScore: 10,
        confidence: 'Confirmed',
        category: 'Performance',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" instantiates a new GlideRecord inside a loop body. Each iteration issues a separate SQL query, multiplying DB roundtrips by the loop count (N+1 pattern).`,
          plain: `Rule "${rule.name}" asks the database for records one-by-one inside a repeating block. If the loop runs 200 times, the database is hit 200 times instead of once.`
        },
        remediation: 'Collect all required keys before the loop, then issue a single GlideRecord query using addQuery("sys_id", "IN", keys.join(",")) outside the loop. Iterate the results into a lookup map and reference the map inside the original loop.',
        impactUnresolved: 'Bulk operations (e.g. import sets, scheduled jobs) time out under moderate data volumes.',
        impactResolved: 'A single batched query reduces DB roundtrips from N to 1, cutting execution time by orders of magnitude.',
        affectedTransactions: `${rule.when} ${rule.collection} on any batch operation`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }

    // Hardcoded sys_ids
    if (prefs.flagHardcodedSysIds !== false) {
      const ids = findHardcodedSysIds(script);
      if (ids.length) {
        addConflict({
          id: mkId('br-hardcoded-sysid'),
          type: 'Hardcoded sys_id',
          severity: 'Medium',
          severityScore: 7,
          confidence: 'Confirmed',
          category: 'Hardcoded Value',
          table: rule.collection || 'global',
          description: {
            dev: `Business Rule "${rule.name}" contains ${ids.length} hardcoded sys_id(s): ${ids.map(i => `"${i}"`).join(', ')}. These IDs are environment-specific and will silently point to wrong or non-existent records after a clone.`,
            plain: `Rule "${rule.name}" has database IDs baked directly into the code. After copying to a different environment they will point to the wrong records or break entirely.`
          },
          remediation: 'Replace hardcoded sys_ids with gs.getProperty() lookups referencing System Properties, or use GlideRecord queries by name/number instead of by sys_id.',
          impactUnresolved: 'Clones to sub-production fail silently; defects surface late in UAT or production.',
          impactResolved: 'Dynamic lookups keep the code portable across all environments.',
          affectedTransactions: `All transactions on ${rule.collection}`,
          items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
        });
      }
    }

    // Hardcoded instance URL
    if (hasHardcodedUrl(script)) {
      addConflict({
        id: mkId('br-hardcoded-url'),
        type: 'Hardcoded Instance URL',
        severity: 'Low',
        severityScore: 5,
        confidence: 'Confirmed',
        category: 'Hardcoded Value',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" contains a hardcoded service-now.com URL. This will point to the wrong instance after a clone or in sub-production environments.`,
          plain: `The rule has a hard-coded web address that points to a specific instance. After a clone this will still point to the original environment.`
        },
        remediation: 'Use gs.getProperty("glide.servlet.uri") or gs.getProperty("css.base.color") to derive the current instance URL dynamically.',
        impactUnresolved: 'Emails, links, and redirects will target the wrong instance after cloning.',
        impactResolved: 'Dynamic URL resolution keeps behaviour consistent across all environments.',
        affectedTransactions: `Any transaction on ${rule.collection} that triggers this rule`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }

    // Stray Debug Logs
    if (prefs.flagDebugLogs !== false && /\b(gs\.(log|info|print)|console\.log)\s*\(/.test(script)) {
      addConflict({
        id: mkId('br-debug-logs'),
        type: 'Stray Debug Logging',
        severity: 'Low',
        severityScore: 3,
        confidence: 'Confirmed',
        category: 'Code Quality',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" contains stray debug logging (gs.log, gs.info, gs.print, or console.log).`,
          plain: `Rule "${rule.name}" has development debug messages left in the code. These should be removed before deploying to production.`
        },
        remediation: 'Remove or comment out debug logs, or wrap them in a check against a system property (e.g. glide.debug).',
        impactUnresolved: 'Clutters the system log and can slightly degrade performance under high volume.',
        impactResolved: 'Clean logs and optimized execution.',
        affectedTransactions: `Any transaction on ${rule.collection} that triggers this rule`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }

    // Eval Usage
    if (prefs.flagEvalUsage !== false && /\beval\s*\(/.test(script)) {
      addConflict({
        id: mkId('br-eval-usage'),
        type: 'Eval Statement Usage',
        severity: 'High',
        severityScore: 12,
        confidence: 'Confirmed',
        category: 'Security',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" contains a call to eval(), which dynamically executes strings as code and introduces severe code injection risks.`,
          plain: `Rule "${rule.name}" uses dangerous dynamic code execution which can allow hackers to run malicious logic.`
        },
        remediation: 'Remove eval() completely. Refactor logic to use native JavaScript object properties, JSON.parse, or GlideEvaluator if strictly necessary.',
        impactUnresolved: 'Very high security risk for remote code execution if the string payload can be manipulated by users.',
        impactResolved: 'Secure and predictable code execution.',
        affectedTransactions: `Any transaction on ${rule.collection} that triggers this rule`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }

    // Missing setLimit(1) on a single query
    if (prefs.flagMissingSetLimit !== false && /\.query\s*\(\s*\)/.test(script) && /if\s*\(\s*[a-zA-Z0-9_]+\s*\.\s*next\s*\(\s*\)\s*\)/.test(script) && !/\.setLimit\s*\(\s*1\s*\)/.test(script)) {
      addConflict({
        id: mkId('br-missing-setlimit'),
        type: 'Missing setLimit(1)',
        severity: 'Low',
        severityScore: 4,
        confidence: 'Likely',
        category: 'Performance',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" appears to query for a single record using "if (gr.next())", but does not call ".setLimit(1)" before ".query()".`,
          plain: `Rule "${rule.name}" searches for a single record but forgets to tell the database to stop searching after finding the first one.`
        },
        remediation: 'Always add .setLimit(1) before calling .query() when you only intend to process the first returned record.',
        impactUnresolved: 'The database engine may fetch and allocate memory for thousands of records unnecessarily before the code only reads the first one.',
        impactResolved: 'Reduced database load and faster query execution time.',
        affectedTransactions: `Any transaction on ${rule.collection} that triggers this rule`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }

    // GlideRecord injection risk
    if (hasGlideInjectionRisk(script)) {
      addConflict({
        id: mkId('br-glide-injection'),
        type: 'GlideRecord Injection Risk',
        severity: 'High',
        severityScore: 12,
        confidence: 'Likely',
        category: 'Security',
        table: rule.collection || 'global',
        description: {
          dev: `Business Rule "${rule.name}" passes a user-controlled value (g_form.getValue / getParameter) directly into addQuery() or addEncodedQuery() without encoding. This is analogous to SQL injection in GlideRecord context.`,
          plain: `Rule "${rule.name}" uses data entered by a user directly in a database query without sanitising it. A malicious user could manipulate the query to expose data they should not see.`
        },
        remediation: 'Sanitise all user-supplied input with GlideStringUtil.escapeQueryTermChars() before passing to addQuery(). Prefer addQuery(field, value) with separate arguments over string concatenation in addEncodedQuery().',
        impactUnresolved: 'Data exfiltration or unauthorised record access possible from the portal layer.',
        impactResolved: 'Encoding user input closes the injection surface completely.',
        affectedTransactions: `Any portal or API request that triggers ${rule.name}`,
        items: [{ sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }]
      });
    }
  });

  // 1b. Cross-rule field write conflict detection (pairwise, per table)
  Object.keys(brByTable).forEach(table => {
    const rules = brByTable[table].filter(r => r.active !== false && !r.isOob);
    for (let i = 0; i < rules.length; i++) {
      for (let j = i + 1; j < rules.length; j++) {
        const a = rules[i];
        const b = rules[j];

        if (!triggersOverlap(a, b)) continue;
        if (!conditionsCanOverlap(a.condition, b.condition)) continue;

        const scriptA = stripComments(a.script || '');
        const scriptB = stripComments(b.script || '');
        const writesA = extractWrittenFields(scriptA);
        const writesB = extractWrittenFields(scriptB);

        const contested = [...writesA].filter(f => writesB.has(f));
        if (!contested.length) continue;

        // Determine execution order relationship
        const orderA = a.order || 100;
        const orderB = b.order || 100;
        const orderNote = orderA === orderB
          ? `Both share order=${orderA} — execution sequence is non-deterministic.`
          : `"${a.name}" (order ${orderA}) runs before "${b.name}" (order ${orderB}) — "${b.name}" will overwrite.`;

        addConflict({
          id: mkId('br-field-write-conflict'),
          type: 'Field Write Conflict',
          severity: 'High',
          severityScore: 10,
          confidence: orderA === orderB ? 'Confirmed' : 'Likely',
          category: 'Field Write Conflict',
          table,
          description: {
            dev: `Business Rules "${a.name}" and "${b.name}" both write to field(s) [${contested.join(', ')}] on ${table} under overlapping trigger conditions (${a.when}, same operations). ${orderNote}`,
            plain: `Two rules both try to set the same field(s) [${contested.join(', ')}] at the same time. One will silently overwrite the other, making the final value unpredictable.`
          },
          remediation: `Consolidate the conflicting field assignments into a single Business Rule with conditional logic (if/else), or clearly separate their trigger conditions so they are mutually exclusive. If both must coexist, ensure the lower-order rule (${a.name} at ${orderA}) intentionally sets the value first and the higher-order rule (${b.name} at ${orderB}) only adjusts it when needed.`,
          impactUnresolved: `Field(s) [${contested.join(', ')}] will have an unpredictable value after save, causing downstream automation and reporting to read incorrect data.`,
          impactResolved: 'A single authoritative write per field per transaction guarantees data consistency.',
          affectedTransactions: `Every ${a.when} ${[a.action_insert && 'insert', a.action_update && 'update', a.action_delete && 'delete'].filter(Boolean).join('/')} on ${table}`,
          items: [
            { sys_id: a.sys_id, name: a.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${a.when} ${table} order=${orderA}`, isActive: true },
            { sys_id: b.sys_id, name: b.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${b.when} ${table} order=${orderB}`, isActive: true }
          ]
        });
      }
    }
  });

  /* ══════════════════════════════════════════════════════════
     PASS 2 — CLIENT SCRIPT CHECKS
  ══════════════════════════════════════════════════════════ */

  Object.keys(csByTable).forEach(table => {
    const scripts = csByTable[table];

    // 2a. onChange collision — keyed by field + view to avoid false positives
    const fieldViewMap = {};
    scripts.filter(s => s.type === 'onChange').forEach(s => {
      if (!s.fieldname || s.fieldname === 'unknown') return;
      const key = `${s.fieldname}::${s.view || 'default'}`;
      (fieldViewMap[key] = fieldViewMap[key] || []).push(s);
    });

    Object.keys(fieldViewMap).forEach(key => {
      const group = fieldViewMap[key];
      if (group.length < 2) return;
      if (group.every(s => s.isOob)) return; // skip if all scripts in collision group are OOB
      const [field, view] = key.split('::');
      addConflict({
        id: mkId('cs-onchange-collision'),
        type: 'onChange Event Collision',
        severity: 'High',
        severityScore: 9,
        confidence: 'Confirmed',
        category: 'Field Write Conflict',
        table,
        description: {
          dev: `${group.length} onChange Client Scripts on ${table} all listen to field "${field}" in view "${view}". Execution order among sibling Client Scripts is not guaranteed by the platform, creating a race condition.`,
          plain: `${group.length} scripts all react when the "${field}" field changes on the same form view. Because they don't take turns, one may erase what another just wrote.`
        },
        remediation: 'Merge all onChange handlers for the same field/view into a single Client Script with explicit sequential logic. If separation is needed for maintainability, use a shared Script Include called from one master onChange handler.',
        impactUnresolved: 'Field changes produce inconsistent results — forms may display stale data or trigger validation errors based on which script "won" the race.',
        impactResolved: 'A single handler with ordered logic produces deterministic results every time.',
        affectedTransactions: `Form onChange event on field "${field}" (view: ${view}) on ${table}`,
        items: group.map(s => ({ sys_id: s.sys_id, name: s.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: `onChange ${field}`, isActive: true }))
      });
    });
  });

  // 2b. Per-script checks (custom records only)
  customCS.forEach(scriptObj => {
    const raw = scriptObj.script || '';
    const code = stripComments(raw);

    try {
      if (raw) acorn.parse(raw, { ecmaVersion: 2020 });
    } catch (syntaxErr) {
      addConflict({
        id: mkId('cs-syntax-error'),
        type: 'Syntax Error',
        severity: 'High',
        severityScore: 12,
        confidence: 'Confirmed',
        category: 'Syntax Error',
        table: scriptObj.table || 'global',
        description: {
          dev: `Client Script "${scriptObj.name}" contains a JavaScript syntax error: ${syntaxErr.message}.`,
          plain: `Script "${scriptObj.name}" has broken code and will cause browser errors.`
        },
        remediation: `Fix the syntax error: ${syntaxErr.message}.`,
        impactUnresolved: 'The form will throw JavaScript errors, potentially breaking all other client scripts on the page.',
        impactResolved: 'The script compiles and executes its intended logic.',
        affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
        items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
      });
      return;
    }

    // Synchronous GlideRecord — variable-correlated
    if (prefs.flagSyncCalls !== false) {
      const grVars = extractGlideRecordVars(code);
      const syncVars = findSyncQueryVars(code, grVars);
      if (syncVars.length) {
        addConflict({
          id: mkId('cs-sync-gliderecord'),
          type: 'Synchronous GlideRecord Query',
          severity: 'High',
          severityScore: 11,
          confidence: 'Confirmed',
          category: 'Performance',
          table: scriptObj.table || 'global',
          description: {
            dev: `Client Script "${scriptObj.name}" calls .query() with no callback on variable(s) [${syncVars.join(', ')}]. Synchronous GlideRecord queries on the client side block the browser's main thread until the server responds.`,
            plain: `Script "${scriptObj.name}" freezes the user's browser while it waits for a database answer. The form becomes completely unresponsive during this time.`
          },
          remediation: 'Convert to an asynchronous query: gr.query(function(grResult) { /* handle results here */ }); or use GlideAjax with a Script Include to keep all database logic server-side.',
          impactUnresolved: 'Every user who loads or interacts with this form experiences a noticeable freeze, especially on slow networks.',
          impactResolved: 'Async queries let the form remain interactive while data loads in the background.',
          affectedTransactions: `Form load/interaction on ${scriptObj.table} — ${scriptObj.type} "${scriptObj.name}"`,
          items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
        });
      }
    }

    // Synchronous getReference
    if (prefs.flagSyncCalls !== false && hasSyncGetReference(code)) {
      addConflict({
        id: mkId('cs-sync-getreference'),
        type: 'Synchronous getReference Call',
        severity: 'Medium',
        severityScore: 8,
        confidence: 'Confirmed',
        category: 'API Misuse',
        table: scriptObj.table || 'global',
        description: {
          dev: `Client Script "${scriptObj.name}" calls g_form.getReference() with a single argument (no callback). This issues a blocking AJAX request that halts all JavaScript execution until the response arrives.`,
          plain: `Script "${scriptObj.name}" pauses the entire form while it fetches a linked record from the server. Users see the form lock up momentarily.`
        },
        remediation: 'Add a callback as the second argument: g_form.getReference("field_name", function(ref) { /* use ref here */ }); All logic that depends on the reference must move inside the callback.',
        impactUnresolved: 'UI freezes on every form load or field change that triggers this script.',
        impactResolved: 'The callback pattern keeps the UI fully responsive while the reference loads.',
        affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
        items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
      });
    }

    // Direct DOM access
    if (prefs.flagDomAccess !== false && hasDomAccess(code)) {
      addConflict({
        id: mkId('cs-dom-access'),
        type: 'Direct DOM Manipulation',
        severity: 'Medium',
        severityScore: 7,
        confidence: 'Confirmed',
        category: 'DOM Access',
        table: scriptObj.table || 'global',
        description: {
          dev: `Client Script "${scriptObj.name}" directly accesses or manipulates the DOM via document.*, jQuery(), or $() selectors. The DOM structure differs significantly between Classic UI, Service Portal, and Next Experience Workspace — direct manipulation breaks across interfaces.`,
          plain: `Script "${scriptObj.name}" edits the page's raw HTML structure instead of using ServiceNow's official controls. This causes the form to break in the mobile app and the modern workspace view.`
        },
        remediation: 'Replace all DOM operations with equivalent g_form API calls: g_form.setVisible(), g_form.setMandatory(), g_form.setValue(), g_form.addInfoMessage(). For visual effects not supported by g_form, raise a platform enhancement request rather than DOM-hacking.',
        impactUnresolved: 'The form may render incorrectly or throw JavaScript errors in Service Portal, mobile, and Next Experience views.',
        impactResolved: 'g_form APIs are interface-agnostic and will work consistently across all ServiceNow surfaces.',
        affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
        items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
      });
    }

    // Hardcoded sys_ids in client scripts
    if (prefs.flagHardcodedSysIds !== false) {
      const ids = findHardcodedSysIds(code);
      if (ids.length) {
        addConflict({
          id: mkId('cs-hardcoded-sysid'),
          type: 'Hardcoded sys_id in Client Script',
          severity: 'Low',
          severityScore: 5,
          confidence: 'Confirmed',
          category: 'Hardcoded Value',
          table: scriptObj.table || 'global',
          description: {
            dev: `Client Script "${scriptObj.name}" contains ${ids.length} hardcoded sys_id(s). These break after instance clones where the target record may have a different sys_id.`,
            plain: `Script "${scriptObj.name}" has fixed database IDs that become wrong after moving to another environment.`
          },
          remediation: 'Use a GlideAjax call to look up the record by name/number at runtime, or store the sys_id in a System Property and retrieve it via GlideAjax.',
          impactUnresolved: 'Post-clone defects that are hard to trace because no error is thrown — logic just silently targets the wrong record.',
          impactResolved: 'Dynamic lookups keep client scripts portable across all environments.',
          affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
          items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
        });
      }
    }

    // GlideRecord in Client Script
    if (prefs.flagGlideRecordInClient !== false && /\bnew\s+GlideRecord\b/.test(code)) {
      addConflict({
        id: mkId('cs-gliderecord'),
        type: 'GlideRecord in Client Script',
        severity: 'Medium',
        severityScore: 8,
        confidence: 'Confirmed',
        category: 'Performance',
        table: scriptObj.table || 'global',
        description: {
          dev: `Client Script "${scriptObj.name}" instantiates a GlideRecord directly on the client. This bypasses security rules (ACLs) inconsistently and forces the browser to make raw database calls.`,
          plain: `Script "${scriptObj.name}" uses an outdated method to talk to the database directly from the browser, which is slow and poses security issues.`
        },
        remediation: 'Replace all client-side GlideRecord calls with GlideAjax to execute the query safely on the server and return a minimal JSON response.',
        impactUnresolved: 'Performance degradation and potential leakage of records that would normally be shielded by ACLs.',
        impactResolved: 'Faster execution and enforced server-side security rules.',
        affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
        items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
      });
    }

    // Stray Debug Logs
    if (prefs.flagDebugLogs !== false && /\b(jslog|console\.log)\s*\(/.test(code)) {
      addConflict({
        id: mkId('cs-debug-logs'),
        type: 'Stray Debug Logging',
        severity: 'Low',
        severityScore: 3,
        confidence: 'Confirmed',
        category: 'Code Quality',
        table: scriptObj.table || 'global',
        description: {
          dev: `Client Script "${scriptObj.name}" contains stray debug logging (jslog or console.log).`,
          plain: `Script "${scriptObj.name}" has development debug messages left in the code. These should be removed before deploying to production.`
        },
        remediation: 'Remove or comment out debug logs.',
        impactUnresolved: 'Clutters the browser console.',
        impactResolved: 'Clean logs and optimized execution.',
        affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
        items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
      });
    }

    // Eval Usage
    if (prefs.flagEvalUsage !== false && /\beval\s*\(/.test(code)) {
      addConflict({
        id: mkId('cs-eval-usage'),
        type: 'Eval Statement Usage',
        severity: 'High',
        severityScore: 12,
        confidence: 'Confirmed',
        category: 'Security',
        table: scriptObj.table || 'global',
        description: {
          dev: `Client Script "${scriptObj.name}" contains a call to eval(), which dynamically executes strings as code and introduces severe code injection risks (XSS).`,
          plain: `Script "${scriptObj.name}" uses dangerous dynamic code execution which can allow hackers to run malicious logic.`
        },
        remediation: 'Remove eval() completely. Refactor logic to use native JavaScript object properties or JSON.parse.',
        impactUnresolved: 'Very high security risk for Cross-Site Scripting (XSS) if the string payload can be manipulated by users.',
        impactResolved: 'Secure and predictable code execution.',
        affectedTransactions: `${scriptObj.type} on ${scriptObj.table}`,
        items: [{ sys_id: scriptObj.sys_id, name: scriptObj.name, table: 'sys_script_client', type: 'Client Script', triggerCondition: scriptObj.type, isActive: true }]
      });
    }
  });

  /* ══════════════════════════════════════════════════════════
     PASS 3 — UI POLICY CHECKS
  ══════════════════════════════════════════════════════════ */

  Object.keys(upByTable).forEach(table => {
    const policies = upByTable[table];

    // 3a. Over-broad UI Policy (empty / null condition)
    policies.forEach(p => {
      if (p.isOob) return; // skip OOB UI policies
      ['script_true', 'script_false'].forEach(scriptField => {
        const raw = p[scriptField] || '';
        if (!raw) return;

        try {
          acorn.parse(raw, { ecmaVersion: 2020 });
        } catch (syntaxErr) {
          addConflict({
            id: mkId('up-syntax-error'),
            type: 'Syntax Error',
            severity: 'High',
            severityScore: 12,
            confidence: 'Confirmed',
            category: 'Syntax Error',
            table: table || 'global',
            description: {
              dev: `UI Policy "${p.short_description || p.sys_id}" contains a syntax error in ${scriptField}: ${syntaxErr.message}.`,
              plain: `Policy "${p.short_description || p.sys_id}" has broken code and will fail to run.`
            },
            remediation: `Fix the syntax error: ${syntaxErr.message}.`,
            impactUnresolved: 'The UI Policy will fail to apply its scripted logic, and may break other client-side interactions.',
            impactResolved: 'The script compiles and executes successfully.',
            affectedTransactions: `UI Policy on ${table}`,
            items: [{ sys_id: p.sys_id, name: p.short_description || p.sys_id, table: 'sys_ui_policy', type: 'UI Policy', triggerCondition: p.conditions, isActive: true }]
          });
        }
      });

      if (!p.conditions || p.conditions.trim() === '') {
        addConflict({
          id: mkId('up-overbroad'),
          type: 'Over-broad UI Policy',
          severity: 'Low',
          severityScore: 4,
          confidence: 'Confirmed',
          category: 'Performance',
          table,
          description: {
            dev: `UI Policy "${p.short_description || p.sys_id}" on ${table} has no condition. It evaluates and applies on every single form load and field change, regardless of record state.`,
            plain: `This screen rule runs unconditionally every time anyone opens this form, doing unnecessary work even when it doesn't need to.`
          },
          remediation: 'Add a specific condition to limit when this policy activates, or consolidate its actions into another policy that already has the right condition. If it truly must always run, document this explicitly.',
          impactUnresolved: 'Unnecessary policy evaluations slow down form load time, especially when combined with other unconditioned policies.',
          impactResolved: 'A specific condition ensures the policy only activates when relevant.',
          affectedTransactions: `Every form load on ${table}`,
          items: [{ sys_id: p.sys_id, name: p.short_description || p.sys_id, table: 'sys_ui_policy', type: 'UI Policy', triggerCondition: 'Always (no condition)', isActive: true }]
        });
      }
    });

    // 3b. Redundant UI Policies (same non-empty condition)
    const condMap = {};
    policies.forEach(p => {
      if (!p.conditions) return;
      (condMap[p.conditions] = condMap[p.conditions] || []).push(p);
    });
    Object.values(condMap).forEach(group => {
      if (group.length < 2) return;
      if (group.every(p => p.isOob)) return; // skip if all UI policies in redundant group are OOB
      addConflict({
        id: mkId('up-redundant'),
        type: 'Redundant UI Policies',
        severity: 'Medium',
        severityScore: 6,
        confidence: 'Confirmed',
        category: 'Redundant Logic',
        table,
        description: {
          dev: `${group.length} UI Policies on ${table} share the identical trigger condition "${group[0].conditions}". Each must be parsed and evaluated separately on every form event, and their script_true/script_false blocks may contradict each other.`,
          plain: `${group.length} screen rules wait for the exact same condition. This is redundant and can cause them to fight over who controls the screen.`
        },
        remediation: 'Consolidate all actions from these policies into a single UI Policy with multiple UI Policy Actions. This reduces evaluation overhead and makes the combined intent explicit.',
        impactUnresolved: 'Form feels sluggish; if the policy scripts contradict each other the form may flicker or display incorrect field states.',
        impactResolved: 'One policy = one evaluation per event cycle = faster forms and clearer logic.',
        affectedTransactions: `Form load and field changes on ${table}`,
        items: group.map(p => ({ sys_id: p.sys_id, name: p.short_description || p.sys_id, table: 'sys_ui_policy', type: 'UI Policy', triggerCondition: p.conditions, isActive: true }))
      });
    });

    // 3c. Cross-layer conflict: UI Policy makes field mandatory, but a BR sets it to empty
    policies.forEach(policy => {
      const policyScript = stripComments((policy.script_true || '') + ' ' + (policy.script_false || ''));
      // Detect fields being made mandatory by this policy
      const mandatoryFields = [];
      const mandRe = /setMandatory\s*\(\s*['"](\w+)['"]\s*,\s*true/g;
      let mm;
      while ((mm = mandRe.exec(policyScript)) !== null) mandatoryFields.push(mm[1]);

      const actions = upaByPolicy[policy.sys_id] || [];
      actions.forEach(act => {
        if (act.mandatory === 'true' && act.field && !mandatoryFields.includes(act.field)) {
          mandatoryFields.push(act.field);
        }
      });

      if (!mandatoryFields.length) return;

      const tableRules = brByTable[table] || [];
      tableRules.forEach(rule => {
        if (policy.isOob && rule.isOob) return; // skip if both are OOB
        const brScript = stripComments(rule.script || '');
        const contested = mandatoryFields.filter(f => {
          // Check if the BR sets this field to empty/null
          const emptySet = new RegExp(`current\\.${f}\\s*=\\s*(?:''|""|null|undefined)`).test(brScript);
          const emptySetValue = new RegExp(`current\\.setValue\\s*\\(\\s*['"]${f}['"]\\s*,\\s*(?:''|""|null)`).test(brScript);
          return emptySet || emptySetValue;
        });
        if (!contested.length) return;

        addConflict({
          id: mkId('cross-layer-mandatory-conflict'),
          type: 'Cross-Layer Mandatory Field Conflict',
          severity: 'High',
          severityScore: 10,
          confidence: 'Likely',
          category: 'Field Write Conflict',
          table,
          description: {
            dev: `UI Policy "${policy.short_description}" marks field(s) [${contested.join(', ')}] as mandatory on the client side, while Business Rule "${rule.name}" sets the same field(s) to empty/null on the server side (${rule.when} ${rule.collection}). The server will accept a null value even though the form appeared to enforce a mandatory constraint.`,
            plain: `The form tells users that [${contested.join(', ')}] is required, but a background rule then clears that field anyway. The data ends up empty despite the user being forced to fill it in.`
          },
          remediation: `Align the intent: either remove the mandatory UI Policy and add a server-side validation BR that rejects empty values, or remove the server-side clearing logic in "${rule.name}". Never rely solely on client-side mandatory enforcement for data integrity.`,
          impactUnresolved: 'Data integrity violation — required fields appear populated to users but are null in the database, breaking downstream integrations and reports.',
          impactResolved: 'Server-side validation ensures the database always reflects the intended mandatory constraint.',
          affectedTransactions: `Form submit on ${table} when UI Policy condition "${policy.conditions}" is met`,
          items: [
            { sys_id: policy.sys_id, name: policy.short_description || policy.sys_id, table: 'sys_ui_policy', type: 'UI Policy', triggerCondition: policy.conditions, isActive: true },
            { sys_id: rule.sys_id, name: rule.name, table: 'sys_script', type: 'Business Rule', triggerCondition: `${rule.when} ${rule.collection}`, isActive: true }
          ]
        });
      });
    });
  });

  /* ══════════════════════════════════════════════════════════
     PASS 4 — SCRIPT INCLUDE CHECKS
  ══════════════════════════════════════════════════════════ */

  customSI.forEach(si => {
    const raw = si.script || '';
    const script = stripComments(raw);

    try {
      if (raw) acorn.parse(raw, { ecmaVersion: 2020 });
    } catch (syntaxErr) {
      addConflict({
        id: mkId('si-syntax-error'),
        type: 'Syntax Error',
        severity: 'High',
        severityScore: 12,
        confidence: 'Confirmed',
        category: 'Syntax Error',
        table: 'global',
        description: {
          dev: `Script Include "${si.name}" contains a syntax error: ${syntaxErr.message}.`,
          plain: `Script Include "${si.name}" has broken code and will cause failures wherever it is called.`
        },
        remediation: `Fix the syntax error: ${syntaxErr.message}.`,
        impactUnresolved: 'Any server or client script attempting to instantiate or call this Script Include will throw an error.',
        impactResolved: 'The Script Include can be safely invoked.',
        affectedTransactions: `Any call to ${si.name}`,
        items: [{ sys_id: si.sys_id, name: si.name, table: 'sys_script_include', type: 'Script Include', triggerCondition: 'Called manually', isActive: true }]
      });
      return;
    }

    // N+1 inside Script Include
    if (prefs.flagN1Queries !== false && hasN1Pattern(script)) {
      addConflict({
        id: mkId('si-n1-query'),
        type: 'Script Include N+1 Query',
        severity: 'High',
        severityScore: 10,
        confidence: 'Confirmed',
        category: 'Performance',
        table: 'sys_script_include',
        description: {
          dev: `Script Include "${si.name}" instantiates GlideRecord inside a loop. Since Script Includes are called from Business Rules, Scheduled Jobs, and REST APIs, this pattern multiplies DB load proportionally to the dataset size.`,
          plain: `Server script "${si.name}" queries the database once per record in a loop. On large datasets this can hit thousands of DB calls in a single execution.`
        },
        remediation: 'Extract all IDs/keys before the loop, perform a single batched GlideRecord query with addQuery("sys_id", "IN", ids.join(",")), iterate the result into a Map, and reference the Map inside the original loop.',
        impactUnresolved: 'Scheduled jobs and integrations using this Script Include will time out or cause database thread contention under volume.',
        impactResolved: 'Batched queries reduce DB calls from O(n) to O(1) per execution.',
        affectedTransactions: 'Any Business Rule, Scheduled Job, or REST API calling this Script Include',
        items: [{ sys_id: si.sys_id, name: si.name, table: 'sys_script_include', type: 'Script Include', triggerCondition: 'On call', isActive: true }]
      });
    }

    // Missing isValidRecord guard
    if (hasMissingIsValidRecord(script)) {
      addConflict({
        id: mkId('si-missing-isvalidrecord'),
        type: 'Missing isValidRecord Guard',
        severity: 'Low',
        severityScore: 4,
        confidence: 'Likely',
        category: 'API Misuse',
        table: 'sys_script_include',
        description: {
          dev: `Script Include "${si.name}" calls GlideRecord.get() but does not check .isValidRecord() before accessing field values. If the record does not exist, field accesses return empty strings silently rather than throwing, leading to downstream logic errors.`,
          plain: `Script "${si.name}" looks up a database record but never checks whether it actually found one. If the record is missing, later code will run with empty values and produce incorrect results.`
        },
        remediation: 'After every .get() call, add: if (!gr.isValidRecord()) { /* handle not-found case */ return; } before accessing any fields.',
        impactUnresolved: 'Silent logic errors when records are deleted or when sys_ids are stale — hard to debug because no exception is thrown.',
        impactResolved: 'Explicit guards make the "not found" path intentional and log-friendly.',
        affectedTransactions: 'Any caller of this Script Include that triggers the unguarded .get() path',
        items: [{ sys_id: si.sys_id, name: si.name, table: 'sys_script_include', type: 'Script Include', triggerCondition: 'On call', isActive: true }]
      });
    }

    // Hardcoded sys_ids
    if (prefs.flagHardcodedSysIds !== false) {
      const ids = findHardcodedSysIds(script);
      if (ids.length) {
        addConflict({
          id: mkId('si-hardcoded-sysid'),
          type: 'Hardcoded sys_id in Script Include',
          severity: 'Medium',
          severityScore: 6,
          confidence: 'Confirmed',
          category: 'Hardcoded Value',
          table: 'sys_script_include',
          description: {
            dev: `Script Include "${si.name}" contains ${ids.length} hardcoded sys_id(s): ${ids.map(i => `"${i}"`).join(', ')}. These are environment-specific and will silently break after a clone.`,
            plain: `Server script "${si.name}" has fixed database IDs that become wrong after copying to another environment.`
          },
          remediation: 'Replace hardcoded sys_ids with gs.getProperty() lookups or GlideRecord queries by a stable unique identifier (name, number, etc.).',
          impactUnresolved: 'Post-clone failures in integrations or scheduled jobs that call this Script Include.',
          impactResolved: 'Dynamic lookups make the Script Include environment-agnostic.',
          affectedTransactions: 'Any caller of this Script Include',
          items: [{ sys_id: si.sys_id, name: si.name, table: 'sys_script_include', type: 'Script Include', triggerCondition: 'On call', isActive: true }]
        });
      }
    }
  });

  /* ── Sort by severity score descending ─────────────────── */
  conflicts.sort((a, b) => (b.severityScore || 0) - (a.severityScore || 0));

  return { conflicts, brByTable, upByTable, csByTable };
};

/* ─────────────────────────────────────────────────────────────
   AI PROMPT BUILDER
───────────────────────────────────────────────────────────── */
//AI Probe
/**
 * Build the /ai-probe analysis prompt.
 * The static engine findings are injected so the AI focuses on what
 * regex cannot detect (semantic conflicts, call-chain tracing, condition
 * overlap reasoning, cross-layer interactions).
 */
const buildAnalysisPrompt = (table, context, staticConflicts) => `
You are a senior ServiceNow platform architect performing a SEMANTIC ANALYSIS LAYER on top of a completed static analysis.
The static engine has already run regex-based checks. Your job is to find what static analysis CANNOT detect:
semantic conflicts, condition-overlap interactions, call-chain cascades, and cross-layer business logic violations.

Do NOT re-report anything already in the static findings below.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
TABLE UNDER ANALYSIS: ${table}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

COMPONENT DATA:
${JSON.stringify(context, null, 2)}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STATIC ENGINE FINDINGS (already surfaced — DO NOT duplicate):
${JSON.stringify(staticConflicts, null, 2)}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

## YOUR ANALYSIS MANDATE — THREE PASSES

### PASS A — CONDITION OVERLAP ANALYSIS
For every pair of Business Rules that share the same table + trigger operation:
1. Parse their condition strings. Determine whether a record can exist where BOTH conditions are true simultaneously.
2. If both write the same field AND conditions can overlap → flag as Field Write Conflict.
3. If one sets a field the other reads, and the reading rule runs FIRST (lower order number) → flag as Read-Before-Write Hazard.
4. When conditions are absent or unparseable, assume overlap with confidence = "Suspected".

### PASS B — CALL CHAIN TRACING
1. Identify which Business Rules call Script Includes by name.
2. If a Script Include writes back to the database (GlideRecord.update/insert/deleteRecord) inside a "before" Business Rule call chain → flag as Hidden Recursive Write risk.
3. If a Script Include that contains an N+1 pattern is called from a high-frequency Business Rule (insert/update on a heavily-used table) → flag as Amplified N+1.
4. If a Business Rule calls workflow.start() under a before-update trigger with no condition guard → flag as Phantom Trigger risk.

### PASS C — CROSS-LAYER SEMANTIC CONFLICTS
1. UI Policy client-side visibility/mandatory rules vs. Business Rule server-side field assignments — flag mismatches.
2. Client Scripts that call GlideAjax targeting a Script Include that has an N+1 pattern → flag the chain.
3. Two Client Scripts on the same onLoad that both call g_form.setMandatory / g_form.setVisible on the same field → flag as Client-Side State Conflict.
4. A Business Rule that sets a field, and an onChange Client Script that reacts to that field change, creating a loop: user edits → BR sets field X → onChange on X fires → sets field Y → triggers another BR.
5. "Before Query" ACL Simulator: Cross-reference Client Script and UI Policy dependencies with the provided ACLs. If a client script/policy relies on a field restricted by a Read ACL, flag it as a Silent ACL Failure risk.

## STRICT FALSE-POSITIVE RULES — VIOLATIONS WILL INVALIDATE YOUR OUTPUT

| Rule | DO NOT FLAG |
|------|-------------|
| Async GlideRecord | gr.query(callback) with ANY second argument |
| Async getReference | g_form.getReference(field, callbackFn) — two arguments |
| AngularJS | $scope, $http, $rootScope, $q, $timeout — NOT DOM access |
| After/Async BRs | current.update() in "after" or "async" Business Rules |
| Same-order BRs | Flagged only if field writes provably conflict — not merely because order values match |
| Inactive components | Only flag if re-activation would immediately create a High severity issue |
| Read-only Script Includes | No database writes = no recursive write risk |
| setAbortAction(true) | Only flag if another BR in same transaction overrides it |

## SEVERITY SCORING (score every dimension, sum for final severity)

| Dimension | 1 = Low | 2 = Medium | 3 = High |
|-----------|---------|-----------|---------|
| Blast Radius | 1 user/record | Team or process | All users or data integrity |
| Likelihood | Rarely triggered | Occasional | Every transaction |
| Reversibility | Quick fix, no data loss | Requires test cycle | Data corruption or outage |
| Detection Difficulty | Visible in logs | Hard to trace | Silent failure, no error |

Score sum: 10-12 = High | 6-9 = Medium | 4-5 = Low | ≤3 = do not report

## CONFIDENCE LEVELS
- Confirmed: Code unambiguously exhibits the violation
- Likely: Strong evidence; runtime confirmation needed
- Suspected: Plausible from partial visibility — only include if High severity

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OUTPUT SCHEMA — Return ONLY this JSON object, no preamble, no markdown fences:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

{
  "table": "${table}",
  "analysisTimestamp": "<ISO 8601>",
  "inventorySummary": {
    "totalComponents": 0,
    "byType": { "businessRules": 0, "clientScripts": 0, "uiPolicies": 0, "scriptIncludes": 0 },
    "activeCount": 0,
    "inactiveCount": 0
  },
  "overallHealthScore": 0,
  "overallHealthLabel": "Healthy | Needs Attention | At Risk | Critical",
  "explanation": "3-5 sentence executive summary: total component counts, most critical risks, overall health verdict.",
  "conflicts": [
    {
      "id": "semantic-<category>-01",
      "name": "Short conflict name",
      "category": "Field Write Conflict | Performance | Security | API Misuse | Deprecated API | Redundant Logic | Latent Risk | Hardcoded Value | DOM Access | Recursive Loop | Read-Before-Write | Cross-Layer Conflict | Client State Conflict",
      "severity": "High | Medium | Low",
      "confidence": "Confirmed | Likely | Suspected",
      "severityScore": 0,
      "devDetail": "Precise technical explanation referencing actual component names, field names, and execution context visible in the data.",
      "remediation": "Specific, actionable fix with ServiceNow-native API alternatives. Include code snippet where it aids clarity.",
      "impact": "Plain-English business impact for a non-technical reader.",
      "affectedTransactions": "Which exact operations trigger this issue.",
      "involvedComponents": [
        {
          "name": "Component display name",
          "type": "Business Rule | Client Script | UI Policy | Script Include",
          "sys_id": "32-char sys_id",
          "table": "sys_script | sys_script_client | sys_ui_policy | sys_script_include",
          "triggerCondition": "When/why this component fires",
          "isActive": true
        }
      ]
    }
  ],
  "passedChecks": [
    "Describe each category evaluated and found clean."
  ],
  "manualReviewRecommendations": [
    "Items requiring human inspection that static + semantic analysis cannot fully resolve."
  ]
}

FINAL RULES:
1. Report ZERO conflicts if nothing is found — do not manufacture issues.
2. devDetail MUST reference actual component names and fields visible in the provided data.
3. Never duplicate a finding already present in the static engine findings.
4. Sort conflicts by severityScore descending.
5. remediation must be ServiceNow-specific — reference actual APIs (GlideRecord, GlideAjax, g_form, gs.getProperty, etc.).
`;

/* ─────────────────────────────────────────────────────────────
   CACHE HELPERS
───────────────────────────────────────────────────────────── */

const loadCache = () => {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    }
  } catch (err) {
    console.warn('[cache] Failed to load:', err.message);
  }
  return {};
};

const saveCache = (cache) => {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
  } catch (err) {
    console.warn('[cache] Failed to save:', err.message);
  }
};

/* ─────────────────────────────────────────────────────────────
   GEMINI AI WRAPPER
───────────────────────────────────────────────────────────── */

const GEMINI_MODELS = [
  'gemini-2.5-flash-lite', // Shifted to top for lower token spend
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
];

async function callGeminiWithFallback(prompt, retries = 3) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.includes('XXXXX')) {
    throw new Error('GEMINI_API_KEY is not configured. Please set a valid API key in your .env file.');
  }

  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI({ apiKey });
  let lastErr;
  const exhaustedModels = new Set();

  for (let attempt = 1; attempt <= retries; attempt++) {
    let attemptedAny = false;
    for (const model of GEMINI_MODELS) {
      if (exhaustedModels.has(model)) {
        continue;
      }

      attemptedAny = true;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [{ parts: [{ text: prompt }] }],
          config: { responseMimeType: 'application/json' },
        });
        return response.text;
      } catch (err) {
        lastErr = err;
        const msg = String(err.message || '').toUpperCase();

        if (msg.includes('429') || msg.includes('EXHAUSTED')) {
          console.warn(`[AI] Rate limit/quota exhaustion hit on ${model}. Marking as exhausted and trying fallback...`);
          exhaustedModels.add(model);
          continue; // Try next model immediately
        }

        if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
          console.warn(`[AI] Service unavailable for ${model}. Trying fallback...`);
          continue; // Try next model immediately
        }

        throw err; // For other errors, throw immediately
      }
    }

    if (!attemptedAny || exhaustedModels.size === GEMINI_MODELS.length) {
      const waitTime = attempt * 10000; // 10s, 20s, 30s backoff
      console.warn(`[AI] All models rate-limited or exhausted (Attempt ${attempt}/${retries}). Waiting ${waitTime / 1000}s before clearing exhaustion state and retrying...`);
      await new Promise(r => setTimeout(r, waitTime));
      exhaustedModels.clear();
    }
  }
  throw lastErr;
}

/* ─────────────────────────────────────────────────────────────
   SERVICENOW FETCH HELPER (with delta-cache)
───────────────────────────────────────────────────────────── */

function buildSnFetcher(SN_BASE_URL, basicAuth, cache, instanceKey) {
  return async function snFetch(table, query = '') {
    async function rawFetch(url) {
      const apiRes = await fetch(url, {
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      });

      if (!apiRes.ok) {
        if (['sys_update_xml', 'sys_app', 'sys_update_set'].includes(table)) return [];
        const text = await apiRes.text();
        throw new Error(`ServiceNow ${apiRes.status}: ${text}`);
      }

      const contentType = apiRes.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        const text = await apiRes.text();
        throw new Error(`ServiceNow returned HTML (SSO redirect or hibernation): ${text.substring(0, 200)}`);
      }

      const data = await apiRes.json();
      return data.result || [];
    }

    const isHeavyQuery = /script|payload|script_true|script_false/.test(query);
    if (!isHeavyQuery) {
      return rawFetch(`${SN_BASE_URL}/api/now/table/${table}?${query}`);
    }

    // Delta-cache: fetch only updated records
    if (!cache[instanceKey]) cache[instanceKey] = {};
    if (!cache[instanceKey][table]) cache[instanceKey][table] = {};

    const metaParams = new URLSearchParams(query);
    metaParams.set('sysparm_fields', 'sys_id,sys_updated_on');
    const metaRecords = await rawFetch(`${SN_BASE_URL}/api/now/table/${table}?${metaParams}`);
    if (!metaRecords.length) return [];

    const tableCache = cache[instanceKey][table];
    const deltaIds = [];
    const resultRecords = [];

    metaRecords.forEach(meta => {
      const cached = tableCache[meta.sys_id];
      if (cached && cached.sys_updated_on === meta.sys_updated_on) {
        resultRecords.push(cached.data);
      } else {
        deltaIds.push(meta.sys_id);
      }
    });

    if (deltaIds.length) {
      const CHUNK = 50;
      for (let i = 0; i < deltaIds.length; i += CHUNK) {
        const chunk = deltaIds.slice(i, i + CHUNK);
        const chunkParams = new URLSearchParams(query);
        let base = chunkParams.get('sysparm_query') || '';
        if (base) base = `(${base})^`;
        chunkParams.set('sysparm_query', `${base}sys_idIN${chunk.join(',')}`);

        const fetched = await rawFetch(`${SN_BASE_URL}/api/now/table/${table}?${chunkParams}`);
        fetched.forEach(record => {
          const meta = metaRecords.find(m => m.sys_id === record.sys_id);
          tableCache[record.sys_id] = {
            sys_updated_on: meta ? meta.sys_updated_on : (record.sys_updated_on || ''),
            data: record,
          };
          resultRecords.push(record);
        });
      }
      saveCache(cache);
    }

    return resultRecords;
  };
}

/* ─────────────────────────────────────────────────────────────
   XML PARSER (for update set and scan-xml routes)
───────────────────────────────────────────────────────────── */

function parseXmlUpdates(updates) {
  const businessRules = [];
  const uiPolicies = [];
  const clientScripts = [];
  const scriptIncludes = [];
  const uiPolicyActions = [];
  const flows = [];
  const workflows = [];
  const dataPolicies = [];
  const uiActions = [];
  const transformMaps = [];

  updates.forEach(update => {
    let payload = typeof update.payload === 'string' ? update.payload : (typeof update === 'string' ? update : '');
    if (!payload) return;
    if (payload.includes('&lt;')) {
      payload = unescapeHtml(payload);
    }
    const name = update.name || extractXmlTag(String(payload), 'name') || '';

    if (name.startsWith('sys_script_client_')) {
      clientScripts.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_script_client_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed Client Script',
        table: extractXmlTag(payload, 'table') || 'global',
        order: parseInt(extractXmlTag(payload, 'order')) || 100,
        type: extractXmlTag(payload, 'type') || 'onLoad',
        view: extractXmlTag(payload, 'view') || '',
        script: extractXmlTag(payload, 'script') || '',
        fieldname: extractXmlTag(payload, 'fieldname') || '',
        active: extractXmlTag(payload, 'active') !== 'false',
      });
    } else if (name.startsWith('sys_script_include_')) {
      scriptIncludes.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_script_include_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed Script Include',
        script: extractXmlTag(payload, 'script') || '',
        api_name: extractXmlTag(payload, 'api_name') || '',
        access: extractXmlTag(payload, 'access') || 'package_private',
        active: extractXmlTag(payload, 'active') !== 'false',
      });
    } else if (name.startsWith('sys_script_')) {
      businessRules.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_script_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed BR',
        collection: extractXmlTag(payload, 'collection') || 'global',
        order: parseInt(extractXmlTag(payload, 'order')) || 100,
        when: extractXmlTag(payload, 'when') || 'before',
        action_insert: extractXmlTag(payload, 'action_insert') === 'true',
        action_update: extractXmlTag(payload, 'action_update') === 'true',
        action_delete: extractXmlTag(payload, 'action_delete') === 'true',
        condition: extractXmlTag(payload, 'condition') || '',
        script: extractXmlTag(payload, 'script') || '',
        active: extractXmlTag(payload, 'active') !== 'false',
      });
    } else if (name.startsWith('sys_ui_policy_')) {
      uiPolicies.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_ui_policy_', ''),
        short_description: extractXmlTag(payload, 'short_description') || 'Unnamed UI Policy',
        table: extractXmlTag(payload, 'table') || 'global',
        order: parseInt(extractXmlTag(payload, 'order')) || 100,
        conditions: extractXmlTag(payload, 'conditions') || '',
        script_true: extractXmlTag(payload, 'script_true') || '',
        script_false: extractXmlTag(payload, 'script_false') || '',
        active: extractXmlTag(payload, 'active') !== 'false',
      });
    } else if (name.startsWith('sys_ui_policy_action_')) {
      uiPolicyActions.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_ui_policy_action_', ''),
        ui_policy: extractXmlTag(payload, 'ui_policy') || '',
        field: extractXmlTag(payload, 'field') || '',
        mandatory: extractXmlTag(payload, 'mandatory') || 'ignore',
        visible: extractXmlTag(payload, 'visible') || 'ignore',
        disabled: extractXmlTag(payload, 'disabled') || 'ignore',
      });
    } else if (name.startsWith('sys_hub_flow_')) {
      flows.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_hub_flow_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed Flow',
        active: extractXmlTag(payload, 'active') !== 'false'
      });
    } else if (name.startsWith('wf_workflow_')) {
      workflows.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('wf_workflow_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed Workflow',
        active: extractXmlTag(payload, 'active') !== 'false'
      });
    } else if (name.startsWith('sys_data_policy2_')) {
      dataPolicies.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_data_policy2_', ''),
        short_description: extractXmlTag(payload, 'short_description') || 'Unnamed Data Policy',
        table: extractXmlTag(payload, 'model_table') || 'global',
        conditions: extractXmlTag(payload, 'conditions') || '',
        active: extractXmlTag(payload, 'active') !== 'false'
      });
    } else if (name.startsWith('sys_ui_action_')) {
      uiActions.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_ui_action_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed UI Action',
        action_name: extractXmlTag(payload, 'action_name') || '',
        table: extractXmlTag(payload, 'table') || 'global',
        script: extractXmlTag(payload, 'script') || '',
        active: extractXmlTag(payload, 'active') !== 'false'
      });
    } else if (name.startsWith('sys_transform_map_')) {
      transformMaps.push({
        sys_id: extractXmlTag(payload, 'sys_id') || name.replace('sys_transform_map_', ''),
        name: extractXmlTag(payload, 'name') || 'Unnamed Transform Map',
        source_table: extractXmlTag(payload, 'source_table') || '',
        target_table: extractXmlTag(payload, 'target_table') || '',
        active: extractXmlTag(payload, 'active') !== 'false'
      });
    }
  });

  return { businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, flows, workflows, dataPolicies, uiActions, transformMaps };
}

/* ─────────────────────────────────────────────────────────────
   ROUTES
───────────────────────────────────────────────────────────── */

/* ── POST /conflicts ──────────────────────────────────────── */
router.post('/conflicts', async (req, res, next) => {
  try {
    const SN_BASE_URL = req.body.url || process.env.SN_INSTANCE_URL;
    const SN_USERNAME = req.body.username || process.env.SN_USERNAME;
    const SN_PASSWORD = req.body.password || process.env.SN_PASSWORD;

    if (!SN_BASE_URL || !SN_USERNAME || !SN_PASSWORD) {
      return res.status(400).json({ error: 'Instance URL, username, and password are required.' });
    }

    const basicAuth = Buffer.from(`${SN_USERNAME}:${SN_PASSWORD}`).toString('base64');
    const cache = loadCache();
    const instanceKey = SN_BASE_URL;
    if (!cache[instanceKey]) cache[instanceKey] = {};

    const snFetch = buildSnFetcher(SN_BASE_URL, basicAuth, cache, instanceKey);

    let businessRules = [];
    let uiPolicies = [];
    let clientScripts = [];
    let scriptIncludes = [];
    let uiPolicyActions = [];
    let flows = [];
    let workflows = [];
    let dataPolicies = [];
    let uiActions = [];
    let transformMaps = [];

    // Fetch ALL records for full/app scans; parse XML payload for update_set scans.
    // OOB detection uses sys_update_xml as the canonical source of truth:
    // any record that exists in sys_update_xml has been modified by a customer → customization.
    const COMMON_FIELDS = 'sys_id,name,active,script,sys_policy,sys_scope,sys_package,sys_customer_update,sys_updated_by,sys_created_by';
    const baseQuery = `sysparm_query=active=true^ORDERBYcollection&sysparm_fields=${COMMON_FIELDS},collection,when,action_insert,action_update,action_delete,filter_condition,condition,order`;
    const baseCSQuery = `sysparm_query=active=true^ORDERBYtable&sysparm_fields=${COMMON_FIELDS},table,type`;
    const baseUPQuery = `sysparm_query=active=true^ORDERBYtable&sysparm_fields=${COMMON_FIELDS},table,conditions`;
    const baseSIQuery = `sysparm_query=active=true&sysparm_fields=${COMMON_FIELDS},api_name,access`;
    const baseQueryNoActive = `sysparm_query=sys_policy!=protected^sys_policy!=read^ORDERBYui_policy&sysparm_fields=${COMMON_FIELDS},table,ui_policy,applies_to`;
    const baseDefaultQuery = `sysparm_query=active=true&sysparm_fields=${COMMON_FIELDS},flow_definition,type`;

    // customSysIds: Set of sys_ids confirmed as customizations via sys_update_xml.
    // For update_set scans: records come FROM sys_update_xml, so ALL are custom by definition.
    // For full/app scans: populated by querying sys_update_xml below.
    let customSysIds = new Set();
    // isUpdateSetScan: when true, every fetched record is treated as a customization (no OOB filter).
    const isUpdateSetScan = req.body.targetType === 'update_set';

    if (isUpdateSetScan && req.body.targetId) {
      // update_set scan: fetch payloads from sys_update_xml for the specific update set.
      // ALL records in this path are by definition customer customizations — no OOB filtering needed.
      const xmlUpdates = await snFetch('sys_update_xml', `sysparm_query=update_set=${req.body.targetId}^ORremote_update_set=${req.body.targetId}`);
      ({ businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, flows, workflows, dataPolicies, uiActions, transformMaps } = parseXmlUpdates(
        xmlUpdates.map(u => ({ name: u.name, payload: u.payload }))
      ));
    } else {
      let brQuery = baseQuery;
      let upQuery = baseUPQuery;
      let csQuery = baseCSQuery;
      let siQuery = baseSIQuery;
      let upaQuery = baseQueryNoActive;
      let defaultQuery = baseDefaultQuery;

      if (req.body.targetType === 'app' && req.body.targetId) {
        const tId = req.body.targetId;
        const q1 = `sys_scope=${tId}^active=true`;
        const q2 = `sys_package=${tId}^active=true`;

        const q1NoAct = `sys_scope=${tId}`;
        const q2NoAct = `sys_package=${tId}`;

        brQuery = `sysparm_query=${q1}^NQ${q2}^ORDERBYcollection&sysparm_fields=${COMMON_FIELDS},collection,when,action_insert,action_update,action_delete,filter_condition,condition,order`;
        upQuery = `sysparm_query=${q1}^NQ${q2}^ORDERBYtable&sysparm_fields=${COMMON_FIELDS},table,conditions`;
        csQuery = `sysparm_query=${q1}^NQ${q2}^ORDERBYtable&sysparm_fields=${COMMON_FIELDS},table,type`;
        siQuery = `sysparm_query=${q1}^NQ${q2}&sysparm_fields=${COMMON_FIELDS},api_name,access`;
        upaQuery = `sysparm_query=${q1NoAct}^NQ${q2NoAct}^ORDERBYui_policy&sysparm_fields=${COMMON_FIELDS},table,ui_policy,applies_to`;
        defaultQuery = `sysparm_query=${q1}^NQ${q2}&sysparm_fields=${COMMON_FIELDS}`;
      }

      // Canonical OOB detection: query sys_update_xml to discover all customer-modified records.
      // name field format: sys_script_<32hex> → last 32 chars = record sys_id
      const prefixes = [
        'sys_script',
        'sys_script_client',
        'sys_ui_policy',
        'sys_script_include',
        'sys_ui_policy_action',
        'sys_hub_flow',
        'wf_workflow',
        'sys_data_policy2',
        'sys_ui_action',
        'sys_transform_map'
      ];
      const nameQuery = prefixes.map(p => `nameSTARTSWITH${p}`).join('^OR');
      try {
        const xmlEntries = await snFetch('sys_update_xml',
          `sysparm_fields=name,type&sysparm_query=${encodeURIComponent(nameQuery)}&sysparm_limit=20000`);
        xmlEntries.forEach(e => {
          const m = (e.name || '').match(/([0-9a-f]{32})$/i);
          if (m) customSysIds.add(m[1].toLowerCase());
        });
        console.log(`[OOB] Customizations in sys_update_xml: ${customSysIds.size}`);
      } catch (e) { console.warn('[OOB] sys_update_xml fetch error:', e.message); }

      [businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, flows, workflows, dataPolicies, uiActions, transformMaps] = await Promise.all([
        snFetch('sys_script', brQuery),
        snFetch('sys_ui_policy', upQuery),
        snFetch('sys_script_client', csQuery),
        snFetch('sys_script_include', siQuery),
        snFetch('sys_ui_policy_action', upaQuery),
        snFetch('sys_hub_flow', defaultQuery),
        snFetch('wf_workflow', defaultQuery),
        snFetch('sys_data_policy2', defaultQuery),
        snFetch('sys_ui_action', defaultQuery),
        snFetch('sys_transform_map', defaultQuery)
      ]);
    }

    const prefs = req.body.preferences || {
      flagSyncCalls: true,
      flagDomAccess: true,
      flagN1Queries: true,
      flagHardcodedSysIds: true,
    };

    // Canonical OOB detection:
    // - update_set scan: ALL records are customer changes (came from their update set) → never OOB
    // - full/app scan: check sys_update_xml, sys_updated_by, application scopes, and plugin manifests
    const isOobRecord = (r) => {
      if (isUpdateSetScan) return false; // every record from an update set is a customization
      if (!r.sys_id) return false;

      const sysIdLower = r.sys_id.toLowerCase();

      // Strategy 2: Track Customizations via sys_update_xml
      // Anything captured as customer updates in sys_update_xml is custom.
      if (customSysIds.has(sysIdLower)) {
        return false;
      }

      // Strategy 4: Cross-Reference App File Records (sys_metadata)
      // Filter where sys_updated_by is NOT your developer login name.
      // Because you are the only human configuring this temporary instance,
      // any record unchanged by your exact login string remains in its original OOB deployment state.
      if (SN_USERNAME && r.sys_updated_by && r.sys_updated_by !== SN_USERNAME) {
        return true;
      }

      // Strategy 1: The Application Scope Strategy
      // Check the scope/package field for native ServiceNow prefixes (e.g. sn_, snc, x_snc_, sys_)
      const scopeVal = r.sys_scope?.value || r.sys_scope || r.sys_package?.value || r.sys_package || '';
      if (typeof scopeVal === 'string' && scopeVal) {
        const lowerScope = scopeVal.toLowerCase();
        if (
          lowerScope.startsWith('sn_') ||
          lowerScope.startsWith('snc') ||
          lowerScope.startsWith('x_snc_') ||
          lowerScope.startsWith('sys_')
        ) {
          return true;
        }
      }

      // Strategy 3: Review the Store/Plugin Manifest Records
      // Check if the record belongs to a native ServiceNow package/plugin manifest via sys_package.
      const pkgVal = r.sys_package?.display_value || r.sys_package || '';
      if (typeof pkgVal === 'string' && pkgVal) {
        const lowerPkg = pkgVal.toLowerCase();
        if (
          lowerPkg.includes('plugin') ||
          lowerPkg.includes('com.snc.') ||
          lowerPkg.includes('com.glide.')
        ) {
          return true;
        }
      }

      // Fallback: If it isn't in sys_update_xml, it is OOB
      return !customSysIds.has(sysIdLower);
    };

    const totalCustom = isUpdateSetScan
      ? businessRules.length
      : [...businessRules, ...uiPolicies, ...clientScripts, ...scriptIncludes].filter(r => customSysIds.has((r.sys_id || '').toLowerCase())).length;
    console.log(`[Analysis] Scan type: ${req.body.targetType} | Total BRs: ${businessRules.length} | Customizations: ${totalCustom} | OOB excluded: ${businessRules.length - (isUpdateSetScan ? 0 : businessRules.filter(r => !customSysIds.has((r.sys_id || '').toLowerCase())).length)}`);

    const markOob = (records) => records.map(r => ({ ...r, isOob: isOobRecord(r) }));
    businessRules = markOob(businessRules);
    uiPolicies = markOob(uiPolicies);
    clientScripts = markOob(clientScripts);
    scriptIncludes = markOob(scriptIncludes);

    const { conflicts, brByTable, upByTable, csByTable } = analyzeComponents(
      businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, prefs
    );

    const customBRArr = businessRules.filter(r => !r.isOob);
    const customUPArr = uiPolicies.filter(r => !r.isOob);
    const customCSArr = clientScripts.filter(r => !r.isOob);
    const customSIArr = scriptIncludes.filter(r => !r.isOob);

    res.json({
      success: true,
      hasNoCustomizations: !isUpdateSetScan && customSysIds.size === 0,
      stats: {
        businessRules: customBRArr.length,
        uiPolicies: customUPArr.length,
        clientScripts: customCSArr.length,
        scriptIncludes: customSIArr.length,
        flows: flows.length,
        workflows: workflows.length,
        dataPolicies: dataPolicies.length,
        uiActions: uiActions.length,
        transformMaps: transformMaps.length
      },
      conflicts,
      // Flat arrays for component lookup (download update set, AI fix deploy, componentMap)
      businessRules: customBRArr,
      clientScripts: customCSArr,
      uiPolicies: customUPArr,
      scriptIncludes: customSIArr,
      uiPolicyActions, flows,
      workflows, dataPolicies, uiActions, transformMaps,
      // Grouped-by-table for Impact Radius dropdown (includes ALL records incl. OOB)
      brByTable,
      upByTable,
      csByTable
    });
  } catch (err) {
    next(err);
  }
});

/* ── POST /metadata ───────────────────────────────────────── */
router.post('/metadata', async (req, res, next) => {
  try {
    const { url, username, password } = req.body;
    if (!url || !username || !password) {
      return res.status(400).json({ error: 'Instance URL, username, and password are required.' });
    }

    const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');
    const snFetch = buildSnFetcher(url, basicAuth, {}, url);  // no-cache version for metadata

    const [apps, localUpdateSets, remoteUpdateSets] = await Promise.all([
      snFetch('sys_app', 'sysparm_query=active=true^ORDERBYname'),
      snFetch('sys_update_set', 'sysparm_query=state=in_progress^ORstate=complete^ORDERBYname'),
      snFetch('sys_remote_update_set', 'sysparm_query=state=loaded^ORstate=committed^ORDERBYname'),
    ]);

    const updateSets = [...localUpdateSets, ...remoteUpdateSets.map(r => ({ ...r, name: `[Remote] ${r.name}` }))];

    res.json({ success: true, apps, updateSets });
  } catch (err) {
    next(err);
  }
});

/* ── POST /test-connection ────────────────────────────────── */
router.post('/test-connection', async (req, res) => {
  try {
    const { url, username, password } = req.body;
    if (!url || !username || !password) {
      return res.status(400).json({ error: 'Instance URL, username, and password are required.' });
    }

    const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');
    const apiRes = await fetch(`${url}/api/now/table/sys_user?sysparm_limit=1`, {
      headers: { Authorization: `Basic ${basicAuth}`, Accept: 'application/json' },
    });

    if (!apiRes.ok) {
      const text = await apiRes.text();
      return res.status(apiRes.status).json({ error: `ServiceNow ${apiRes.status}: ${text}` });
    }
    if ((apiRes.headers.get('content-type') || '').includes('text/html')) {
      return res.status(403).json({ error: 'ServiceNow returned HTML — instance may be hibernating or SSO is enforced.' });
    }

    res.json({ success: true, message: 'Connected successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── POST /deploy-fix ─────────────────────────────────────── */
router.post('/deploy-fix', async (req, res) => {
  try {
    const { url, username, password, targetTable, sysId, updateFields, skipSyntaxCheck } = req.body;

    if (!url || !username || !password || !targetTable || !sysId || !updateFields) {
      return res.status(400).json({ error: 'Missing required deployment parameters.' });
    }

    // Pre-deployment syntax validation (Warning only; let the target ServiceNow instance perform authoritative validation)
    if (!skipSyntaxCheck) {
      for (const key of Object.keys(updateFields)) {
        if (['script', 'script_true', 'script_false'].includes(key) && updateFields[key]) {
          try {
            new vm.Script(updateFields[key]);
          } catch (syntaxErr) {
            console.warn(`[VM VALIDATE WARNING] Syntax check failed for "${key}": ${syntaxErr.message}`);
            try {
              const fs = require('fs');
              const path = require('path');
              fs.writeFileSync(path.join(__dirname, '../failed_script.txt'), String(updateFields[key]), 'utf8');
            } catch (e) {
              console.error('Failed to write failed_script.txt:', e.message);
            }
          }
        }
      }
    }

    const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');
    let result;
    try {
      const apiRes = await fetch(`${url}/api/now/table/${targetTable}/${sysId}`, {
        method: 'PUT',
        headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(updateFields),
      });

      if ((apiRes.headers.get('content-type') || '').includes('text/html')) {
        return res.status(403).json({ error: 'ServiceNow returned HTML — instance may be hibernating or SSO is enforced. Check your VPN and credentials.' });
      }

      if (!apiRes.ok) {
        const errText = await apiRes.text();
        return res.status(apiRes.status).json({ error: `ServiceNow rejected the deployment (${apiRes.status}): ${errText.slice(0, 300)}` });
      }

      result = await apiRes.json();
    } catch (fetchErr) {
      return res.status(502).json({ error: `Unable to reach ServiceNow instance: ${fetchErr.message}. Check your VPN or firewall settings.` });
    }

    // Also patch matching sys_update_xml records so Update Set scans stay in sync
    try {
      const xmlRes = await fetch(`${url}/api/now/table/sys_update_xml?sysparm_query=name=${targetTable}_${sysId}`, {
        headers: { Authorization: `Basic ${basicAuth}`, Accept: 'application/json' },
      });
      if (xmlRes.ok) {
        const xmlData = await xmlRes.json();
        for (const record of (xmlData.result || [])) {
          let payload = record.payload;
          if (!payload) continue;
          let updated = false;
          for (const [key, value] of Object.entries(updateFields)) {
            if (payload.includes(`<${key}>`)) {
              payload = payload.replace(
                new RegExp(`<${key}>[\\s\\S]*?<\\/${key}>`),
                `<${key}><![CDATA[${value}]]></${key}>`
              );
              updated = true;
            }
          }
          if (updated) {
            await fetch(`${url}/api/now/table/sys_update_xml/${record.sys_id}`, {
              method: 'PUT',
              headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ payload }),
            });
          }
        }
      }
    } catch (e) {
      console.warn('[deploy-fix] Failed to patch sys_update_xml:', e.message);
    }

    res.json({ success: true, message: 'Fix deployed to ServiceNow!', result: result.result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── POST /version-history ────────────────────────────────── */
router.post('/version-history', async (req, res) => {
  try {
    const { url, username, password, targetTable, sysId } = req.body;

    if (!url || !username || !password || !targetTable || !sysId) {
      return res.status(400).json({ error: 'Missing required parameters for version history.' });
    }

    const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');
    // Sorted DESC so index 0 = newest = currently deployed version
    const snQuery = `name=${targetTable}_${sysId}^ORDERBYDESCsys_created_on`;
    const fields = 'sys_id,sys_created_on,sys_created_by,state,payload';

    const apiRes = await fetch(
      `${url}/api/now/table/sys_update_version?sysparm_query=${encodeURIComponent(snQuery)}&sysparm_fields=${fields}&sysparm_limit=50`,
      { headers: { Authorization: `Basic ${basicAuth}`, Accept: 'application/json' } }
    );

    if (!apiRes.ok) {
      const text = await apiRes.text();
      return res.status(apiRes.status).json({ error: `ServiceNow version history query failed (${apiRes.status}): ${text}` });
    }

    const data = await apiRes.json();

    // ServiceNow REST API often returns XML payload as HTML-entity-encoded text.
    // Decode entities first so extractXmlTag regexes can match < > properly.
    function decodeEntities(str) {
      if (!str) return '';
      return str
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'");
    }

    const versions = (data.result || []).map((record, idx) => {
      let author = '';
      if (record.sys_created_by) {
        author = typeof record.sys_created_by === 'object'
          ? (record.sys_created_by.display_value || record.sys_created_by.value)
          : record.sys_created_by;
      }

      // Decode HTML entities — the payload XML arrives entity-escaped in the JSON response
      const payload = decodeEntities(record.payload || '');

      // The payload is the full record-update XML; extract script fields directly from it.
      // Also try unwrapping a nested <payload> wrapper (present in some SN versions).
      const inner = extractXmlTag(payload, 'payload') || payload;

      const script     = extractXmlTag(inner, 'script')       || extractXmlTag(payload, 'script')       || '';
      const scriptTrue  = extractXmlTag(inner, 'script_true')  || extractXmlTag(payload, 'script_true')  || '';
      const scriptFalse = extractXmlTag(inner, 'script_false') || extractXmlTag(payload, 'script_false') || '';

      return {
        sysId:       record.sys_id,
        createdOn:   record.sys_created_on,
        createdBy:   author,
        state:       record.state,
        isCurrent:   idx === 0,     // index 0 in DESC-sorted list = currently deployed
        hasScript:   !!(script || scriptTrue || scriptFalse),
        script,
        scriptTrue,
        scriptFalse,
      };
    });

    res.json({ success: true, versions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── POST /sys-audit ──────────────────────────────────────── */
router.post('/sys-audit', async (req, res) => {
  try {
    const { url, username, password, tableName, sysId, limit = 50 } = req.body;

    if (!url || !username || !password) {
      return res.status(400).json({ error: 'Missing ServiceNow instance credentials.' });
    }

    const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');
    
    // Construct optimized query to prevent scanning the entire massive sys_audit table
    let snQuery = '';
    if (tableName && sysId) {
      snQuery = `tablename=${tableName}^documentkey=${sysId}`;
    } else if (tableName) {
      snQuery = `tablename=${tableName}`;
    } else if (sysId) {
      snQuery = `documentkey=${sysId}`;
    } else {
      // Default: fetch audit logs for the components we analyze
      snQuery = `tablenameINsys_script,sys_script_client,sys_ui_policy,sys_script_include`;
    }

    snQuery += '^ORDERBYDESCsys_created_on';
    const fields = 'sys_id,sys_created_on,sys_created_by,tablename,documentkey,fieldname,oldvalue,newvalue';

    const apiRes = await fetch(
      `${url}/api/now/table/sys_audit?sysparm_query=${encodeURIComponent(snQuery)}&sysparm_fields=${fields}&sysparm_limit=${limit}`,
      { headers: { Authorization: `Basic ${basicAuth}`, Accept: 'application/json' } }
    );

    if (!apiRes.ok) {
      const text = await apiRes.text();
      return res.status(apiRes.status).json({ error: `ServiceNow sys_audit query failed (${apiRes.status}): ${text}` });
    }

    const data = await apiRes.json();
    const logs = (data.result || []).map(record => ({
      sysId: record.sys_id,
      createdOn: record.sys_created_on,
      createdBy: record.sys_created_by,
      tableName: record.tablename,
      documentKey: record.documentkey,
      fieldName: record.fieldname,
      oldValue: record.oldvalue,
      newValue: record.newvalue,
    }));

    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ── POST /scan-xml ───────────────────────────────────────── */
router.post('/scan-xml', async (req, res, next) => {
  try {
    const { xml, preferences } = req.body;
    if (!xml) return res.status(400).json({ error: 'XML content is required.' });

    // Extract and normalise sys_update_xml blocks
    const updateBlocks = [];
    const blockRe = /<sys_update_xml[\s\S]*?>([\s\S]*?)<\/sys_update_xml>/g;
    let m;
    while ((m = blockRe.exec(xml)) !== null) {
      let block = m[1];
      // Unwrap outer CDATA on the payload tag
      block = block.replace(
        /<payload>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/payload>/g,
        (_, inner) => `<payload>${inner}</payload>`
      );
      updateBlocks.push({
        name: extractXmlTag(block, 'name') || '',
        payload: extractXmlTag(block, 'payload') || '',
      });
    }

    const { businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, flows, workflows, dataPolicies, uiActions, transformMaps } = parseXmlUpdates(updateBlocks);

    const prefs = preferences || {
      flagSyncCalls: true,
      flagDomAccess: true,
      flagN1Queries: true,
      flagHardcodedSysIds: true,
    };

    const { conflicts, brByTable, upByTable, csByTable } = analyzeComponents(
      businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, prefs
    );

    res.json({
      success: true,
      hasNoCustomizations: false, // XML upload is always customer code
      stats: {
        businessRules: businessRules.length,
        uiPolicies: uiPolicies.length,
        clientScripts: clientScripts.length,
        scriptIncludes: scriptIncludes.length,
        flows: flows.length,
        workflows: workflows.length,
        dataPolicies: dataPolicies.length,
        uiActions: uiActions.length,
        transformMaps: transformMaps.length
      },
      conflicts,
      // Flat arrays for component lookup
      businessRules,
      clientScripts,
      uiPolicies,
      scriptIncludes,
      uiPolicyActions,
      flows,
      workflows,
      dataPolicies,
      uiActions,
      transformMaps,
      // Grouped by table for Impact Radius
      brByTable,
      upByTable,
      csByTable,
    });
  } catch (err) {
    next(err);
  }
});

/* ── POST /ai-probe ───────────────────────────────────────── */
router.post('/ai-probe', async (req, res, next) => {
  try {
    const { table, businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, flows, workflows, dataPolicies, uiActions, transformMaps } = req.body;
    if (!table) return res.status(400).json({ error: 'Table name is required.' });

    // Run static engine first
    const prefs = {
      flagSyncCalls: true,
      flagDomAccess: true,
      flagN1Queries: true,
      flagHardcodedSysIds: true,
    };
    const { conflicts: staticConflicts } = analyzeComponents(
      businessRules || [],
      uiPolicies || [],
      clientScripts || [],
      scriptIncludes || [],
      uiPolicyActions || [],
      prefs
    );

    const context = { table, businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions, flows, workflows, dataPolicies, uiActions, transformMaps };
    const prompt = buildAnalysisPrompt(table, context, staticConflicts);

    const rawText = await callGeminiWithFallback(prompt);
    const parsed = safeJsonParse(rawText);

    const semanticConflicts = (parsed.conflicts || []).map(c => {
      const devStr = c.devDetail || (typeof c.description === 'object' ? c.description?.dev : c.description) || '';
      const plainStr = c.impact || (typeof c.description === 'object' ? c.description?.plain : '') || '';
      const items = c.involvedComponents || c.items || [];
      return {
        ...c,
        table: c.table || table,
        items,
        isAiGenerated: true,
        source: 'AI Probe',
        description: {
          dev: devStr,
          plain: plainStr
        }
      };
    });

    // Merge: static findings + AI semantic findings, re-sort
    const allConflicts = [
      ...staticConflicts,
      ...semanticConflicts,
    ].sort((a, b) => (b.severityScore || 0) - (a.severityScore || 0));

    res.json({
      success: true,
      data: {
        ...parsed,
        conflicts: allConflicts,
        staticConflictCount: staticConflicts.length,
        semanticConflictCount: (parsed.conflicts || []).length,
      },
    });
  } catch (err) {
    if (err.message === 'API_KEY_INVALID') {
      return res.status(401).json({ error: 'API_KEY_INVALID' });
    }
    next(err);
  }
});

/* ─────────────────────────────────────────────────────────────
   RULE-BASED DETERMINISTIC AUTO-FIX ENGINE
   Allows instant, token-free, rate-limit-proof conflict remediation
───────────────────────────────────────────────────────────── */

function applyRuleBasedFix(script, conflictType, componentType) {
  if (!script) return script;
  let fixedScript = script;
  console.log("this is rule based fix");
  const type = String(conflictType || '').toLowerCase();

  // 1. Infinite Loop Risk / Recursive update
  if (type.includes('infinite') || type.includes('recursive') || type.includes('loop') || type.includes('br-recursive-update')) {
    fixedScript = fixedScript.replace(
      /(\bcurrent\s*\.\s*update\s*\(\s*\);?)/g,
      '/* $1 - Removed by SnowCMS auto-fix to prevent infinite loops */'
    );
  }

  // 2. Stray Debug Logging
  if (type.includes('debug') || type.includes('log') || type.includes('br-debug-logs') || type.includes('cs-debug-logs')) {
    fixedScript = fixedScript.replace(
      /(\bconsole\.log\s*\(.*?\);?)/g,
      '// $1'
    ).replace(
      /(\bgs\.(log|info|print|warn|debug|error)\s*\(.*?\);?)/g,
      '// $1'
    ).replace(
      /(\bjslog\s*\(.*?\);?)/g,
      '// $1'
    );
  }

  // 3. Hardcoded sys_id
  if (type.includes('sysid') || type.includes('sys_id') || type.includes('hardcoded')) {
    const sysIdRegex = /['"]([0-9a-fA-F]{32})['"]/g;
    if (componentType === 'sys_script' || componentType === 'sys_script_include' || componentType === 'Business Rule' || componentType === 'Script Include') {
      fixedScript = fixedScript.replace(sysIdRegex, (match, sysId) => {
        return `gs.getProperty('snowcms.sys_id.${sysId}', '${sysId}')`;
      });
    } else {
      fixedScript = fixedScript.replace(sysIdRegex, (match, sysId) => {
        return `/* Hardcoded sys_id */ '${sysId}'`;
      });
    }
  }

  // 4. Hardcoded Instance URL
  if (type.includes('url') || type.includes('instance')) {
    const urlRegex = /https?:\/\/[\w-]+\.service-now\.com/g;
    if (componentType === 'sys_script' || componentType === 'sys_script_include' || componentType === 'Business Rule' || componentType === 'Script Include') {
      fixedScript = fixedScript.replace(urlRegex, `gs.getProperty('glide.servlet.uri')`);
    } else {
      fixedScript = fixedScript.replace(urlRegex, `window.location.origin`);
    }
  }

  // 5. Missing setLimit(1)
  if (type.includes('setlimit') || type.includes('limit')) {
    const grVars = [];
    const grRegex = /(?:var|let|const)\s+(\w+)\s*=\s*new\s+GlideRecord/g;
    let match;
    while ((match = grRegex.exec(fixedScript)) !== null) {
      grVars.push(match[1]);
    }

    grVars.forEach(v => {
      if (!fixedScript.includes(`${v}.setLimit`)) {
        const queryRegex = new RegExp(`(\\b${v}\\.query\\s*\\(\\s*\\);?)`, 'g');
        fixedScript = fixedScript.replace(queryRegex, `${v}.setLimit(1);\n  $1`);
      }
    });
  }

  // 6. Eval Statement Usage
  if (type.includes('eval')) {
    fixedScript = fixedScript.replace(
      /(\beval\s*\(.*?\);?)/g,
      '/* $1 - Blocked by SnowCMS Auto-Fix for security */'
    );
  }

  // 7. Client-side GlideRecord / Sync GlideRecord Query
  if (type.includes('gliderecord') || type.includes('cs-gliderecord') || type.includes('cs-sync-gliderecord')) {
    const grVarsClient = [];
    const grRegexClient = /(?:var|let|const)\s+(\w+)\s*=\s*new\s+GlideRecord/g;
    let mClient;
    while ((mClient = grRegexClient.exec(fixedScript)) !== null) {
      grVarsClient.push(mClient[1]);
    }
    grVarsClient.forEach(v => {
      const queryRegex = new RegExp(`\\b${v}\\.query\\s*\\(\\s*\\);?`, 'g');
      fixedScript = fixedScript.replace(queryRegex, `${v}.query(function(${v}Response) {\n    // TODO: Handle query response asynchronously here\n  });`);
    });
  }

  // 8. Client-side Sync getReference
  if (type.includes('getreference') || type.includes('cs-sync-getreference')) {
    fixedScript = fixedScript.replace(
      /g_form\.getReference\s*\(\s*(['"]\w+['"])\s*\);?/g,
      'g_form.getReference($1, function(refRecord) {\n    // TODO: Handle reference record asynchronously here\n  });'
    );
  }

  // 9. N+1 Queries
  if (type.includes('n1') || type.includes('n+1') || type.includes('n-1') || type.includes('n+1 query')) {
    fixedScript = `/* \n * SNOWCMS AUTO-FIX WARNING: N+1 Query detected.\n * Please refactor this loop to query outside the loop:\n *   var keys = []; // collect keys in loop\n *   var gr = new GlideRecord('table');\n *   gr.addQuery('sys_id', 'IN', keys.join(','));\n *   gr.query();\n */\n` + fixedScript;
  }

  return fixedScript;
}

/* ── POST /ai-fix ─────────────────────────────────────────── */
router.post('/ai-fix', async (req, res, next) => {
  try {
    const { table, businessRules, uiPolicies, clientScripts, scriptIncludes, conflictContext } = req.body;
    if (!table) return res.status(400).json({ error: 'Table name is required.' });

    let itemsToFix = [];
    let conflictType = 'General Optimization';

    if (conflictContext) {
      conflictType = conflictContext.conflictType || conflictContext.type || 'General Optimization';
      itemsToFix = conflictContext.involvedItems || conflictContext.involvedComponents || conflictContext.items || [];
    } else {
      // Optimize everything passed
      itemsToFix = [
        ...(businessRules || []).map(r => ({ ...r, table: 'sys_script' })),
        ...(uiPolicies || []).map(p => ({ ...p, table: 'sys_ui_policy', script: p.script_true || p.script })),
        ...(clientScripts || []).map(s => ({ ...s, table: 'sys_script_client' })),
        ...(scriptIncludes || []).map(si => ({ ...si, table: 'sys_script_include' }))
      ];
    }

    const refactoredItems = [];
    const explanations = [];

    itemsToFix.forEach(item => {
      let origScript = item.script || item.newScript || item.script_true || '';
      let sysId = item.sys_id || item.id;
      let name = item.name || 'Component';
      let itemTable = item.table || 'sys_script';

      if (!sysId) return;

      if (!origScript) {
        if (itemTable === 'sys_script' && businessRules) {
          const matched = businessRules.find(r => r.sys_id === sysId);
          if (matched) origScript = matched.script;
        } else if (itemTable === 'sys_script_client' && clientScripts) {
          const matched = clientScripts.find(s => s.sys_id === sysId);
          if (matched) origScript = matched.script;
        } else if (itemTable === 'sys_ui_policy' && uiPolicies) {
          const matched = uiPolicies.find(p => p.sys_id === sysId);
          if (matched) origScript = matched.script_true || matched.script;
        } else if (itemTable === 'sys_script_include' && scriptIncludes) {
          const matched = scriptIncludes.find(si => si.sys_id === sysId);
          if (matched) origScript = matched.script;
        }
      }

      const fixedScript = applyRuleBasedFix(origScript, conflictType, itemTable);

      refactoredItems.push({
        name,
        sys_id: sysId,
        table: itemTable,
        newScript: fixedScript
      });

      explanations.push(`Auto-fixed "${name}" to resolve ${conflictType}.`);
    });

    res.json({
      success: true,
      data: {
        explanation: explanations.join(' '),
        refactoredItems
      }
    });
  } catch (err) {
    next(err);
  }
});

/* ── POST /ai-fix-stream ─────────────────────────────────────────── */
router.post('/ai-fix-stream', async (req, res, next) => {
  try {
    const { table, businessRules, uiPolicies, clientScripts, scriptIncludes, conflictContext, provider = 'gemini' } = req.body;
    if (!table) return res.status(400).json({ error: 'Table name is required.' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (data) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    let itemsToFix = [];
    let conflictType = 'General Optimization';

    if (conflictContext) {
      conflictType = conflictContext.conflictType || conflictContext.type || 'General Optimization';
      itemsToFix = conflictContext.involvedItems || conflictContext.involvedComponents || conflictContext.items || [];
    } else {
      itemsToFix = [
        ...(businessRules || []).map(r => ({ ...r, table: 'sys_script' })),
        ...(uiPolicies || []).map(p => ({ ...p, table: 'sys_ui_policy', script: p.script_true || p.script })),
        ...(clientScripts || []).map(s => ({ ...s, table: 'sys_script_client' })),
        ...(scriptIncludes || []).map(si => ({ ...si, table: 'sys_script_include' }))
      ];
    }

    const aiService = new AIService(provider);

    sendEvent({ type: 'explanation', chunk: `Analyzing ${itemsToFix.length} components for ${conflictType}...\n\n` });

    for (const item of itemsToFix) {
      let origScript = item.script || item.newScript || item.script_true || '';
      let sysId = item.sys_id || item.id;
      let name = item.name || 'Component';
      let itemTable = item.table || 'sys_script';

      if (!sysId) continue;

      if (!origScript) {
        if (itemTable === 'sys_script' && businessRules) {
          const matched = businessRules.find(r => r.sys_id === sysId);
          if (matched) origScript = matched.script;
        } else if (itemTable === 'sys_script_client' && clientScripts) {
          const matched = clientScripts.find(s => s.sys_id === sysId);
          if (matched) origScript = matched.script;
        } else if (itemTable === 'sys_ui_policy' && uiPolicies) {
          const matched = uiPolicies.find(p => p.sys_id === sysId);
          if (matched) origScript = matched.script_true || matched.script;
        } else if (itemTable === 'sys_script_include' && scriptIncludes) {
          const matched = scriptIncludes.find(si => si.sys_id === sysId);
          if (matched) origScript = matched.script;
        }
      }

      if (!origScript) {
        origScript = '';
      }

      sendEvent({ type: 'start_script', sys_id: sysId, name, table: itemTable });

      const prompt = `You are a ServiceNow script refactoring assistant.
Your task is to refactor the following ServiceNow script (Table/Type: ${itemTable}) to fix the detected conflict/anti-pattern: "${conflictType}".

INSTRUCTIONS:
1. Return the COMPLETE, fully-modified script. Do NOT return just code fragments, snippets, or explanations. The output must be the complete, ready-to-run script preserving the original wrapper functions, variables, and overall structure.
2. Only modify the specific lines necessary to fix the conflict ("${conflictType}"). Do NOT rewrite or remove other functional parts of the script.
3. If the input script is empty or whitespace-only, return an empty string.
4. Do NOT output any placeholder, hypothetical, dummy, or example JavaScript. Only use the code, tables, fields, and variables present in the input script.
5. Return ONLY the raw JavaScript code. Do NOT wrap it in markdown block quotes (such as \`\`\`javascript) and do NOT provide any introductory or conversational text.

ORIGINAL SCRIPT:
${origScript}`;

      console.log(" Prompt 2:", prompt);

      let fullCode = '';
      try {
        const stream = aiService.generateStream(prompt);
        for await (const chunk of stream) {
          fullCode += chunk;
          sendEvent({ type: 'script_chunk', sys_id: sysId, chunk });
        }
      } catch (err) {
        // Fallback to rule-based if AI fails (e.g. rate limit)
        const fixedScript = applyRuleBasedFix(origScript, conflictType, itemTable) || '';
        sendEvent({ type: 'script_chunk', sys_id: sysId, chunk: fixedScript });
        fullCode = fixedScript;
      }

      // Cleanup formatting if AI wrapped in markdown or returned conversational text
      fullCode = extractJSCode(fullCode);

      sendEvent({ type: 'end_script', sys_id: sysId, fullCode });
    }

    sendEvent({ type: 'done' });
    res.end();
  } catch (err) {
    console.error(err);
    res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
    res.end();
  }
});

/* ── POST /ai-fix-bulk ────────────────────────────────────── */
router.post('/ai-fix-bulk', async (req, res, next) => {
  try {
    const { businessRules, uiPolicies, clientScripts, scriptIncludes, conflicts } = req.body;

    if (!conflicts || conflicts.length === 0) {
      return res.json({
        success: true,
        data: {
          explanation: 'No active conflicts selected for bulk remediation.',
          refactoredItems: []
        }
      });
    }

    const refactoredItems = [];
    const explanations = [];

    conflicts.forEach(c => {
      const conflictType = c.type || c.category || 'General Optimization';
      const items = c.items || c.involvedComponents || [];

      items.forEach(item => {
        const sysId = item.sys_id || item.id;
        if (!sysId) return;

        let origScript = '';
        let origName = item.name || 'Component';
        let origTable = item.table || 'sys_script';

        if (businessRules && businessRules.find(x => x.sys_id === sysId)) {
          const r = businessRules.find(x => x.sys_id === sysId);
          origScript = r.script || '';
          origName = r.name;
          origTable = 'sys_script';
        } else if (uiPolicies && uiPolicies.find(x => x.sys_id === sysId)) {
          const p = uiPolicies.find(x => x.sys_id === sysId);
          origScript = p.script_true || p.script || '';
          origName = p.short_description || p.name;
          origTable = 'sys_ui_policy';
        } else if (clientScripts && clientScripts.find(x => x.sys_id === sysId)) {
          const s = clientScripts.find(x => x.sys_id === sysId);
          origScript = s.script || '';
          origName = s.name;
          origTable = 'sys_script_client';
        } else if (scriptIncludes && scriptIncludes.find(x => x.sys_id === sysId)) {
          const si = scriptIncludes.find(x => x.sys_id === sysId);
          origScript = si.script || '';
          origName = si.name;
          origTable = 'sys_script_include';
        }

        const fixedScript = applyRuleBasedFix(origScript, conflictType, origTable);

        const existingIdx = refactoredItems.findIndex(x => x.sys_id === sysId);
        if (existingIdx !== -1) {
          refactoredItems[existingIdx].newScript = applyRuleBasedFix(refactoredItems[existingIdx].newScript, conflictType, origTable);
        } else {
          refactoredItems.push({
            sys_id: sysId,
            name: origName,
            table: origTable,
            newScript: fixedScript
          });
          explanations.push(`Auto-fixed "${origName}" to resolve ${conflictType}.`);
        }
      });
    });

    res.json({
      success: true,
      data: {
        explanation: explanations.join('\n'),
        refactoredItems
      }
    });
  } catch (err) {
    next(err);
  }
});

/* ── POST /ai-chat ────────────────────────────────────────── */
router.post('/ai-chat', async (req, res, next) => {
  try {
    const { messages, conflictContext } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Messages history array is required.' });
    }

    const contextPayload = conflictContext
      ? JSON.stringify(conflictContext, null, 2)
      : 'No active conflict context selected.';

    const chatLog = messages.map(m => `${m.role.toUpperCase()}: ${m.content}`).join('\n');

    const prompt = `
You are SNOW Copilot, an expert ServiceNow Architect and AI developer assistant.
The user is asking about a code conflict or rule violation in their ServiceNow workspace.

ACTIVE CONFLICT / SCRIPT CONTEXT:
${contextPayload}

CONVERSATION HISTORY:
${chatLog}

INSTRUCTIONS:
1. Provide a helpful, concise response to the user's latest message.
2. If suggesting code changes, ensure you explicitly state to NOT modify or hurt any Out-Of-The-Box (OOB) ServiceNow code (i.e., baseline platform features, native system scripts, and standard Glide API behaviors).
3. Do NOT display or include any OOB code in your suggested code blocks. Return ONLY the custom logic snippets.
4. Keep your response short and format it in Markdown.
4. When providing script optimisations, include complete drop-in JavaScript snippets inside markdown code blocks.
5. Explain the WHY behind async optimisations, security remediations, and best-practice recommendations.
6. Reference specific ServiceNow APIs (GlideRecord, GlideAjax, g_form, gs.getProperty, etc.) in your answers.

Return ONLY this JSON object, nothing else:
{ "reply": "Your markdown-formatted response here." }
`;

    const rawText = await callGeminiWithFallback(prompt);
    const parsed = safeJsonParse(rawText);
    res.json({ success: true, reply: parsed.reply });
  } catch (err) {
    if (err.message === 'API_KEY_INVALID') return res.status(401).json({ error: 'API_KEY_INVALID' });
    next(err);
  }
});

/* ── POST /ai-agent-resolve ───────────────────────────────── */
router.post('/ai-agent-resolve', async (req, res, next) => {
  try {
    const { table, conflictContext, businessRules, scriptIncludes, uiPolicies, clientScripts, provider = 'gemini' } = req.body;
    if (!conflictContext) return res.status(400).json({ error: 'conflictContext is required.' });

    const jobId = crypto.randomUUID();

    // Enqueue resolution job on Firestore-backed queue
    await queueService.enqueueJob(jobId, {
      table,
      conflictContext,
      businessRules,
      scriptIncludes,
      uiPolicies,
      clientScripts,
      provider
    });

    console.log(`[analysis] Enqueued conflict resolution job in Firestore: ${jobId}`);
    res.json({ success: true, jobId });
  } catch (err) {
    console.error('[analysis] POST /ai-agent-resolve error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ── GET /job/:jobId/stream ───────────────────────────────── */
router.get('/job/:jobId/stream', async (req, res, next) => {
  const { jobId } = req.params;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (data) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  let isClosed = false;
  let sentCount = 0;
  let unsubscribeSnapshot = () => { };

  req.on('close', () => {
    isClosed = true;
    unsubscribeSnapshot();
  });

  if (!db) {
    // In-memory subscription fallback
    unsubscribeSnapshot = queueService.subscribeToJobInMemory(jobId, (jobData) => {
      if (isClosed) return;
      const transcript = jobData.transcript || [];

      // Send new log entries
      if (transcript.length > sentCount) {
        for (let i = sentCount; i < transcript.length; i++) {
          if (!isClosed) sendEvent(transcript[i]);
        }
        sentCount = transcript.length;
      }

      // Check if job completed or failed
      if (jobData.status === 'completed') {
        if (!isClosed) {
          sendEvent({ type: 'done', result: jobData.result });
          res.end();
        }
        unsubscribeSnapshot();
      } else if (jobData.status === 'failed') {
        if (!isClosed) {
          sendEvent({ type: 'error', message: jobData.error || 'Agent execution failed' });
          res.end();
        }
        unsubscribeSnapshot();
      }
    });
    return;
  }

  try {
    // Listen to Firestore document updates real-time
    unsubscribeSnapshot = db.collection('remediations').doc(jobId).onSnapshot((doc) => {
      if (isClosed) return;
      if (!doc.exists) {
        sendEvent({ type: 'error', message: 'Job not found in database.' });
        res.end();
        unsubscribeSnapshot();
        return;
      }

      const jobData = doc.data();
      const transcript = jobData.transcript || [];

      // Send new log entries
      if (transcript.length > sentCount) {
        for (let i = sentCount; i < transcript.length; i++) {
          if (!isClosed) sendEvent(transcript[i]);
        }
        sentCount = transcript.length;
      }

      // Check if job completed or failed
      if (jobData.status === 'completed') {
        if (!isClosed) {
          sendEvent({ type: 'done', result: jobData.result });
          res.end();
        }
        unsubscribeSnapshot();
      } else if (jobData.status === 'failed') {
        if (!isClosed) {
          sendEvent({ type: 'error', message: jobData.error || 'Agent execution failed' });
          res.end();
        }
        unsubscribeSnapshot();
      }
    }, (err) => {
      console.error('[analysis] Firestore SSE snapshot listener error:', err.message);
      if (!isClosed) {
        sendEvent({ type: 'error', message: err.message });
        res.end();
      }
      unsubscribeSnapshot();
    });

  } catch (err) {
    console.error('[analysis] Stream subscribe error:', err);
    if (!isClosed) {
      sendEvent({ type: 'error', message: err.message });
      res.end();
    }
    unsubscribeSnapshot();
  }
});

/* ── GET /job/:jobId ──────────────────────────────────────── */
router.get('/job/:jobId', async (req, res, next) => {
  try {
    const { jobId } = req.params;
    let jobData = null;

    if (db) {
      const doc = await db.collection('remediations').doc(jobId).get();
      if (doc.exists) {
        jobData = doc.data();
      }
    }

    if (!jobData) {
      return res.status(404).json({ error: 'Job not found.' });
    }

    res.json({
      success: true,
      jobId: jobData.jobId,
      status: jobData.status,
      result: jobData.result || null,
      error: jobData.error || null,
      transcript: jobData.transcript || []
    });
  } catch (err) {
    next(err);
  }
});

/* ── POST /clear-cache ────────────────────────────────────── */
router.post('/clear-cache', async (req, res, next) => {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      fs.unlinkSync(CACHE_FILE);
      res.json({ success: true, message: 'Cache cleared.' });
    } else {
      res.json({ success: true, message: 'Cache was already empty.' });
    }
  } catch (err) {
    next(err);
  }
});

/* ── POST /atf-generate ───────────────────────────────────── */
router.post('/atf-generate', async (req, res, next) => {
  try {
    const { script, type, name, contextPayload } = req.body;

    const prompt = `
You are an expert ServiceNow Automated Test Framework (ATF) developer.
The user wants to generate an ATF Test for the following ${type} named "${name}".

SCRIPT CONTEXT:
${script}

ADDITIONAL CONTEXT:
${contextPayload || 'None'}

Generate a complete suite of ATF Test Steps that would validate the logic in this script.

Return ONLY this JSON object:
{
  "explanation": "Brief explanation of the test coverage.",
  "testName": "Suggested name for the ATF Test",
  "steps": [
    {
      "order": 1,
      "stepConfig": "Record Insert | Record Query | Form Open | Field State Validation | etc",
      "description": "What this step does and what inputs/assertions it needs."
    }
  ],
  "xmlPayload": "Provide a complete XML payload that represents the sys_atf_test and sys_atf_step records, so it can be imported as an Update Set. Ensure XML is properly escaped."
}
`;
    const aiService = new AIService(req.body.provider || 'gemini');
    const rawText = await aiService.generateText(prompt);
    const parsed = safeJsonParse(rawText);
    res.json({ success: true, data: parsed });
  } catch (err) {
    if (err.message === 'API_KEY_INVALID') return res.status(401).json({ error: 'API_KEY_INVALID' });
    next(err);
  }
});

/* ── POST /atf-run ────────────────────────────────────────── */
/**
 * Imports an AI-generated ATF test into a live ServiceNow instance and
 * executes it via the ATF REST API. Falls back gracefully if ATF API is
 * unavailable (PDI, restricted scope, etc.).
 */
router.post('/atf-run', async (req, res, next) => {
  try {
    const { url, username, password, xmlPayload, testName, testSysId } = req.body;

    if (!url || !username || !password) {
      return res.status(400).json({ error: 'Instance credentials required.' });
    }
    if (!xmlPayload) {
      return res.status(400).json({ error: 'xmlPayload is required.' });
    }

    const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');
    const headers = {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    // ── Step 1: Create the ATF test record ──────────────────────────
    // We use a simplified approach: create a sys_atf_test record directly
    // rather than importing via Update Set (simpler, no XML parse needed).
    const testCreateRes = await fetch(`${url}/api/now/table/sys_atf_test`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: testName || 'Pipeline Sim ATF Test',
        description: 'Auto-generated ATF test by ServiceNow Instance Scan Engine.',
        active: true,
      }),
    });

    if (!testCreateRes.ok) {
      const txt = await testCreateRes.text();
      // ATF table may be unavailable (non-developer PDI, etc.)
      return res.status(testCreateRes.status).json({
        error: `ATF test creation failed (${testCreateRes.status}): ${txt.slice(0, 200)}`,
        code: 'ATF_UNAVAILABLE',
      });
    }

    const testRecord = await testCreateRes.json();
    const createdTestSysId = testRecord.result?.sys_id;
    if (!createdTestSysId) {
      return res.status(500).json({ error: 'Could not get sys_id of created ATF test.', code: 'ATF_NO_SYSID' });
    }

    // ── Step 2: Create a minimal set of ATF step records ────────────
    // Parse the steps array from the xmlPayload shape that /atf-generate returns.
    // xmlPayload here is actually the JSON steps from the AI response.
    let steps = [];
    try {
      steps = JSON.parse(xmlPayload); // we'll pass steps as JSON from frontend
    } catch (_) {
      steps = [];
    }

    const stepCreatePromises = steps.slice(0, 10).map((step, idx) =>
      fetch(`${url}/api/now/table/sys_atf_step`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          test: createdTestSysId,
          order: (idx + 1) * 100,
          step_config: step.stepConfig || 'Record Insert',
          inputs: JSON.stringify({ description: step.description || '' }),
        }),
      }).catch(() => null) // don't fail if individual step creation fails
    );

    await Promise.all(stepCreatePromises);

    // ── Step 3: Trigger test execution ───────────────────────────────
    // Strategy A: Create a sys_atf_test_runner record — the correct
    // programmatic trigger on PDI instances (Washington DC+).
    // Strategy B: Fall back to the v2 testrunner REST endpoint.
    // The test record is NEVER deleted so "Open in Instance" always works.

    let resultSysId = null;
    let runnerCode = null;

    // Strategy A ──────────────────────────────────────────────────────
    const runnerCreateRes = await fetch(`${url}/api/now/table/sys_atf_test_runner`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        test: createdTestSysId,
        status: 'pending',
      }),
    }).catch(() => null);

    if (runnerCreateRes?.ok) {
      const runnerData = await runnerCreateRes.json().catch(() => ({}));
      const runnerSysId = runnerData.result?.sys_id;

      if (runnerSysId) {
        // Poll sys_atf_test_runner until it completes (max 30s)
        const RUNNER_POLL_MAX = 15;
        for (let i = 0; i < RUNNER_POLL_MAX; i++) {
          await new Promise(r => setTimeout(r, 2000));
          const pollRes = await fetch(
            `${url}/api/now/table/sys_atf_test_runner/${runnerSysId}?sysparm_fields=status,test_result`,
            { headers }
          ).catch(() => null);
          if (!pollRes?.ok) break;
          const pollData = await pollRes.json().catch(() => ({}));
          const st = pollData.result?.status;
          if (st === 'complete' || st === 'failed' || st === 'error') {
            resultSysId = pollData.result?.test_result?.value || pollData.result?.test_result;
            runnerCode = 'RUNNER_A';
            break;
          }
        }
      }
    }

    // Strategy B ──────────────────────────────────────────────────────
    if (!resultSysId) {
      const runRes = await fetch(`${url}/api/now/atf/testrunner/run`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ test_sys_id: createdTestSysId }),
      }).catch(() => null);

      if (runRes?.ok) {
        const runData = await runRes.json().catch(() => ({}));
        resultSysId = runData.result?.id || runData.result?.sys_id;
        runnerCode = 'RUNNER_B';
      }
    }

    // ── If no runner worked, return "ready on instance" ───────────────
    if (!resultSysId) {
      return res.json({
        success: true,
        executed: false,
        testSysId: createdTestSysId,
        instanceUrl: url,
        message: 'ATF test created on instance. ATF runner API not available — open the test in ServiceNow to run it manually.',
        code: 'ATF_RUN_UNAVAILABLE',
      });
    }

    // ── Step 4: Poll sys_atf_result for final outcome ─────────────────
    const POLL_MAX = 10;
    let finalStatus = 'unknown';
    let resultRecord = null;

    for (let i = 0; i < POLL_MAX; i++) {
      await new Promise(r => setTimeout(r, 2000));
      const pollRes = await fetch(
        `${url}/api/now/table/sys_atf_result/${resultSysId}?sysparm_fields=status,output,duration,sys_id`,
        { headers }
      ).catch(() => null);
      if (!pollRes?.ok) break;
      const pollData = await pollRes.json().catch(() => ({}));
      const status = pollData.result?.status;
      if (status === 'success' || status === 'pass' || status === 'fail' || status === 'error') {
        finalStatus = (status === 'success' || status === 'pass') ? 'pass' : 'fail';
        resultRecord = pollData.result;
        break;
      }
    }

    // ── Step 5: Fetch step-level results ─────────────────────────────
    let stepResults = [];
    try {
      const stepRes = await fetch(
        `${url}/api/now/table/sys_atf_step_result?sysparm_query=result=${resultSysId}&sysparm_fields=step,status,output,order`,
        { headers }
      );
      if (stepRes.ok) {
        const stepData = await stepRes.json();
        stepResults = (stepData.result || []).sort((a, b) => (parseInt(a.order) || 0) - (parseInt(b.order) || 0));
      }
    } catch (_) { }

    // NOTE: We intentionally do NOT delete the test record.
    // Keeping it on the instance lets users open and re-run it from the ATF UI.

    res.json({
      success: true,
      executed: true,
      testSysId: createdTestSysId,
      instanceUrl: url,
      runnerCode,
      status: finalStatus === 'unknown' ? 'timeout' : finalStatus,
      duration: resultRecord?.duration || null,
      output: resultRecord?.output || null,
      stepResults,
    });

  } catch (err) {
    if (err.message === 'API_KEY_INVALID') return res.status(401).json({ error: 'API_KEY_INVALID' });
    next(err);
  }
});

/* ── POST /security-scan ──────────────────────────────────── */
router.post('/security-scan', async (req, res, next) => {
  try {
    const { table, components } = req.body;

    const prompt = `
You are a strict ServiceNow Security Auditor.
Review the following scripts on table "${table}" for security vulnerabilities and best-practice violations.
Focus heavily on:
1. Missing ACL checks (e.g. GlideRecord without canRead/canWrite before access).
2. DOM Manipulation (document.getElementById, jQuery, etc) in Client Scripts.
3. Hardcoded credentials, tokens, or emails.
4. Client-callable Script Includes without proper role verification.

COMPONENTS:
${JSON.stringify(components, null, 2)}

Return ONLY this JSON object:
{
  "summary": "High-level summary of the security posture.",
  "vulnerabilities": [
    {
      "componentName": "Name of component",
      "type": "Type of vulnerability (e.g. Broken Access Control, DOM Manipulation)",
      "severity": "High | Medium | Low",
      "description": "Detailed explanation of the risk.",
      "remediation": "How to fix it using ServiceNow APIs."
    }
  ]
}
`;
    const rawText = await callGeminiWithFallback(prompt);
    const parsed = safeJsonParse(rawText);
    res.json({ success: true, data: parsed });
  } catch (err) {
    if (err.message === 'API_KEY_INVALID') return res.status(401).json({ error: 'API_KEY_INVALID' });
    next(err);
  }
});

/* ── POST /webhook-receive ────────────────────────────────── */
router.post('/webhook-receive', async (req, res, next) => {
  try {
    const payload = req.body;
    console.log('[Webhook Received from ServiceNow]', payload);

    // Broadcast to all connected clients, pruning dead ones
    for (const client of sseClients) {
      try {
        client.write(`data: ${JSON.stringify({ type: 'snow_update', payload })}\n\n`);
      } catch (writeErr) {
        // Client connection is dead; remove it from the set
        sseClients.delete(client);
      }
    }

    res.json({ success: true, message: "Webhook payload broadcasted via SSE." });
  } catch (err) {
    next(err);
  }
});

/* ────────── Integrations: POST /scan-script ────────── */
// For ServiceNow Business Rule hook
router.post('/scan-script', async (req, res, next) => {
  try {
    const { table, sys_id, payload } = req.body;
    if (!payload) return res.status(400).json({ error: 'Payload missing' });

    // AST-based detection to avoid false positives from comments
    const alerts = [];
    const ast = getAST(payload);
    if (ast) {
      walk.simple(ast, {
        CallExpression(node) {
          if (node.callee.type === 'MemberExpression' &&
            node.callee.object.name === 'current' &&
            node.callee.property.name === 'update' &&
            node.arguments.length === 0) {
            alerts.push({
              severity: 'high',
              rule: 'Infinite Loop Risk',
              description: 'current.update() used in a before Business Rule.'
            });
          }
          if (node.callee.type === 'Identifier' && node.callee.name === 'eval') {
            alerts.push({
              severity: 'high',
              rule: 'Security Risk',
              description: 'Dangerous eval() usage detected.'
            });
          }
        }
      });
    } else {
      // Fallback to regex only when AST parse fails (e.g. non-JS payload)
      if (/\bcurrent\.update\(\)/.test(payload)) {
        alerts.push({ severity: 'high', rule: 'Infinite Loop Risk', description: 'current.update() used in a before Business Rule.' });
      }
      if (/\beval\(/.test(payload)) {
        alerts.push({ severity: 'high', rule: 'Security Risk', description: 'Dangerous eval() usage detected.' });
      }
    }

    res.json({ success: true, alerts });
  } catch (err) {
    next(err);
  }
});

/* ────────── Integrations: POST /scan-update-set ────────── */
// For CI/CD Jenkins/cURL pipelines — accepts raw Update Set XML in the request body
router.post('/scan-update-set', async (req, res, next) => {
  try {
    const xml = typeof req.body === 'string' ? req.body : (req.body?.xml || '');
    if (!xml) return res.status(400).json({ error: 'XML body is required.' });

    const updateBlocks = [];
    const blockRe = /<sys_update_xml[\s\S]*?>([\s\S]*?)<\/sys_update_xml>/g;
    let m;
    while ((m = blockRe.exec(xml)) !== null) {
      let block = m[1];
      block = block.replace(
        /<payload>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/payload>/g,
        (_, inner) => `<payload>${inner}</payload>`
      );
      updateBlocks.push({
        name: extractXmlTag(block, 'name') || '',
        payload: extractXmlTag(block, 'payload') || '',
      });
    }

    if (updateBlocks.length === 0) {
      return res.status(400).json({ error: 'No sys_update_xml blocks found in the provided XML.' });
    }

    const { businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions } = parseXmlUpdates(updateBlocks);

    const { conflicts, brByTable, upByTable, csByTable } = analyzeComponents(
      businessRules, uiPolicies, clientScripts, scriptIncludes, uiPolicyActions
    );

    // Map to a flat alerts format expected by CI/CD consumers
    const alerts = conflicts.map(c => ({
      severity: c.severity.toLowerCase(),
      file: (c.items && c.items[0]) ? (c.items[0].name || c.items[0].sys_id) : c.table,
      issue: c.type,
      description: c.description?.dev || c.description,
      table: c.table
    }));

    res.json({
      success: true,
      alerts,
      stats: {
        businessRules: businessRules.length,
        uiPolicies: uiPolicies.length,
        clientScripts: clientScripts.length,
        scriptIncludes: scriptIncludes.length,
      },
      conflicts,
      brByTable,
      upByTable,
      csByTable,
    });
  } catch (err) {
    next(err);
  }
});


module.exports = router;