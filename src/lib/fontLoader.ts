const loadedKeys = new Set<string>();

const FONT_URLS: Record<string, string> = {
  naskh: 'https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&display=swap',
  diwani: 'https://fonts.googleapis.com/css2?family=El+Messiri:wght@500;600;700&display=swap',
  fun: 'https://fonts.googleapis.com/css2?family=Lalezar&display=swap',
};

const ARABIC_RANGE =
  'U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC';
const LATIN_RANGE =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

interface CertFontFaceSpec {
  family: string;
  weight: string;
  url: string;
  unicodeRange: string;
}

const LOCAL_CERTIFICATE_FONTS: CertFontFaceSpec[] = [
  {
    family: 'Aref Ruqaa',
    weight: '400',
    url: '/fonts/aref-ruqaa-400-arabic.woff2',
    unicodeRange: ARABIC_RANGE,
  },
  {
    family: 'Aref Ruqaa',
    weight: '400',
    url: '/fonts/aref-ruqaa-400-latin.woff2',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Aref Ruqaa',
    weight: '700',
    url: '/fonts/aref-ruqaa-700-arabic.woff2',
    unicodeRange: ARABIC_RANGE,
  },
  {
    family: 'Aref Ruqaa',
    weight: '700',
    url: '/fonts/aref-ruqaa-700-latin.woff2',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Cinzel',
    weight: '700',
    url: '/fonts/cinzel-700-900-latin.woff2',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Cinzel',
    weight: '900',
    url: '/fonts/cinzel-700-900-latin.woff2',
    unicodeRange: LATIN_RANGE,
  },
  {
    family: 'Great Vibes',
    weight: '400',
    url: '/fonts/great-vibes-400-latin.woff2',
    unicodeRange: LATIN_RANGE,
  },
];

const CERT_STYLE_ELEMENT_ID = 'qm-cert-fonts-style';

function buildCertificateUrlCss(): string {
  return LOCAL_CERTIFICATE_FONTS.map(
    (f) =>
      `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};font-display:swap;src:url('${f.url}') format('woff2');unicode-range:${f.unicodeRange};}`
  ).join('\n');
}

function injectHeadStyle(cssText: string): void {
  if (typeof document === 'undefined' || !cssText) return;
  let styleEl = document.getElementById(CERT_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = CERT_STYLE_ELEMENT_ID;
    document.head.appendChild(styleEl);
  }
  if (styleEl.textContent !== cssText) {
    styleEl.textContent = cssText;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

let cachedEmbeddedCertCss: string | null = null;
let embeddedCertPromise: Promise<string> | null = null;

async function fetchFontAsDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (!buffer.byteLength) return null;
    return `data:font/woff2;base64,${arrayBufferToBase64(buffer)}`;
  } catch {
    return null;
  }
}

async function fetchFallbackGoogleCertCss(): Promise<string> {
  try {
    const cssUrl =
      'https://fonts.googleapis.com/css2?family=Aref+Ruqaa:wght@400;700&family=Cinzel:wght@700;900&family=Great+Vibes&display=block';
    const cssRes = await fetch(cssUrl);
    if (!cssRes.ok) return '';
    let cssText = (await cssRes.text()).replace(/\/\*[\s\S]*?\*\//g, '').replace(/font-display:\s*swap/g, 'font-display:block');
    const urlRegex = /url\((https:\/\/[^)]+)\)/g;
    const matches = Array.from(cssText.matchAll(urlRegex));
    const uniqueUrls = Array.from(new Set(matches.map((m) => m[1].replace(/['"]/g, ''))));
    const dataUriByUrl = new Map<string, string>();
    await Promise.all(
      uniqueUrls.map(async (u) => {
        const dataUri = await fetchFontAsDataUri(u);
        if (dataUri) dataUriByUrl.set(u, dataUri);
      })
    );
    for (const m of matches) {
      const cleanUrl = m[1].replace(/['"]/g, '');
      const dataUri = dataUriByUrl.get(cleanUrl);
      if (dataUri) {
        cssText = cssText.split(m[0]).join(`url("${dataUri}")`);
      }
    }
    return dataUriByUrl.size > 0 ? cssText : '';
  } catch {
    return '';
  }
}

/**
 * Loads local certificate fonts (Aref Ruqaa, Cinzel, Great Vibes) as base64 data URIs
 * with `font-display: block` so SVG <foreignObject> / PNG exports NEVER fall back to system fonts.
 */
export async function getEmbeddedCertificateFontsCss(): Promise<string> {
  if (cachedEmbeddedCertCss) return cachedEmbeddedCertCss;
  if (embeddedCertPromise) return embeddedCertPromise;

  embeddedCertPromise = (async () => {
    try {
      const uniqueLocalUrls = Array.from(new Set(LOCAL_CERTIFICATE_FONTS.map((f) => f.url)));
      const dataUriByUrl = new Map<string, string>();

      await Promise.all(
        uniqueLocalUrls.map(async (url) => {
          const dataUri = await fetchFontAsDataUri(url);
          if (dataUri) dataUriByUrl.set(url, dataUri);
        })
      );

      if (dataUriByUrl.size === uniqueLocalUrls.length) {
        const css = LOCAL_CERTIFICATE_FONTS.map((f) => {
          const dataUri = dataUriByUrl.get(f.url);
          return `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};font-display:block;src:url("${dataUri}") format('woff2');unicode-range:${f.unicodeRange};}`;
        }).join('\n');
        cachedEmbeddedCertCss = css;
        injectHeadStyle(css);
        return css;
      }

      const fallbackCss = await fetchFallbackGoogleCertCss();
      if (fallbackCss) {
        cachedEmbeddedCertCss = fallbackCss;
        injectHeadStyle(fallbackCss);
        return fallbackCss;
      }
      embeddedCertPromise = null;
      return '';
    } catch {
      embeddedCertPromise = null;
      return '';
    }
  })();

  return embeddedCertPromise;
}

export async function waitForCertificateFontsReady(timeoutMs = 4500): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;

  const fontSet = document.fonts;
  const loadTasks = [
    fontSet.load('400 28px "Aref Ruqaa"', 'شهادة إنجاز وتكريم'),
    fontSet.load('700 42px "Aref Ruqaa"', 'شهادة إنجاز وتكريم نمنحها بكل فخر'),
    fontSet.load('700 42px "Cinzel"', 'ACHIEVEMENT'),
    fontSet.load('900 48px "Cinzel"', 'CERTIFICATE'),
    fontSet.load('400 34px "Great Vibes"', 'Mohamed Elgammal'),
    fontSet.ready,
  ];

  await Promise.race([
    Promise.allSettled(loadTasks),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export function ensureFontLoaded(key: string): void {
  if (typeof document === 'undefined' || !key) return;

  if (key === 'certificate' || key === 'ruqaa') {
    if (!loadedKeys.has('certificate')) {
      loadedKeys.add('certificate');
      loadedKeys.add('ruqaa');
      if (!cachedEmbeddedCertCss) {
        injectHeadStyle(buildCertificateUrlCss());
      }
      void getEmbeddedCertificateFontsCss();
    }
    return;
  }

  if (loadedKeys.has(key)) return;
  const href = FONT_URLS[key];
  if (!href) return;
  loadedKeys.add(key);

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

export function ensureCertificateFontsLoaded(): void {
  ensureFontLoaded('certificate');
}
