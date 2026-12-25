import { recordCapturedError } from './errorTracker';

// Client AI interface forwarding requests to the secure Express server backend
export const ai = {
  async run(
    prompt: string,
    options: {
      json?: boolean;
      image?: boolean;
      images?: string[];
      pdfs?: string[];
      temperature?: number;
      thinkingLevel?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
      schemaType?: 'questions' | 'literal_questions' | 'arena_convert' | 'arena_text';
      maxAttempts?: number;
    } = {}
  ) {
    // Server already handles fast retries and model failover, so 1 client attempt avoids multi-minute cascading waits
    const maxAttempts = Math.max(1, options.maxAttempts ?? 1);
    let lastError: any = null;
    let lastStatus: number | undefined;
    let lastContentType = '';
    let lastRedirected = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let res: Response;
      try {
        res = await fetch('/api/ai/run', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: JSON.stringify({
            prompt,
            json: options.json,
            image: options.image,
            images: options.images,
            pdfs: options.pdfs,
            temperature: options.temperature,
            thinkingLevel: options.thinkingLevel,
            schemaType: options.schemaType,
          }),
        });
      } catch (networkErr: any) {
        lastError = new Error(networkErr.message || 'تعذر الاتصال بخدمة الذكاء الاصطناعي');
        if (attempt < maxAttempts - 1) {
          await new Promise(r => setTimeout(r, 700));
          continue;
        }
        break;
      }

      lastStatus = res.status;
      lastRedirected = Boolean(res.redirected);
      const contentType = res.headers.get('content-type') || '';
      lastContentType = contentType;

      if (!contentType.includes('application/json')) {
        const text = await res.text().catch(() => '');
        const trimmed = text.trim();

        // Fallback: some proxies strip/alter content-type to text/plain while keeping valid JSON
        if (res.ok && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object') {
              return parsed;
            }
          } catch {
            // Fall through to HTML/invalid response handling
          }
        }

        const isHtml = /<(!doctype|html|head|body)\b/i.test(text);

        if (!res.ok) {
          const err = new Error(
            isHtml
              ? 'تعذر الاتصال بخادم الذكاء الاصطناعي من هذه الجلسة (عاد الخادم بصفحة ويب بدلاً من البيانات). يرجى تحديث الصفحة وإعادة المحاولة، أو استخدام رابط التطبيق المصرح به.'
              : `خطأ في خدمة الذكاء (${res.status}): ${text.slice(0, 150)}`
          );
          if (isHtml || res.status === 401 || res.status === 403) {
            (err as any).isFatalSystemic = true;
          }
          lastError = err;
          if (!isHtml && (res.status === 503 || res.status === 502 || res.status === 504 || res.status === 429) && attempt < maxAttempts - 1) {
            await new Promise(r => setTimeout(r, 900));
            continue;
          }
          break;
        }

        const err = new Error(
          isHtml || res.redirected
            ? 'تعذر الاتصال بخادم الذكاء الاصطناعي من هذه الجلسة (عاد الخادم بصفحة ويب بدلاً من البيانات). يرجى تحديث الصفحة وإعادة المحاولة، أو استخدام رابط التطبيق المصرح به.'
            : 'استجابة غير صالحة من خادم الذكاء الاصطناعي. يرجى المحاولة مرة أخرى.'
        );
        (err as any).isFatalSystemic = true;
        lastError = err;
        break;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || 'تعذر معالجة الطلب بواسطة الذكاء الاصطناعي');
        if (
          res.status === 401 ||
          res.status === 403 ||
          (data?.error && /مفتاح خدمة الذكاء|غير مضبوط/i.test(data.error))
        ) {
          (err as any).isFatalSystemic = true;
        }
        lastError = err;
        const isRetryable = res.status === 503 || res.status === 429 || res.status === 502 || res.status === 504 ||
          (data?.error && /429|503|ضغط|مؤقتاً|unavailable|rate limit|وقتاً أطول/i.test(data.error));

        if (isRetryable && attempt < maxAttempts - 1) {
          await new Promise(r => setTimeout(r, 900));
          continue;
        }
        break;
      }

      return data;
    }

    const finalErr = lastError || new Error('تعذر معالجة الطلب بالذكاء الاصطناعي، يرجى إعادة المحاولة.');
    recordCapturedError({
      source: 'api',
      message: finalErr.message,
      details: `status=${lastStatus ?? 'network'} | ct=${lastContentType || 'none'}${lastRedirected ? ' | redirected' : ''} | schema=${options.schemaType || 'default'}`,
    });
    throw finalErr;
  },
};

