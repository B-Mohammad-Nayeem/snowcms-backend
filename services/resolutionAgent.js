const AIService = require('./aiService');
const acorn = require('acorn');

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

class ResolutionAgent {
  constructor(context = {}, provider = 'gemini') {
    this.context = context; // { businessRules, scriptIncludes, uiPolicies, clientScripts, etc. }
    this.ai = new AIService(provider);
    
    this.tools = [
      {
        name: 'get_script_include',
        description: 'Look up the definition of a Script Include by name. Useful when a Business Rule calls a function that you need to inspect.',
        parameters: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING', description: 'The exact name of the Script Include' }
          },
          required: ['name']
        }
      },
      {
        name: 'lint_script',
        description: 'Check a JavaScript snippet for syntax errors using acorn. Use this before finalizing your code.',
        parameters: {
          type: 'OBJECT',
          properties: {
            code: { type: 'STRING', description: 'The JavaScript code to lint' }
          },
          required: ['code']
        }
      },
      {
        name: 'finalize_resolution',
        description: 'Call this tool when you have finished reasoning and are ready to provide the final optimized script. YOU MUST CALL THIS TOOL TO FINISH.',
        parameters: {
          type: 'OBJECT',
          properties: {
            explanation: { type: 'STRING', description: 'Briefly explain why you made these changes' },
            resolved_code: { type: 'STRING', description: 'The complete, refactored JavaScript code for the component. Do NOT return fragments or snippets; return the entire original script structure with only the conflict resolved.' }
          },
          required: ['explanation', 'resolved_code']
        }
      }
    ];

    this.systemInstruction = `You are an Autonomous ServiceNow Conflict Resolution Agent.
Your goal is to fix ServiceNow script conflicts and vulnerabilities.
You have tools available to look up missing information (e.g. Script Includes) or verify syntax.
THINK step-by-step.
1. Read the provided scripts and the conflict details.
2. If any script calls a Script Include you don't know, use get_script_include to inspect it.
3. Determine the correct refactoring to resolve the conflict/vulnerability.
4. Refactor the code. The output MUST preserve the entire original script wrapper, variables, and comments, changing ONLY the specific lines causing the conflict.
5. Use lint_script to ensure the refactored code has no syntax errors.
6. FINALLY, call finalize_resolution with your explanation and the complete refactored script. DO NOT return text directly and do NOT use hypothetical placeholder scripts.`;
  }

  getComponentScript(sys_id, table) {
    if (!sys_id) return null;
    const sysIdLower = sys_id.toLowerCase();
    
    // Check business rules
    const brs = this.context.businessRules || [];
    const br = brs.find(r => (r.sys_id || '').toLowerCase() === sysIdLower);
    if (br) return { name: br.name, table: 'sys_script', script: br.script };

    // Check client scripts
    const css = this.context.clientScripts || [];
    const cs = css.find(s => (s.sys_id || '').toLowerCase() === sysIdLower);
    if (cs) return { name: cs.name, table: 'sys_script_client', script: cs.script };

    // Check ui policies
    const ups = this.context.uiPolicies || [];
    const up = ups.find(p => (p.sys_id || '').toLowerCase() === sysIdLower);
    if (up) return { name: up.short_description || up.name, table: 'sys_ui_policy', script: up.script_true || up.script };

    // Check script includes
    const sis = this.context.scriptIncludes || [];
    const si = sis.find(i => (i.sys_id || '').toLowerCase() === sysIdLower);
    if (si) return { name: si.name, table: 'sys_script_include', script: si.script };

    return null;
  }

  async executeTool(name, args) {
    if (name === 'get_script_include') {
      const sis = this.context.scriptIncludes || [];
      const match = sis.find(si => si.name === args.name);
      if (match) {
        return { success: true, script: match.script };
      }
      return { success: false, error: 'Script Include not found in the uploaded XMLs.' };
    }
    
    if (name === 'lint_script') {
      try {
        acorn.parse(args.code, { ecmaVersion: 2020 });
        return { success: true, message: 'Syntax is valid.' };
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
    
    return { success: false, error: 'Unknown tool.' };
  }

  async resolveConflict(conflictContext, onEvent = () => {}) {
    const messages = [];

    let componentsText = '';
    let involvedItems = [];
    if (conflictContext && typeof conflictContext === 'object') {
      involvedItems = conflictContext.involvedItems || conflictContext.involvedComponents || conflictContext.items || [];
    } else if (Array.isArray(conflictContext)) {
      involvedItems = conflictContext;
    }

    if (involvedItems.length > 0) {
      componentsText += '\nINVOLVED COMPONENTS AND THEIR SCRIPTS TO REFACTOR:\n';
      involvedItems.forEach((item, idx) => {
        const sys_id = item.sys_id || item.id;
        const table = item.table || item.type;
        const details = this.getComponentScript(sys_id, table) || item;
        componentsText += `\n--- Component #${idx + 1}: ${details.name || 'Unnamed'} (${details.table || 'Unknown'}) ---\n`;
        componentsText += `Sys ID: ${sys_id || 'N/A'}\n`;
        componentsText += `Original Script:\n${details.script || '// No script content available'}\n`;
      });
    } else {
      // Fallback: if no specific involved items, provide all scripts from context
      componentsText += '\nAVAILABLE SCRIPTS FOR REFACTORING:\n';
      const brs = this.context.businessRules || [];
      const css = this.context.clientScripts || [];
      const ups = this.context.uiPolicies || [];
      const sis = this.context.scriptIncludes || [];
      
      [...brs, ...css, ...ups, ...sis].forEach((item, idx) => {
        componentsText += `\n--- Component #${idx + 1}: ${item.name || item.short_description || 'Unnamed'} (${item.table || 'Unknown'}) ---\n`;
        componentsText += `Original Script:\n${item.script || item.script_true || '// No script content available'}\n`;
      });
    }
    
    messages.push({
      role: 'user',
      parts: [{ text: `Please resolve this conflict: ${JSON.stringify(conflictContext)}.\n${componentsText}` }]
    });

    let loopCount = 0;
    const MAX_LOOPS = 5;

    while (loopCount < MAX_LOOPS) {
      loopCount++;
      
      onEvent({ type: 'agent_status', message: `Agent is thinking... (Step ${loopCount})` });
      
      try {
        const response = await this.ai.generateWithTools(messages, this.tools, this.systemInstruction);
        
        // Extract function calls based on @google/genai SDK format
        // The SDK might return it as response.functionCalls() or response.candidates[0].content.parts
        const parts = response?.candidates?.[0]?.content?.parts || [];
        const funcCalls = parts.filter(p => p.functionCall).map(p => p.functionCall);
        
        if (funcCalls && funcCalls.length > 0) {
          const funcCall = funcCalls[0];
          const name = funcCall.name;
          const args = funcCall.args;
          
          onEvent({ type: 'agent_action', action: name, args });
          
          if (name === 'finalize_resolution') {
            let cleanCode = args.resolved_code;
            if (cleanCode && typeof cleanCode === 'string') {
              cleanCode = extractJSCode(cleanCode);
            }
            return {
              success: true,
              explanation: args.explanation,
              resolvedCode: cleanCode
            };
          }
          
          // Execute the tool locally
          const toolResult = await this.executeTool(name, args);
          onEvent({ type: 'agent_observation', result: toolResult });
          
          // Append model's call and our response to history
          messages.push({
            role: 'model',
            parts: [{ functionCall: { name, args } }]
          });
          
          messages.push({
            role: 'user',
            parts: [{ functionResponse: { name, response: toolResult } }]
          });
          
        } else {
          // The model didn't call a tool, it just returned text.
          let text = typeof response?.text === 'function' ? response.text() : (response?.text || 'No text');
          if (text && typeof text === 'string') {
            text = extractJSCode(text);
          }
          return {
            success: true,
            explanation: 'Agent provided text response without calling finalize.',
            resolvedCode: text
          };
        }
      } catch (err) {
        onEvent({ type: 'error', message: err.message });
        return { success: false, error: err.message };
      }
    }
    
    return { success: false, error: 'Agent exceeded maximum loop iterations.' };
  }
}

module.exports = ResolutionAgent;
