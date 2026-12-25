import dns from 'dns';
import express from 'express';
import compression from 'compression';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { PDFDocument } from 'pdf-lib';
import dotenv from 'dotenv';

// Force IPv4 first to avoid 4.5s IPv6 connection timeouts in container networking
dns.setDefaultResultOrder('ipv4first');

dotenv.config();

const QUESTIONS_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        description: 'Question type ID (mcq, multi, truefalse, fillblank, oddoneout, replace_bracket, reorder, matching, classify, causeeffect, reason, define, results, calc, concept, analysis)',
      },
      topic: {
        type: Type.STRING,
        description: 'Short curriculum subtopic (2-4 words)',
      },
      question: {
        type: Type.STRING,
        description: 'Clear, standalone academic question text in Arabic without diacritics',
      },
      choices: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Options array of balanced equal length/word count for mcq, multi, truefalse, oddoneout, replace_bracket (never make the correct choice longer than distractors)',
      },
      answers: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Multiple correct choices when type is multi',
      },
      ordered: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Ordered steps/items from first to last when type is reorder',
      },
      pairs: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            left: { type: Type.STRING },
            right: { type: Type.STRING },
          },
          required: ['left', 'right'],
        },
        description: 'Matching or classification pairs when type is matching, classify, or causeeffect',
      },
      answer: {
        type: Type.STRING,
        description: 'Model correct answer (or step-by-step calculation result)',
      },
      explanation: {
        type: Type.STRING,
        description: 'Concise scientific explanation or step-by-step law breakdown for classroom review',
      },
      isJoker: {
        type: Type.BOOLEAN,
        description: 'True if this question is a high-order thinking / Joker challenge question',
      },
      sourcePage: {
        type: Type.INTEGER,
        description: '1-based source page or section number where this question originated (internal metadata only; never include page or question numbers in question text)',
      },
    },
    required: ['type', 'question', 'answer'],
  },
};

// Streamlined schema for Verbatim OCR extraction (cuts redundant schema overhead and speeds up page extraction)
const LITERAL_QUESTIONS_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        description: 'Question type ID (mcq, multi, truefalse, fillblank, oddoneout, replace_bracket, reorder, matching, classify, causeeffect, reason, define, results, calc, concept, analysis)',
      },
      question: {
        type: Type.STRING,
        description: 'Exact verbatim standalone question text without question number',
      },
      choices: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Choices array only if present in source (or ["صواب","خطأ"] for truefalse)',
      },
      answers: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Multiple correct choices only when type is multi',
      },
      ordered: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Ordered steps only when type is reorder',
      },
      pairs: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            left: { type: Type.STRING },
            right: { type: Type.STRING },
          },
          required: ['left', 'right'],
        },
        description: 'Matching pairs only when type is matching, classify, or causeeffect',
      },
      answer: {
        type: Type.STRING,
        description: 'Exact model answer or solved answer if unanswered in source',
      },
      explanation: {
        type: Type.STRING,
        description: 'Brief correction or scientific link only when needed, otherwise empty',
      },
      sourcePage: {
        type: Type.INTEGER,
        description: '1-based source page number',
      },
    },
    required: ['type', 'question', 'answer'],
  },
};

// Ultra-compact schema for 1-to-1 Arena question conversion (omits echoing question text/explanations to cut output tokens by ~70%)
const ARENA_CONVERT_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      sourceIndex: {
        type: Type.INTEGER,
        description: '0-based index matching input item i',
      },
      type: {
        type: Type.STRING,
        description: 'One of: mcq, multi, truefalse, matching',
      },
      choices: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '4 options of EQUAL word count and phrasing length for mcq (NEVER make the correct answer longer or more detailed than distractors), 4-5 equal-length for multi, or ["صواب","خطأ"] for truefalse',
      },
      answers: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Exact matching correct choices when type is multi',
      },
      pairs: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            left: { type: Type.STRING },
            right: { type: Type.STRING },
          },
          required: ['left', 'right'],
        },
        description: '3-4 concise pairs when type is matching',
      },
      answer: {
        type: Type.STRING,
        description: 'Exact correct answer matching one of choices (or comma-joined answers for multi)',
      },
    },
    required: ['sourceIndex', 'type', 'answer'],
  },
};

