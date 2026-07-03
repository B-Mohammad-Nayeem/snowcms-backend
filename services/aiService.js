const { GoogleGenAI } = require('@google/genai');
const OpenAI = require('openai');
const Anthropic = require('@anthropic-ai/sdk');
require('dotenv').config();

// --- API Key Pool State ---
const geminiKeys = (process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '')
  .split(',')
  .map(k => k.trim())
  .filter(k => k && !k.includes('XXXXX') && k !== 'MY_GEMINI_API_KEY')
  .map(k => ({ key: k, exhaustedUntil: 0 }));

let currentKeyIndex = 0;

function getNextHealthyKey() {
  if (geminiKeys.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured or all keys are invalid.');
  }

  const now = Date.now();
  let checked = 0;
  
  while (checked < geminiKeys.length) {
    const keyObj = geminiKeys[currentKeyIndex];
    if (keyObj.exhaustedUntil < now) {
      // Key is healthy, rotate to next for future calls to balance load
      const selectedKey = keyObj.key;
      currentKeyIndex = (currentKeyIndex + 1) % geminiKeys.length;
      return { key: selectedKey, obj: keyObj, allExhausted: false };
    }
    currentKeyIndex = (currentKeyIndex + 1) % geminiKeys.length;
    checked++;
  }

  // All keys are exhausted. Find the one that unlocks soonest.
  let soonest = geminiKeys[0];
  for (const k of geminiKeys) {
    if (k.exhaustedUntil < soonest.exhaustedUntil) {
      soonest = k;
    }
  }
  return { key: soonest.key, obj: soonest, allExhausted: true, waitMs: soonest.exhaustedUntil - now };
}
// --------------------------

class AIService {
  constructor(provider = 'gemini') {
    this.provider = provider;
    
    if (provider === 'gemini') {
      this.models = [
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.0-flash'
      ];
    } else if (provider === 'openai') {
      const apiKey = process.env.OPENAI_API_KEYS || process.env.OPENAI_API_KEY;
      if (!apiKey) throw new Error('OPENAI_API_KEY is not configured.');
      this.ai = new OpenAI({ apiKey: apiKey.split(',')[0].trim() });
      this.model = 'gpt-4o-mini';
    } else if (provider === 'anthropic') {
      const apiKey = process.env.ANTHROPIC_API_KEYS || process.env.ANTHROPIC_API_KEY;
      if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not configured.');
      this.ai = new Anthropic({ apiKey: apiKey.split(',')[0].trim() });
      this.model = 'claude-3-5-sonnet-20241022';
    }
  }

  async *generateStream(prompt) {
    if (this.provider === 'gemini') {
      let lastErr;
      for (let attempt = 0; attempt < 3; attempt++) {
        const keyInfo = getNextHealthyKey();
        if (keyInfo.allExhausted && keyInfo.waitMs > 0) {
          console.warn(`[AI Pool] All keys exhausted. Waiting ${Math.ceil(keyInfo.waitMs/1000)}s...`);
          await new Promise(r => setTimeout(r, keyInfo.waitMs));
        }

        const ai = new GoogleGenAI({ apiKey: keyInfo.key });

        for (const model of this.models) {
          try {
            const responseStream = await ai.models.generateContentStream({
              model,
              contents: [{ parts: [{ text: prompt }] }],
            });
            for await (const chunk of responseStream) {
              if (chunk.text) {
                yield chunk.text;
              }
            }
            return;
          } catch (err) {
            lastErr = err;
            const msg = String(err.message || '').toUpperCase();
            const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('EXHAUSTED') || msg.includes('UNAVAILABLE');
            if (isTransient) {
              console.warn(`[AI Pool] Transient error/rate limit (${err.message}) on ${model} with key ending in ...${keyInfo.key.slice(-4)}. Trying fallback...`);
              continue;
            }
            throw err;
          }
        }
        
        // If we exhausted all models for this key, mark it for cooldown
        if (lastErr) {
           const msg = String(lastErr.message || '').toUpperCase();
           const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('EXHAUSTED') || msg.includes('UNAVAILABLE');
           if (isTransient) {
             console.warn(`[AI Pool] Key ending in ...${keyInfo.key.slice(-4)} exhausted across all models. Marking for 60s cooldown.`);
             keyInfo.obj.exhaustedUntil = Date.now() + 60000;
             continue;
           }
        }
        throw lastErr;
      }
      throw lastErr;
    } else if (this.provider === 'openai') {
      const stream = await this.ai.chat.completions.create({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        stream: true,
      });
      for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta?.content || '';
        if (text) yield text;
      }
    } else if (this.provider === 'anthropic') {
      const stream = await this.ai.messages.create({
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }],
        model: this.model,
        stream: true,
      });
      for await (const chunk of stream) {
        if (chunk.type === 'content_block_delta' && chunk.delta.text) {
          yield chunk.delta.text;
        }
      }
    }
  }

  async generateText(prompt) {
    let fullText = '';
    for await (const chunk of this.generateStream(prompt)) {
      fullText += chunk;
    }
    return fullText;
  }

  async generateWithTools(messages, tools, systemInstruction) {
    if (this.provider === 'gemini') {
      let lastErr;
      for (let attempt = 0; attempt < 5; attempt++) {
        const keyInfo = getNextHealthyKey();
        if (keyInfo.allExhausted && keyInfo.waitMs > 0) {
          console.warn(`[AI Pool] All keys exhausted. Waiting ${Math.ceil(keyInfo.waitMs/1000)}s...`);
          await new Promise(r => setTimeout(r, keyInfo.waitMs));
        }

        const ai = new GoogleGenAI({ apiKey: keyInfo.key });

        for (const model of this.models) {
          try {
            const config = {};
            if (tools && tools.length > 0) {
              config.tools = [{ functionDeclarations: tools }];
            }
            if (systemInstruction) {
              config.systemInstruction = systemInstruction;
            }
            
            const response = await ai.models.generateContent({
              model,
              contents: messages,
              config
            });
            
            const candidate = response?.candidates?.[0];
            const hasContent = candidate?.content?.parts && candidate.content.parts.length > 0;
            if (!hasContent) {
              const finishReason = candidate?.finishReason || 'NO_CANDIDATES';
              throw new Error(`Empty response or blocked by finishReason: ${finishReason}`);
            }
            
            return response;
          } catch (err) {
            lastErr = err;
            const msg = String(err.message || '').toUpperCase();
            const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('EXHAUSTED') || msg.includes('UNAVAILABLE') || msg.includes('EMPTY RESPONSE') || msg.includes('BLOCKED');
            if (isTransient) {
              console.warn(`[AI Pool Tools] Transient error/block (${err.message}) on ${model} with key ending in ...${keyInfo.key.slice(-4)}.`);
              continue; // Try next model on SAME key
            }
            throw err;
          }
        }
        
        // If we exhausted all models for this key, mark it for cooldown and retry loop with new key
        if (lastErr) {
           const msg = String(lastErr.message || '').toUpperCase();
           const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('EXHAUSTED') || msg.includes('UNAVAILABLE') || msg.includes('EMPTY RESPONSE') || msg.includes('BLOCKED');
           if (isTransient) {
             console.warn(`[AI Pool Tools] Key ending in ...${keyInfo.key.slice(-4)} exhausted/blocked across all models. Marking for 60s cooldown.`);
             keyInfo.obj.exhaustedUntil = Date.now() + 60000;
             continue; // Retry loop with new key
           }
        }
        throw lastErr;
      }
      throw lastErr;
    } else {
      throw new Error(`Tool calling not yet implemented for provider: ${this.provider}`);
    }
  }
}

module.exports = AIService;