// Compact schema for converting pasted raw text directly into self-gradable Arena questions
const ARENA_TEXT_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        description: 'One of: mcq, multi, truefalse, matching',
      },
      question: {
        type: Type.STRING,
        description: 'Original or clear concise Arabic question text',
      },
      choices: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: '4 options of EQUAL word count and phrasing length for mcq (NEVER make the correct choice longer or more detailed than distractors), 4-5 for multi, or ["صواب","خطأ"] for truefalse',
      },
      answers: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Exact matching correct choices when type is multi',
      },
      pairs: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            left: { type: Type.STRING },
            right: { type: Type.STRING },
          },
          required: ['left', 'right'],
        },
        description: '3-4 concise pairs when type is matching',
      },
      answer: {
        type: Type.STRING,
        description: 'Exact correct answer matching one of choices',
      },
    },
    required: ['type', 'question', 'answer'],
  },
};

// Short-lived per-model cooldown when a model hits 429 quota or 503 overload
const modelCooldownUntil: Record<string, number> = {};

// Lazy Gemini AI initialization
let aiClient: GoogleGenAI | null = null;
function getAI(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the environment.');
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Compress text/JS/CSS/JSON responses (~70-80% smaller transfer size) while skipping already-compressed audio/images
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));

  // Health API
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', name: 'QuizMaster Server' });
  });

  // Split multi-page PDFs into small page-range chunks so verbatim extraction covers 100% of pages without hitting output token caps
  app.post('/api/pdf/split', async (req, res) => {
    try {
      const { pdfs = [], pagesPerChunk = 2 } = req.body || {};
      const chunkSize = Math.max(1, Math.min(5, Math.floor(Number(pagesPerChunk) || 2)));
      const chunks: Array<{
        url: string;
        startPage: number;
        endPage: number;
        totalPages: number;
        pdfIndex: number;
      }> = [];

      for (let pdfIndex = 0; pdfIndex < pdfs.length; pdfIndex++) {
        const p = pdfs[pdfIndex];
        const raw = typeof p === 'object' && p?.url ? p.url : p;
        if (typeof raw !== 'string' || !raw) continue;

        let pdfBytes: Uint8Array | null = null;
        try {
          if (raw.startsWith('data:')) {
            const matches = raw.match(/^data:[^;]+;base64,(.+)$/);
            if (matches) {
              pdfBytes = new Uint8Array(Buffer.from(matches[1], 'base64'));
            }
          } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
            const fetchRes = await fetch(raw);
            if (fetchRes.ok) {
              pdfBytes = new Uint8Array(await fetchRes.arrayBuffer());
            }
          }
        } catch (loadErr) {
          console.warn('PDF load warning during split:', loadErr);
        }

        if (!pdfBytes) {
          chunks.push({ url: raw, startPage: 1, endPage: 1, totalPages: 1, pdfIndex });
          continue;
        }

        try {
          const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
          const totalPages = srcDoc.getPageCount();
          if (totalPages <= chunkSize) {
            chunks.push({
              url: raw,
              startPage: 1,
              endPage: totalPages,
              totalPages,
              pdfIndex,
            });
          } else {
            for (let start = 0; start < totalPages; start += chunkSize) {
              const end = Math.min(totalPages, start + chunkSize);
              const subDoc = await PDFDocument.create();
              const indices = Array.from({ length: end - start }, (_, idx) => start + idx);
              const copiedPages = await subDoc.copyPages(srcDoc, indices);
              copiedPages.forEach(page => subDoc.addPage(page));
              const subBytes = await subDoc.save();
              const b64 = Buffer.from(subBytes).toString('base64');
              chunks.push({
                url: `data:application/pdf;base64,${b64}`,
                startPage: start + 1,
                endPage: end,
                totalPages,
                pdfIndex,
              });
            }
          }
        } catch (parseErr) {
          console.warn('PDF parse warning during split, falling back to full file:', parseErr);
          chunks.push({ url: raw, startPage: 1, endPage: 1, totalPages: 1, pdfIndex });
        }
      }

      return res.json({ chunks });
    } catch (err: any) {
      console.error('PDF split error:', err);
      return res.status(500).json({ error: 'تعذّر تقسيم صفحات ملف PDF.' });
    }
  });

  // AI Run API Endpoint
  app.post('/api/ai/run', async (req, res) => {
    try {
      const { prompt, json, image, images = [], pdfs = [], thinkingLevel, schemaType } = req.body;
      const ai = getAI();

      if (image) {
        // Image generation request
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite-image',
            contents: {
              parts: [{ text: prompt || 'Simple clean black line diagram on a plain white background' }],
            },
          });
          const parts = response.candidates?.[0]?.content?.parts || [];
          let imgUrl = null;
          for (const p of parts) {
            if (p.inlineData?.data) {
              imgUrl = `data:${p.inlineData.mimeType || 'image/png'};base64,${p.inlineData.data}`;
              break;
            }
          }
          if (imgUrl) {
            return res.json({ images: [imgUrl] });
          }
        } catch (imgErr: any) {
          console.warn(`Image generation skipped (${imgErr?.status || imgErr?.name || 'unavailable'})`);
        }
        return res.json({ images: [] });
      }

      // Text / JSON generation with retry and fallback models
      const parts: any[] = [];

      // Fetch remote images and PDFs in parallel instead of sequentially to cut multi-file latency
      const resolvedImageParts = await Promise.all(
        images.map(async (img: any, i: number) => {
          const raw = typeof img === 'object' && img?.url ? img.url : img;
          if (typeof raw !== 'string') return [];
          if (raw.startsWith('data:')) {
            const matches = raw.match(/^data:([^;]+);base64,(.+)$/);
            if (!matches) return [];
            const out: any[] = [];
            if (images.length > 1) {
              out.push({ text: `[صورة رقم ${i + 1} من إجمالي ${images.length} صور مرفوعة - يجب فحصها بالكامل واستيعاب كافة نصوصها ومعادلاتها وجداولها]:` });
            }
            out.push({ inlineData: { mimeType: matches[1], data: matches[2] } });
            return out;
          }
          if (raw.startsWith('http://') || raw.startsWith('https://')) {
            try {
              const fetchRes = await fetch(raw);
              if (fetchRes.ok) {
                const buffer = await fetchRes.arrayBuffer();
                const mimeType = fetchRes.headers.get('content-type') || 'image/jpeg';
                const b64 = Buffer.from(buffer).toString('base64');
                const out: any[] = [];
                if (images.length > 1) {
                  out.push({ text: `[صورة رقم ${i + 1} من إجمالي ${images.length} صور مرفوعة - يجب فحصها بالكامل واستيعاب كافة نصوصها ومعادلاتها وجداولها]:` });
                }
                out.push({ inlineData: { mimeType, data: b64 } });
                return out;
              }
            } catch (fetchErr) {
              console.warn(`Could not fetch image from URL: ${raw.slice(0, 80)}`, fetchErr);
            }
          }
          return [];
        })
      );
      for (const itemParts of resolvedImageParts) {
        parts.push(...itemParts);
      }

      const resolvedPdfParts = await Promise.all(
        pdfs.map(async (p: any) => {
          const raw = typeof p === 'object' && p?.url ? p.url : p;
          if (typeof raw !== 'string') return null;
          if (raw.startsWith('data:')) {
            const matches = raw.match(/^data:([^;]+);base64,(.+)$/);
            if (matches) {
              return { inlineData: { mimeType: matches[1] || 'application/pdf', data: matches[2] } };
            }
          } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
            try {
              const fetchRes = await fetch(raw);
              if (fetchRes.ok) {
                const buffer = await fetchRes.arrayBuffer();
                const b64 = Buffer.from(buffer).toString('base64');
                return { inlineData: { mimeType: 'application/pdf', data: b64 } };
              }
            } catch (pdfErr) {
              console.warn(`Could not fetch PDF from URL: ${raw.slice(0, 80)}`, pdfErr);
            }
          }
          return null;
        })
      );
      for (const pdfPart of resolvedPdfParts) {
        if (pdfPart) parts.push(pdfPart);
      }

      // Add prompt
      parts.push({ text: prompt });

      const config: any = {};
      if (json) {
        config.responseMimeType = 'application/json';
        if (schemaType === 'arena_convert') {
          config.responseSchema = ARENA_CONVERT_SCHEMA;
        } else if (schemaType === 'arena_text') {
          config.responseSchema = ARENA_TEXT_SCHEMA;
        } else if (schemaType === 'literal_questions') {
          config.responseSchema = LITERAL_QUESTIONS_SCHEMA;
        } else if (schemaType === 'strict_questions' || schemaType === 'questions') {
          config.responseSchema = QUESTIONS_RESPONSE_SCHEMA;
        }
      }

      const mapThinkingLevel = (lvl?: string): ThinkingLevel | undefined => {
        if (!lvl) return undefined;
        const u = String(lvl).toUpperCase();
        if (u === 'HIGH') return ThinkingLevel.HIGH;
        if (u === 'MEDIUM') return ThinkingLevel.MEDIUM;
        if (u === 'LOW') return ThinkingLevel.LOW;
        if (u === 'MINIMAL') return ThinkingLevel.MINIMAL;
        return undefined;
      };

      const resolvedThinking = mapThinkingLevel(thinkingLevel);

      const hasMedia = (Array.isArray(pdfs) && pdfs.length > 0) || (Array.isArray(images) && images.length > 0);
      const isCompactArena = schemaType === 'arena_convert' || schemaType === 'arena_text';
      // Stall timeout aborts quickly if no chunks arrive; active streams can finish cleanly up to maxTotalMs
      const stallTimeoutMs = hasMedia ? 30000 : isCompactArena ? 16000 : 22000;
      const maxTotalMs = hasMedia ? 75000 : isCompactArena ? 30000 : 50000;

      // Primary: gemini-4-hydrogen (ThinkingLevel.LOW - fast, free-tier, high accuracy)
      // Failover: gemini-3.5-flash-lite (ThinkingLevel.LOW - fast, free-tier)
      const baseModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      const nowMs = Date.now();
      const healthyModels = baseModels.filter(m => (modelCooldownUntil[m] || 0) <= nowMs);
      const coolingModels = baseModels.filter(m => (modelCooldownUntil[m] || 0) > nowMs);
      const modelsToTry = [...healthyModels, ...coolingModels];
      let lastErr: any = null;
      let responseText = '';
      let finishReason = '';

      const isTransientError = (err: any): boolean => {
        const status = err?.status;
        const msg = String(err?.message || '');
        return (
          err?.name === 'AbortError' ||
          err?.name === 'TimeoutError' ||
          status === 503 ||
          status === 429 ||
          status === 502 ||
          /503|429|unavailable|high demand|overloaded|RESOURCE_EXHAUSTED|timeout|aborted/i.test(msg)
        );
      };

      const isQuotaError = (err: any): boolean => {
        const msg = String(err?.message || '');
        return err?.status === 429 || /429|quota|RESOURCE_EXHAUSTED/i.test(msg);
      };

      const runStreamWithStallGuard = async (model: string, modelConfig: any): Promise<{ text: string; finishReason: string }> => {
        const controller = new AbortController();
        let stallTimer: ReturnType<typeof setTimeout> | null = null;
        const resetStall = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => controller.abort(new Error('Stream stall timeout')), stallTimeoutMs);
        };
        const totalTimer = setTimeout(() => controller.abort(new Error('Total request timeout')), maxTotalMs);
        resetStall();

        try {
          const stream = await ai.models.generateContentStream({
            model,
            contents: { parts },
            config: {
              ...modelConfig,
              abortSignal: controller.signal,
            },
          });

          let accText = '';
          let lastReason = '';
          for await (const chunk of stream) {
            resetStall();
            const chunkText = chunk?.text || '';
            if (chunkText) {
              accText += chunkText;
            } else if (chunk?.candidates?.[0]?.content?.parts) {
              const nonThought = chunk.candidates[0].content.parts
                .filter((p: any) => p.text && !p.thought)
                .map((p: any) => p.text)
                .join('');
              if (nonThought) accText += nonThought;
            }
            if (chunk?.candidates?.[0]?.finishReason) {
              lastReason = String(chunk.candidates[0].finishReason);
            }
          }
          return { text: accText, finishReason: lastReason };
        } finally {
          if (stallTimer) clearTimeout(stallTimer);
          clearTimeout(totalTimer);
        }
      };

      for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
        const model = modelsToTry[mIdx];
        const modelConfig: any = { ...config };
        const safeThinking =
          resolvedThinking && resolvedThinking !== ThinkingLevel.MINIMAL && resolvedThinking !== ThinkingLevel.HIGH
            ? resolvedThinking
            : ThinkingLevel.LOW;
        modelConfig.thinkingConfig = { thinkingLevel: safeThinking };

        const hasBackupModel = mIdx < modelsToTry.length - 1;
        const maxAttempts = model === 'gemini-4-hydrogen' && !hasBackupModel ? 2 : 1;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          try {
            const out = await runStreamWithStallGuard(model, modelConfig);
            if (out.text) {
              responseText = out.text;
              finishReason = out.finishReason;
              break;
            }
          } catch (err: any) {
            lastErr = err;
            const status = err?.status;
            if (status === 400 || status === 401 || status === 403) {
              break;
            }
            if (isQuotaError(err)) {
              // Immediately cool down quota-limited model and fail over to backup model without wasting retries
              modelCooldownUntil[model] = Date.now() + 60_000;
              break;
            }
            if (isTransientError(err)) {
              modelCooldownUntil[model] = Date.now() + 20_000;
              if (attempt < maxAttempts - 1) {
                await new Promise(resolve => setTimeout(resolve, 400));
                continue;
              }
            }
            break;
          }
        }

        if (responseText) break;
        if (lastErr?.status === 400 || lastErr?.status === 401 || lastErr?.status === 403) {
          break;
        }
      }

      if (!responseText) {
        if (lastErr) throw lastErr;
        throw new Error('خدمة الذكاء الاصطناعي تشهد ضغطاً مؤقتاً في الوقت الحالي، يرجى إعادة المحاولة بعد ثوانٍ قليلة.');
      }
      let parsedJson = null;

      if (json) {
        // Robust multi-stage JSON parser and truncated array repair
        try {
          const cleaned = responseText.replace(/```(?:json)?\s*/gi, '').replace(/\s*```/g, '').trim();
          const tryParse = (s: string) => {
            try {
              return JSON.parse(s);
            } catch {
              try {
                return JSON.parse(s.replace(/,\s*([\]}])/g, '$1'));
              } catch {
                return null;
              }
            }
          };

          parsedJson = tryParse(cleaned);
          if (!parsedJson) {
            const match = cleaned.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
            if (match) {
              parsedJson = tryParse(match[0]);
            }
          }
          if (!parsedJson) {
            // Walk backwards through '}' positions to salvage all complete objects in a truncated JSON array
            const firstSquare = cleaned.indexOf('[');
            if (firstSquare !== -1) {
              let searchFrom = cleaned.length;
              for (let step = 0; step < 30; step++) {
                const bracePos = cleaned.lastIndexOf('}', searchFrom - 1);
                if (bracePos <= firstSquare) break;
                const candidate = cleaned.slice(firstSquare, bracePos + 1) + ']';
                const salvaged = tryParse(candidate);
                if (Array.isArray(salvaged) && salvaged.length > 0) {
                  parsedJson = salvaged;
                  break;
                }
                searchFrom = bracePos;
              }
            }
          }
        } catch (parseErr) {
          console.warn('JSON parsing attempt warning:', parseErr);
        }
      }

      const truncated = finishReason === 'MAX_TOKENS';

      return res.json({
        text: responseText,
        json: parsedJson,
        truncated,
      });
    } catch (err: any) {
      const errMsg = String(err?.message || (typeof err === 'object' ? JSON.stringify(err) : err) || '');
      const isAuth = err?.status === 401 || err?.status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(errMsg);
      const is429 = err?.status === 429 || /429|quota|RESOURCE_EXHAUSTED/i.test(errMsg);
      const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError' || /timeout|aborted/i.test(errMsg);
      const is503 = err?.status === 503 || /503|ضغط|unavailable|high demand|overloaded/i.test(errMsg);

      let cleanUserMessage = 'حدث خطأ أثناء معالجة الطلب بالذكاء الاصطناعي، يرجى إعادة المحاولة.';
      let statusCode = 500;
      if (isAuth) {
        statusCode = err?.status === 403 ? 403 : 400;
        cleanUserMessage = 'تعذر التحقق من مفتاح خدمة الذكاء الاصطناعي. يرجى مراجعة إعدادات المفتاح في لوحة الإعدادات.';
      } else if (is429) {
        statusCode = 429;
        cleanUserMessage = 'تم بلوغ الحد المسموح به لطلبات الذكاء الاصطناعي مؤقتاً. يرجى الانتظار بضع ثوانٍ ثم إعادة المحاولة.';
      } else if (isTimeout) {
        statusCode = 504;
        cleanUserMessage = 'استغرقت الاستجابة وقتاً أطول من المعتاد، يرجى إعادة المحاولة.';
      } else if (is503) {
        statusCode = 503;
        cleanUserMessage = 'خدمة الذكاء الاصطناعي تشهد ضغطاً مؤقتاً في الوقت الحالي، يرجى إعادة المحاولة بعد ثوانٍ قليلة.';
      }

      console.warn(`[AI Run Notice] Status: ${statusCode}`);
      return res.status(statusCode).json({ error: cleanUserMessage });
    }
  });

  // Audio Proxy API to allow caching external royalty-free tracks into client offline storage
  app.get('/api/audio-proxy', async (req, res) => {
    try {
      const rawUrl = req.query.url as string;
      if (!rawUrl) {
        return res.status(400).json({ error: 'Missing url parameter' });
      }

      const ALLOWED_AUDIO_HOSTS = new Set([
        'incompetech.com',
        'www.incompetech.com',
        'api.whacka.app',
      ]);

      let targetUrl: string;
      if (rawUrl.startsWith('/audio/')) {
        if (rawUrl.includes('..') || rawUrl.includes('\\')) {
          return res.status(400).json({ error: 'Invalid local audio path' });
        }
        targetUrl = `http://127.0.0.1:${PORT}${rawUrl}`;
      } else {
        let parsed: URL;
        try {
          parsed = new URL(rawUrl);
        } catch {
          return res.status(400).json({ error: 'Invalid audio URL' });
        }
        if (
          (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
          !ALLOWED_AUDIO_HOSTS.has(parsed.hostname.toLowerCase())
        ) {
          return res.status(403).json({ error: 'Audio host not allowed' });
        }
        targetUrl = parsed.toString();
      }

      const audioResponse = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          'Accept': '*/*',
        },
      });

      if (!audioResponse.ok) {
        return res.status(audioResponse.status).json({ error: 'Failed to fetch audio' });
      }

      res.setHeader('Content-Type', audioResponse.headers.get('content-type') || 'audio/mpeg');
      const contentLength = audioResponse.headers.get('content-length');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Access-Control-Allow-Origin', '*');

      const arrayBuffer = await audioResponse.arrayBuffer();
      res.send(Buffer.from(arrayBuffer));
    } catch (err: any) {
      console.error('Audio proxy error:', err);
      res.status(500).json({ error: 'Failed to proxy audio: ' + err.message });
    }
  });

  // Never allow unmatched /api/* requests to fall through into Vite or SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'نقطة API غير موجودة.' });
  });

  // Start listening on PORT 3000 immediately so the dev server health check succeeds right away
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`QuizMaster Server running on http://0.0.0.0:${PORT}`);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    // Cache static audio & PWA icons locally across preview refreshes to save bandwidth
    app.use('/audio', express.static(path.join(process.cwd(), 'public', 'audio'), {
      maxAge: '30d',
      immutable: true,
    }));
    app.use((req, res, next) => {
      if (/(?:favicon\.ico|icon\.svg|pwa-[^/]+\.png|apple-touch-icon\.png|manifest\.json)$/i.test(req.path)) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (/\.woff2?$/i.test(req.path)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
      next();
    });

    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vitePromise = import('vite')
      .then(({ createServer }) =>
        createServer({
          plugins: hmrDisabled
            ? [
                {
                  name: 'disable-hmr-websocket-client',
                  enforce: 'post' as const,
                  transform(code: string, id: string) {
                    if (
                      id.endsWith('/vite/dist/client/client.mjs') ||
                      id.endsWith('\\vite\\dist\\client\\client.mjs')
                    ) {
                      return code
                        .replace(
                          'transport.connect(createHMRHandler(handleMessage));',
                          '/* HMR WebSocket disabled via DISABLE_HMR=true */'
                        )
                        .replace(
                          'throw new Error("send was called before connect");',
                          'return;'
                        )
                        .replace(
                          'throw new Error("invoke was called before connect");',
                          'return;'
                        );
                    }
                  },
                },
              ]
            : [],
          server: {
            middlewareMode: true,
            ...(hmrDisabled ? { ws: false as const } : {}),
            hmr: hmrDisabled ? false : { server: httpServer },
            watch: hmrDisabled ? null : {},
          },
          appType: 'spa',
        })
      )
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
        throw err;
      });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Content-hashed build assets are safe to cache for 1 year
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      maxAge: '1y',
      immutable: true,
    }));
    app.use('/audio', express.static(path.join(distPath, 'audio'), {
      maxAge: '180d',
      immutable: true,
    }));
    app.use('/fonts', express.static(path.join(distPath, 'fonts'), {
      maxAge: '1y',
      immutable: true,
    }));
    app.use(express.static(distPath, {
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        if (
          filePath.endsWith('index.html') ||
          filePath.endsWith('sw.js') ||
          filePath.endsWith('manifest.json') ||
          /(?:favicon\.ico|icon\.svg|pwa-[^/\\]+\.png|apple-touch-icon\.png)$/i.test(filePath)
        ) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
}

startServer();
