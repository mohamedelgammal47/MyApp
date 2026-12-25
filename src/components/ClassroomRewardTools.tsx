import React, { useState, useRef, useEffect } from 'react';
import { toPng } from 'html-to-image';
import { Icon } from './ui';
import {
  ensureCertificateFontsLoaded,
  getEmbeddedCertificateFontsCss,
  waitForCertificateFontsReady,
} from '../lib/fontLoader';
import { shareToWhatsApp, formatCertificateForWhatsApp } from './WhatsAppShareButton';

export interface CertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  winnerName: string;
  quizTitle?: string;
  score?: number;
  isTeam?: boolean;
  gameType?: string;
}

export const parseStudentNames = (input: string): string[] => {
  if (!input) return [];
  const raw = input
    .split(/[\n،,;]+/)
    .map(s => s.trim())
    .filter(Boolean);
  return raw.length > 0 ? raw : [input.trim()];
};

export type CertificatePaletteId =
  | 'espresso'
  | 'pure_white'
  | 'obsidian'
  | 'turquoise'
  | 'forest_green'
  | 'rose_pink'
  | 'blossom_pink'
  | 'crimson'
  | 'sapphire'
  | 'emerald'
  | 'amethyst'
  | 'bronze'
  | 'teal';

export interface CertificatePaletteConfig {
  id: CertificatePaletteId;
  label: string;
  swatchColor: string;
  bgGradient: string;
  bgFallbackHex: string;
  outerBorderColor: string;
  innerBorderRgba: string;
  goldPrimary: string;
  goldSecondary: string;
  stampGradient: string;
  stampInk: string;
  stampOutline: string;
  glowRgba: string;
  isLight?: boolean;
  textPrimary?: string;
  textSecondary?: string;
  textMuted?: string;
}

export const CERTIFICATE_PALETTES: Record<CertificatePaletteId, CertificatePaletteConfig> = {
  espresso: {
    id: 'espresso',
    label: 'بني كلاسيكي معتق',
    swatchColor: '#5c4028',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #3a2a1d 0%, #241911 55%, #130d09 100%)',
    bgFallbackHex: '#1b130e',
    outerBorderColor: '#755836',
    innerBorderRgba: 'rgba(218, 180, 95, 0.42)',
    goldPrimary: '#e4c166',
    goldSecondary: '#dcb658',
    stampGradient: 'radial-gradient(circle at 50% 40%, #f3e3c3 0%, #dfc292 60%, #b88e52 100%)',
    stampInk: '#23150b',
    stampOutline: '#cfa968',
    glowRgba: 'rgba(226, 190, 104, 0.28)',
  },
  pure_white: {
    id: 'pure_white',
    label: 'أبيض ناصع مذهّب',
    swatchColor: '#ffffff',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #ffffff 0%, #fcfbf8 62%, #f1f5f9 100%)',
    bgFallbackHex: '#ffffff',
    outerBorderColor: '#b8860b',
    innerBorderRgba: 'rgba(184, 134, 11, 0.55)',
    goldPrimary: '#9a6b16',
    goldSecondary: '#b8860b',
    stampGradient: 'radial-gradient(circle at 50% 40%, #fffaf0 0%, #f5e2ba 60%, #d4ab62 100%)',
    stampInk: '#1e293b',
    stampOutline: '#b8860b',
    glowRgba: 'rgba(184, 134, 11, 0.22)',
    isLight: true,
    textPrimary: '#0f172a',
    textSecondary: '#1e293b',
    textMuted: '#475569',
  },
  obsidian: {
    id: 'obsidian',
    label: 'أسود قاتم مذهّب',
    swatchColor: '#09090b',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #18181b 0%, #09090b 55%, #000000 100%)',
    bgFallbackHex: '#050507',
    outerBorderColor: '#d4a64a',
    innerBorderRgba: 'rgba(245, 208, 110, 0.5)',
    goldPrimary: '#f7d577',
    goldSecondary: '#e2b144',
    stampGradient: 'radial-gradient(circle at 50% 40%, #fdf2d6 0%, #e7c682 60%, #bc9042 100%)',
    stampInk: '#09090b',
    stampOutline: '#dfba69',
    glowRgba: 'rgba(247, 213, 119, 0.34)',
  },
  turquoise: {
    id: 'turquoise',
    label: 'فيروزي مشرق',
    swatchColor: '#06b6d4',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #0e7490 0%, #0a4f63 55%, #052c38 100%)',
    bgFallbackHex: '#083f50',
    outerBorderColor: '#22d3ee',
    innerBorderRgba: 'rgba(103, 232, 249, 0.5)',
    goldPrimary: '#fde68a',
    goldSecondary: '#67e8f9',
    stampGradient: 'radial-gradient(circle at 50% 40%, #ecfeff 0%, #a5f3fc 60%, #22d3ee 100%)',
    stampInk: '#083344',
    stampOutline: '#67e8f9',
    glowRgba: 'rgba(34, 211, 238, 0.35)',
  },
  forest_green: {
    id: 'forest_green',
    label: 'أخضر ملكي نضر',
    swatchColor: '#16a34a',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #15803d 0%, #14532d 55%, #072c17 100%)',
    bgFallbackHex: '#0f4424',
    outerBorderColor: '#4ade80',
    innerBorderRgba: 'rgba(250, 204, 21, 0.48)',
    goldPrimary: '#fde047',
    goldSecondary: '#86efac',
    stampGradient: 'radial-gradient(circle at 50% 40%, #fefce8 0%, #dcfce7 60%, #86efac 100%)',
    stampInk: '#052e16',
    stampOutline: '#4ade80',
    glowRgba: 'rgba(74, 222, 128, 0.32)',
  },
  rose_pink: {
    id: 'rose_pink',
    label: 'وردي جميل فاخر',
    swatchColor: '#ec4899',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #be185d 0%, #831843 55%, #4a0d28 100%)',
    bgFallbackHex: '#73143b',
    outerBorderColor: '#f472b6',
    innerBorderRgba: 'rgba(251, 207, 232, 0.52)',
    goldPrimary: '#fde68a',
    goldSecondary: '#fbcfe8',
    stampGradient: 'radial-gradient(circle at 50% 40%, #fdf2f8 0%, #fbcfe8 60%, #f472b6 100%)',
    stampInk: '#500724',
    stampOutline: '#f9a8d4',
    glowRgba: 'rgba(244, 114, 182, 0.36)',
  },
  blossom_pink: {
    id: 'blossom_pink',
    label: 'زهري ناعم مشرق',
    swatchColor: '#f9a8d4',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #fff5f8 0%, #fce7f3 60%, #fbcfe8 100%)',
    bgFallbackHex: '#fdf2f8',
    outerBorderColor: '#be185d',
    innerBorderRgba: 'rgba(190, 24, 93, 0.42)',
    goldPrimary: '#9d174d',
    goldSecondary: '#db2777',
    stampGradient: 'radial-gradient(circle at 50% 40%, #ffffff 0%, #fce7f3 60%, #f9a8d4 100%)',
    stampInk: '#500724',
    stampOutline: '#db2777',
    glowRgba: 'rgba(219, 39, 119, 0.2)',
    isLight: true,
    textPrimary: '#500724',
    textSecondary: '#701a3c',
    textMuted: '#831843',
  },
  crimson: {
    id: 'crimson',
    label: 'عنابي ملكي فاخر',
    swatchColor: '#881337',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #4a1521 0%, #2b0b13 55%, #160509 100%)',
    bgFallbackHex: '#21080e',
    outerBorderColor: '#9f6b3c',
    innerBorderRgba: 'rgba(244, 196, 104, 0.45)',
    goldPrimary: '#f5cc6a',
    goldSecondary: '#e5b546',
    stampGradient: 'radial-gradient(circle at 50% 40%, #faebd4 0%, #e6c394 60%, #c28e50 100%)',
    stampInk: '#360a14',
    stampOutline: '#deb46e',
    glowRgba: 'rgba(245, 204, 106, 0.32)',
  },
  sapphire: {
    id: 'sapphire',
    label: 'كحلي ياقوتي ملكي',
    swatchColor: '#1e3a8a',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #152c4f 0%, #0b1930 55%, #050c18 100%)',
    bgFallbackHex: '#091528',
    outerBorderColor: '#4e6f9e',
    innerBorderRgba: 'rgba(228, 193, 102, 0.45)',
    goldPrimary: '#f2ce74',
    goldSecondary: '#d8b254',
    stampGradient: 'radial-gradient(circle at 50% 40%, #f5ead4 0%, #dec79e 60%, #b59764 100%)',
    stampInk: '#0d1f3d',
    stampOutline: '#d4b375',
    glowRgba: 'rgba(125, 211, 252, 0.28)',
  },
  emerald: {
    id: 'emerald',
    label: 'زمردي سلطاني مذهب',
    swatchColor: '#065f46',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #133b2b 0%, #0a241a 55%, #04120d 100%)',
    bgFallbackHex: '#081d15',
    outerBorderColor: '#4c7a5c',
    innerBorderRgba: 'rgba(232, 198, 106, 0.44)',
    goldPrimary: '#eed074',
    goldSecondary: '#d6b24c',
    stampGradient: 'radial-gradient(circle at 50% 40%, #f4e8c8 0%, #ddc48e 60%, #b39252 100%)',
    stampInk: '#09291c',
    stampOutline: '#cfb06a',
    glowRgba: 'rgba(110, 231, 183, 0.25)',
  },
  amethyst: {
    id: 'amethyst',
    label: 'أرجواني العرش والملوك',
    swatchColor: '#581c87',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #34184d 0%, #1e0d2e 55%, #0f0518 100%)',
    bgFallbackHex: '#180a26',
    outerBorderColor: '#7a5299',
    innerBorderRgba: 'rgba(238, 202, 114, 0.45)',
    goldPrimary: '#f5d278',
    goldSecondary: '#dfb554',
    stampGradient: 'radial-gradient(circle at 50% 40%, #f7e9d2 0%, #e0c498 60%, #ba935a 100%)',
    stampInk: '#250d38',
    stampOutline: '#d9b574',
    glowRgba: 'rgba(216, 180, 254, 0.28)',
  },
  bronze: {
    id: 'bronze',
    label: 'برونزي القلاع والسلّم',
    swatchColor: '#92400e',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #472b12 0%, #2b1808 55%, #160b03 100%)',
    bgFallbackHex: '#211206',
    outerBorderColor: '#9c6b30',
    innerBorderRgba: 'rgba(251, 191, 36, 0.45)',
    goldPrimary: '#fcd34d',
    goldSecondary: '#f59e0b',
    stampGradient: 'radial-gradient(circle at 50% 40%, #faecc8 0%, #e6c687 60%, #c29446 100%)',
    stampInk: '#2e1605',
    stampOutline: '#e0b35a',
    glowRgba: 'rgba(251, 191, 36, 0.3)',
  },
  teal: {
    id: 'teal',
    label: 'فيروزي التحدي الملكي',
    swatchColor: '#115e59',
    bgGradient: 'radial-gradient(ellipse at 50% 45%, #133c44 0%, #0b2328 55%, #051114 100%)',
    bgFallbackHex: '#091c20',
    outerBorderColor: '#487d82',
    innerBorderRgba: 'rgba(236, 201, 108, 0.44)',
    goldPrimary: '#f0cf72',
    goldSecondary: '#d8b250',
    stampGradient: 'radial-gradient(circle at 50% 40%, #f3e7cb 0%, #dbc392 60%, #b39256 100%)',
    stampInk: '#09252b',
    stampOutline: '#cfb06c',
    glowRgba: 'rgba(94, 234, 212, 0.25)',
  },
};

export interface GameCertificateThemeDefaults {
  paletteId: CertificatePaletteId;
  gameEmblem: string;
  stampTop: string;
  stampLine1: string;
  stampLine2: string;
  stampBottom: string;
  badgeSubtitle: string;
  reasonText: string;
  postmarkTitle: string;
}

/**
 * Returns game-specific vintage certificate texts AND distinct color palette based on current route or gameType
 */
export function getGameCertificateDefaults(
  pathname: string,
  opts?: {
    score?: number | string;
    isTeam?: boolean;
    stepsReached?: number;
    totalSteps?: number;
    totalTeams?: number;
  }
): GameCertificateThemeDefaults {
  const path = (pathname || '').toLowerCase();
  const hasScore =
    opts?.score !== undefined &&
    opts?.score !== '' &&
    opts?.score !== null &&
    Number(opts?.score) > 0;
  const scoreTxt = hasScore ? ` · الرصيد: ${opts?.score} نقطة` : '';

  if (path.includes('ladder')) {
    const stepsTxt =
      opts?.stepsReached && opts?.totalSteps
        ? `اجتياز ${opts.stepsReached} من ${opts.totalSteps} درجات`
        : 'بلوغ القمة الكاملة 100%';
    return {
      paletteId: 'bronze',
      gameEmblem: '🪜👑',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'سلّم المجد',
      stampLine2: 'والتحدي العلمي',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `المركز الأول · ${stepsTxt}`,
      reasonText: 'وذلك نظراً للتميز وبلوغ القمة باقتدار في مسابقة سلّم التحدي العلمي على',
      postmarkTitle: 'ROYAL LADDER CHAMPION',
    };
  }

  if (path.includes('daily-champion')) {
    return {
      paletteId: 'sapphire',
      gameEmblem: '⚡🏆',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'بطل التحدي',
      stampLine2: 'اليومي الحاسم',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: 'العلامة الكاملة (5 / 5) · تحدي الـ 20 ثانية',
      reasonText: 'وذلك نظراً للتميز وإحراز العلامة الكاملة تحت ضغط الوقت في تحدي بطل اليوم على',
      postmarkTitle: 'DAILY CHAMPION 5/5',
    };
  }

  if (path.includes('formula3d') || path.includes('auction')) {
    return {
      paletteId: 'crimson',
      gameEmblem: '🏎️🔥',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'سباق الفورمولا',
      stampLine2: 'والنيترو 2D',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `بطل حلبة الفورمولا 2D${scoreTxt}`,
      reasonText: 'وذلك نظراً للانطلاقة الصاروخية وتصدر سباق الفورمولا والنيترو 2D على',
      postmarkTitle: 'FORMULA 2D CHAMPION',
    };
  }

  if (path.includes('castles')) {
    return {
      paletteId: 'bronze',
      gameEmblem: '🏰⚔️',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'حرب القلاع',
      stampLine2: 'والحصون',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `القلعة الصامدة المنتصرة${hasScore ? ` · الصمود: ${opts?.score}%` : ''}`,
      reasonText: 'وذلك نظراً للصمود الأسطوري وحماية الحصن والانتصار في معركة القلاع على',
      postmarkTitle: 'CASTLE SIEGE VICTOR',
    };
  }

  if (path.includes('tug')) {
    return {
      paletteId: 'teal',
      gameEmblem: '🪢💪',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'تحدي الأبطال',
      stampLine2: 'شد الحبل',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `الفريق الحاسم في معركة شد الحبل${scoreTxt}`,
      reasonText: 'وذلك نظراً للتفوق الكاسح والتعاون المثمر وحسم منافسة شد الحبل على',
      postmarkTitle: 'TUG OF WAR CHAMPION',
    };
  }

  if (path.includes('vault')) {
    return {
      paletteId: 'emerald',
      gameEmblem: '💎🗝️',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'خزائن الكنوز',
      stampLine2: 'والجواهر',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `ملك الخزائن والجواهر${scoreTxt}`,
      reasonText: 'وذلك نظراً للذكاء الفائق وفتح خزائن الكنوز وجمع الجواهر العلمية على',
      postmarkTitle: 'TREASURE VAULT MASTER',
    };
  }

  if (path.includes('champions-arena') || path.includes('tasneem')) {
    return {
      paletteId: 'amethyst',
      gameEmblem: '👑⚔️',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'ساحة الأبطال',
      stampLine2: 'الكونتيسا تسنيم',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `الفوز المستحق في ساحة الأبطال${scoreTxt}`,
      reasonText: 'وذلك نظراً للقيادة الحكيمة والشجاعة والتفوق في مبارزات ساحة الأبطال (الكونتيسا تسنيم) على',
      postmarkTitle: 'CHAMPIONS ARENA COUNTESS TASNEEM',
    };
  }

  if (path.includes('crown') || path.includes('boxes')) {
    return {
      paletteId: 'amethyst',
      gameEmblem: '👑💎',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'تحدي التاج',
      stampLine2: 'والعرش الملكي',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `صاحب التاج والعرش الملكي${scoreTxt}`,
      reasonText: 'وذلك نظراً لاقتناص التاج الملكي والدفاع عن العرش بجدارة واستحقاق على',
      postmarkTitle: 'CROWN THRONE SOVEREIGN',
    };
  }

  if (path.includes('hotseat')) {
    return {
      paletteId: 'amethyst',
      gameEmblem: '🪑🔥',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'فرسان القمة',
      stampLine2: 'كرسي التحدي',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `بطل كرسي التحدي الساخن${scoreTxt}`,
      reasonText: 'وذلك نظراً للشجاعة الفائقة واجتياز مستويات كرسي التحدي الساخن على',
      postmarkTitle: 'HOT SEAT LEGEND',
    };
  }

  if (path.includes('speed')) {
    return {
      paletteId: 'crimson',
      gameEmblem: '💣⚡',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'تحدي السرعة',
      stampLine2: 'والبديهة',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `بطل السرعة والبديهة الخاطفة${scoreTxt}`,
      reasonText: 'وذلك نظراً لسرعة البديهة والتركيز العالي والصمود في تحدي السرعة على',
      postmarkTitle: 'SPEED & SURVIVAL HERO',
    };
  }

  if (path.includes('wheel')) {
    return {
      paletteId: 'teal',
      gameEmblem: '🎡🌟',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'نجوم التحدي',
      stampLine2: 'عجلة الحظ',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `المتصدر في مسابقة عجلة الحظ${scoreTxt}`,
      reasonText: 'وذلك نظراً للتألق والإجابات المتميزة في مسابقة عجلة الحظ التفاعلية على',
      postmarkTitle: 'WHEEL OF FORTUNE STAR',
    };
  }

  if (path.includes('steal')) {
    return {
      paletteId: 'teal',
      gameEmblem: '🎯⚡',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'تحدي الذكاء',
      stampLine2: 'سرقة النقاط',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `بطل التخطيط والحسم الذكي${scoreTxt}`,
      reasonText: 'وذلك نظراً للذكاء الاستراتيجي والتفوق الباهر في مسابقة سرقة النقاط على',
      postmarkTitle: 'POINT STEAL TACTICIAN',
    };
  }

  if (path.includes('confidence')) {
    return {
      paletteId: 'emerald',
      gameEmblem: '🛡️⭐',
      stampTop: 'منصة المسابقات التفاعلية',
      stampLine1: 'تحدي الشجاعة',
      stampLine2: 'رهان الثقة',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `بطل الثقة العالية والإتقان${scoreTxt}`,
      reasonText: 'وذلك نظراً للثقة العالية بالنفس والإجابات المتقنة في تحدي رهان الثقة على',
      postmarkTitle: 'CONFIDENCE WAGER MASTER',
    };
  }

  if (path.includes('monthly')) {
    return {
      paletteId: 'sapphire',
      gameEmblem: '📜🏅',
      stampTop: 'منصة الاختبارات التفاعلية',
      stampLine1: 'تفوق وامتياز',
      stampLine2: 'الاختبار الشهري',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `الأول في الاختبار الشهري الشامل${scoreTxt}`,
      reasonText: 'وذلك نظراً للتميز والتفوق الباهر في الاختبار الشهري الشامل على',
      postmarkTitle: 'MONTHLY EXAM TOP STAR',
    };
  }

  if (path.includes('final')) {
    return {
      paletteId: 'amethyst',
      gameEmblem: '🎓👑',
      stampTop: 'منصة الاختبارات التفاعلية',
      stampLine1: 'أبطال القمة',
      stampLine2: 'المراجعة النهائية',
      stampBottom: 'مستر محمد الجمال',
      badgeSubtitle: `وسام التفوق في المراجعة النهائية${scoreTxt}`,
      reasonText: 'وذلك نظراً للتميز والإتقان الشامل في اختبار المراجعة النهائية على',
      postmarkTitle: 'FINAL REVIEW CHAMPION',
    };
  }

  return {
    paletteId: 'espresso',
    gameEmblem: '🏆🌟',
    stampTop: 'منصة المسابقات التفاعلية',
    stampLine1: 'الأبطال المتفوقين',
    stampLine2: 'في المسابقات',
    stampBottom: 'مستر محمد الجمال',
    badgeSubtitle: `المركز الأول · تفوق وامتياز${scoreTxt}`,
    reasonText: 'وذلك نظراً للتميز والتفوق في الامتحانات الجزئية والمسابقات التفاعلية على',
    postmarkTitle: 'CERTIFIED QUIZ CHAMPION',
  };
}

export function formatVintageDateNumeric(d: Date = new Date()): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Exports the certificate DOM node from a fresh, unscaled 1040px offscreen clone
 * with embedded base64 @font-face CSS (Aref Ruqaa, Cinzel, Great Vibes),
 * guaranteeing identical desktop geometry and typography across all screen sizes and games.
 */
export async function exportCertificateElementToPng(
  node: HTMLElement,
  bgFallbackHex: string = '#1b130e'
): Promise<string> {
  ensureCertificateFontsLoaded();
  const embeddedCss = await getEmbeddedCertificateFontsCss();
  await waitForCertificateFontsReady();

  const targetWidth = 1040;
  const exportHost = document.createElement('div');
  exportHost.setAttribute('aria-hidden', 'true');
  exportHost.style.cssText = [
    'position: fixed',
    'left: -20000px',
    'top: 0',
    `width: ${targetWidth}px`,
    'margin: 0',
    'padding: 0',
    'overflow: visible',
    'pointer-events: none',
    'z-index: -1',
    'transform: none',
    'opacity: 1',
  ].join(';');

  const clone = node.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('style').forEach(el => el.remove());
  clone.style.width = `${targetWidth}px`;
  clone.style.minWidth = `${targetWidth}px`;
  clone.style.maxWidth = `${targetWidth}px`;
  clone.style.height = 'auto';
  clone.style.minHeight = '700px';
  clone.style.margin = '0';
  clone.style.transform = 'none';
  clone.style.direction = 'rtl';

  exportHost.appendChild(clone);
  document.body.appendChild(exportHost);

  try {
    await new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const targetHeight = Math.max(
      700,
      Math.ceil(clone.scrollHeight),
      Math.ceil(clone.getBoundingClientRect().height)
    );
    clone.style.height = `${targetHeight}px`;
    clone.style.minHeight = `${targetHeight}px`;

    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    return await toPng(clone, {
      width: targetWidth,
      height: targetHeight,
      pixelRatio: 2,
      backgroundColor: bgFallbackHex,
      fontEmbedCSS: embeddedCss || undefined,
      style: {
        width: `${targetWidth}px`,
        minWidth: `${targetWidth}px`,
        maxWidth: `${targetWidth}px`,
        height: `${targetHeight}px`,
        minHeight: `${targetHeight}px`,
        transform: 'none',
        margin: '0',
      },
    });
  } finally {
    exportHost.remove();
  }
}

export interface VintageCertificateCanvasProps {
  certRef: React.RefObject<HTMLDivElement | null>;
  id?: string;
  paletteId?: CertificatePaletteId;
  gameEmblem?: string;
  students: string[];
  stampTop: string;
  stampLine1: string;
  stampLine2: string;
  stampBottom: string;
  arabicHeaderTitle: string;
  introText: string;
  badgeSubtitle: string;
  reasonText: string;
  unitOrQuizTitle: string;
  wishingText: string;
  teacherSignature: string;
  teacherArabicName: string;
  dateStr: string;
  postmarkTitle?: string;
}

/**
 * The shared Vintage-Royal Studio Certificate Canvas
 * - Supports 7 distinct game-specific royal color palettes
 * - Uses authentic Ruqaa calligraphy ('Aref Ruqaa') for all Arabic certificate typography
 * - Fixed 1040px layout geometry so text NEVER wraps or overlaps on mobile or PNG export
 */
export function VintageCertificateCanvas({
  certRef,
  id = 'certificate-print-area',
  paletteId = 'espresso',
  gameEmblem = '🏆🌟',
  students,
  stampTop,
  stampLine1,
  stampLine2,
  stampBottom,
  arabicHeaderTitle,
  introText,
  badgeSubtitle,
  reasonText,
  unitOrQuizTitle,
  wishingText,
  teacherSignature,
  teacherArabicName,
  dateStr,
  postmarkTitle = 'CERTIFIED QUIZ CHAMPION',
}: VintageCertificateCanvasProps) {
  useEffect(() => {
    ensureCertificateFontsLoaded();
  }, []);

  const palette = CERTIFICATE_PALETTES[paletteId] || CERTIFICATE_PALETTES.espresso;
  const isLight = Boolean(palette.isLight);
  const inkPrimary = isLight ? (palette.textPrimary || '#0f172a') : '#ffffff';
  const inkHeading = isLight ? (palette.textPrimary || '#0f172a') : '#fcfaf5';
  const inkBody = isLight ? (palette.textSecondary || '#1e293b') : '#f5efe6';
  const inkMuted = isLight ? (palette.textMuted || '#475569') : '#d6cec2';
  const titleShadow = isLight
    ? '0 1px 2px rgba(15,23,42,0.12)'
    : '0 4px 14px rgba(0,0,0,0.85), 0 1px 0 rgba(255,255,255,0.2)';
  const arabicTitleShadow = isLight
    ? '0 1px 2px rgba(15,23,42,0.1)'
    : '0 3px 12px rgba(0,0,0,0.9)';
  const bodyShadow = isLight ? 'none' : '0 2px 8px rgba(0,0,0,0.85)';
  const studentNameShadow = isLight
    ? `0 2px 10px ${palette.glowRgba}`
    : `0 5px 18px rgba(0,0,0,0.95), 0 0 24px ${palette.glowRgba}`;
  const studentSubShadow = isLight ? 'none' : '0 4px 14px rgba(0,0,0,0.95)';
  const displayStudents = students.length > 0 ? students : ['اسم الطالب المكرم'];
  const ruqaaFont = "'Aref Ruqaa', 'Amiri', serif";
  const isLongQuizTitle = (unitOrQuizTitle || '').length > 36;
  const singleStudentLen = (displayStudents[0] || '').length;
  const singleStudentFontSize =
    singleStudentLen > 36 ? 27 : singleStudentLen > 26 ? 33 : singleStudentLen > 18 ? 40 : 48;
  const twoStudentMaxLen = Math.max(
    (displayStudents[0] || '').length,
    (displayStudents[1] || '').length
  );
  const twoStudentFontSize =
    twoStudentMaxLen > 22 ? 25 : twoStudentMaxLen > 14 ? 30 : 36;
  const multiStudentFontSize = displayStudents.length > 4 ? 24 : 29;
  const sigLen = (teacherSignature || 'Mohamed Elgammal').length;
  const sigFontSize = sigLen > 32 ? 22 : sigLen > 22 ? 27 : 34;

  return (
    <div
      ref={certRef}
      id={id}
      dir="rtl"
      className="rounded-2xl shadow-2xl relative flex flex-col justify-between overflow-hidden select-none shrink-0"
      style={{
        width: '1040px',
        minWidth: '1040px',
        maxWidth: '1040px',
        minHeight: '700px',
        direction: 'rtl',
        background: palette.bgGradient,
        color: inkBody,
        border: `3px solid ${palette.outerBorderColor}`,
        fontFamily: ruqaaFont,
        boxSizing: 'border-box',
      }}
    >
      {/* 1. VINTAGE ARCHITECTURAL & STUDIO BACKGROUND LAYER (NO PERSON PHOTO) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
        <div
          className="absolute inset-0 opacity-35"
          style={{
            backgroundImage: isLight
              ? 'linear-gradient(90deg, rgba(180,134,11,0.08) 1px, transparent 1px), linear-gradient(0deg, rgba(180,134,11,0.07) 1px, transparent 1px)'
              : 'linear-gradient(90deg, rgba(212,175,55,0.06) 1px, transparent 1px), linear-gradient(0deg, rgba(212,175,55,0.05) 1px, transparent 1px)',
            backgroundSize: '80px 80px',
          }}
        />

        {/* Outer Ornate Antique Gold Frame Border */}
        <div
          className="absolute inset-3.5 rounded-xl pointer-events-none"
          style={{
            border: `1.5px solid ${palette.innerBorderRgba}`,
            boxShadow: isLight
              ? 'inset 0 0 36px rgba(180, 140, 60, 0.14)'
              : 'inset 0 0 50px rgba(0,0,0,0.75)',
          }}
        />
        <div
          className="absolute inset-5 rounded-lg pointer-events-none"
          style={{
            border: `1px solid ${isLight ? palette.innerBorderRgba : 'rgba(218, 180, 95, 0.2)'}`,
          }}
        />

        {/* Top-Right Vintage Gilded Picture Frame Molding */}
        <svg
          className="absolute -top-6 -right-6 w-72 h-56 opacity-[0.14]"
          style={{ color: palette.goldPrimary }}
          viewBox="0 0 300 240"
          fill="none"
        >
          <rect x="20" y="20" width="260" height="190" stroke="currentColor" strokeWidth="10" />
          <rect x="34" y="34" width="232" height="162" stroke="currentColor" strokeWidth="3" strokeDasharray="8 4" />
          <rect x="44" y="44" width="212" height="142" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="20" cy="210" r="12" fill="currentColor" />
          <circle cx="280" cy="210" r="12" fill="currentColor" />
        </svg>

        {/* Left Background Antique Gramophone Silhouette */}
        <svg
          className="absolute bottom-10 left-8 w-68 h-76 opacity-[0.12]"
          style={{ color: palette.goldPrimary }}
          viewBox="0 0 260 300"
          fill="none"
        >
          <path
            d="M70 45 C135 20, 210 55, 225 125 C175 145, 115 130, 75 95 Z"
            stroke="currentColor"
            strokeWidth="4"
            fill="currentColor"
            fillOpacity="0.18"
          />
          <path d="M73 70 C130 55, 185 75, 215 110" stroke="currentColor" strokeWidth="1.8" />
          <path d="M74 82 C125 78, 175 95, 205 122" stroke="currentColor" strokeWidth="1.8" />
          <ellipse cx="70" cy="70" rx="18" ry="32" transform="rotate(-15 70 70)" stroke="currentColor" strokeWidth="4" />
          <path d="M210 125 C230 155, 215 190, 175 198" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
          <ellipse cx="135" cy="202" rx="68" ry="12" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="3" />
          <rect x="55" y="212" width="160" height="58" rx="6" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="4" />
          <rect x="68" y="224" width="134" height="34" rx="3" stroke="currentColor" strokeWidth="2" />
          <line x1="42" y1="272" x2="228" y2="272" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
        </svg>

        {/* Right Background Antique Scholarly Globe & Books Silhouette */}
        <svg
          className="absolute bottom-12 right-10 w-60 h-68 opacity-[0.11]"
          style={{ color: palette.goldPrimary }}
          viewBox="0 0 240 260"
          fill="none"
        >
          <circle cx="120" cy="105" r="52" stroke="currentColor" strokeWidth="3.5" fill="currentColor" fillOpacity="0.12" />
          <ellipse cx="120" cy="105" rx="26" ry="52" stroke="currentColor" strokeWidth="2" />
          <line x1="68" y1="105" x2="172" y2="105" stroke="currentColor" strokeWidth="2" />
          <path d="M76 80 Q120 92 164 80" stroke="currentColor" strokeWidth="1.5" />
          <path d="M76 130 Q120 118 164 130" stroke="currentColor" strokeWidth="1.5" />
          <path d="M120 40 A66 66 0 0 1 120 170" stroke="currentColor" strokeWidth="5" />
          <line x1="120" y1="170" x2="120" y2="205" stroke="currentColor" strokeWidth="6" />
          <path d="M85 205 H155" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
          <rect x="45" y="210" width="150" height="18" rx="3" stroke="currentColor" strokeWidth="3" fill="currentColor" fillOpacity="0.2" />
          <rect x="35" y="230" width="170" height="20" rx="3" stroke="currentColor" strokeWidth="3" fill="currentColor" fillOpacity="0.25" />
        </svg>
      </div>

      {/* 2. MAIN FOREGROUND CONTENT AREA */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-between px-11 pt-7 pb-7 text-center">
        
        {/* ══════════ TOP HEADER: VINTAGE ENGLISH TITLE + TILTED PARCHMENT POSTAGE STAMP ══════════ */}
        <div className="relative w-full flex flex-col items-center">
          
          {/* Tilted Vintage Parchment Stamp & Wavy Postal Lines (Safely contained on top-left margin) */}
          <div
            className="absolute top-0 left-3 flex items-center pointer-events-none z-20"
            dir="ltr"
          >
            {/* Wavy Postal Cancellation Lines extending left */}
            <svg
              className="w-20 h-20 -mr-3 opacity-75 drop-shadow-md shrink-0"
              style={{ color: palette.goldSecondary }}
              viewBox="0 0 100 80"
              fill="none"
            >
              <path d="M2 14 Q 18 4, 34 14 T 66 14 T 98 14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M2 28 Q 18 18, 34 28 T 66 28 T 98 28" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M2 42 Q 18 32, 34 42 T 66 42 T 98 42" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M2 56 Q 18 46, 34 56 T 66 56 T 98 56" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="8" y1="68" x2="90" y2="64" stroke="currentColor" strokeWidth="3" />
              <line x1="12" y1="74" x2="84" y2="71" stroke="currentColor" strokeWidth="2" />
            </svg>

            {/* The Tilted Perforated Aged Parchment Stamp */}
            <div
              className="relative p-2 flex flex-col items-center justify-between text-center shrink-0 overflow-hidden"
              style={{
                width: '162px',
                maxWidth: '162px',
                minHeight: '148px',
                transform: 'rotate(-7deg)',
                background: palette.stampGradient,
                border: `3px dashed ${palette.stampInk}`,
                outline: `3px solid ${palette.stampOutline}`,
                boxShadow: isLight
                  ? 'inset 0 0 14px rgba(40,25,12,0.22), 0 6px 16px rgba(15,23,42,0.18)'
                  : 'inset 0 0 18px rgba(40,25,12,0.5), 0 10px 24px rgba(0,0,0,0.8)',
                color: palette.stampInk,
              }}
              dir="rtl"
            >
              <div
                className="w-full h-full px-1.5 py-1.5 flex flex-col items-center justify-between gap-1 overflow-hidden"
                style={{ border: `1px solid ${palette.stampInk}66` }}
              >
                <div
                  className="text-[10px] font-bold pb-0.5 w-full flex items-center justify-center gap-1 leading-tight"
                  style={{
                    fontFamily: ruqaaFont,
                    borderBottom: `1px solid ${palette.stampInk}44`,
                  }}
                >
                  <span className="shrink-0">{gameEmblem}</span>
                  <span className="truncate">{stampTop}</span>
                </div>

                {/* Ruqaa Game Stamp Lines constrained cleanly inside stamp frame */}
                <div
                  className="py-1 px-1 w-full flex flex-col items-center justify-center gap-0.5"
                  style={{
                    fontFamily: ruqaaFont,
                    transform: 'rotate(-4deg)',
                  }}
                >
                  <div
                    className="text-[19px] font-bold w-full text-center break-words"
                    style={{ lineHeight: 1.28, color: palette.stampInk }}
                  >
                    {stampLine1}
                  </div>
                  <div
                    className="text-[18px] font-bold w-full text-center break-words"
                    style={{ lineHeight: 1.28, color: palette.stampInk }}
                  >
                    {stampLine2}
                  </div>
                </div>

                <div
                  className="text-[10px] font-bold pt-0.5 w-full truncate text-center leading-tight"
                  style={{
                    fontFamily: ruqaaFont,
                    borderTop: `1px solid ${palette.stampInk}44`,
                  }}
                >
                  {stampBottom}
                </div>
              </div>
            </div>
          </div>

          {/* English Main Title Block with horizontal safe-zone from left stamp */}
          <div dir="ltr" className="w-full px-[230px] flex flex-col items-center z-10 min-h-[126px] justify-center">
            <div
              className="text-[46px] font-black uppercase leading-none tracking-[0.06em] whitespace-nowrap"
              style={{
                fontFamily: "'Cinzel', Georgia, serif",
                color: inkHeading,
                textShadow: titleShadow,
              }}
            >
              CERTIFICATE
            </div>

            {/* Golden Ornamental "of" Bar */}
            <div className="flex items-center justify-center gap-3 w-[380px] my-1.5">
              <span className="text-xs shrink-0" style={{ color: palette.goldSecondary }}>•✦</span>
              <div
                className="h-[2.5px] flex-1 rounded-full"
                style={{
                  background: `linear-gradient(90deg, transparent, ${palette.goldPrimary}, ${palette.goldSecondary})`,
                }}
              />
              <span
                className="text-[22px] italic font-bold px-1 leading-none shrink-0"
                style={{ fontFamily: "Georgia, 'Amiri', serif", color: palette.goldPrimary }}
              >
                of
              </span>
              <div
                className="h-[2.5px] flex-1 rounded-full"
                style={{
                  background: `linear-gradient(270deg, transparent, ${palette.goldPrimary}, ${palette.goldSecondary})`,
                }}
              />
              <span className="text-xs shrink-0" style={{ color: palette.goldSecondary }}>✦•</span>
            </div>

            <div
              className="text-[40px] font-black uppercase leading-none tracking-[0.05em] whitespace-nowrap"
              style={{
                fontFamily: "'Cinzel', Georgia, serif",
                color: inkHeading,
                textShadow: titleShadow,
              }}
            >
              ACHIEVEMENT
            </div>
          </div>

          {/* Arabic Calligraphic Title in Ruqaa: شهادة إنجاز وتكريم */}
          <h2
            className="text-[40px] font-bold mt-4 mb-1 px-12 max-w-[760px] text-center break-words"
            style={{
              fontFamily: ruqaaFont,
              color: palette.goldPrimary,
              lineHeight: 1.38,
              textShadow: arabicTitleShadow,
              textWrap: 'initial',
            }}
          >
            {arabicHeaderTitle || 'شهادة إنجاز وتكريم'}
          </h2>

          {/* Symmetrical Vintage Golden Scroll Flourish */}
          <div className="w-[380px] h-8 my-0.5 flex items-center justify-center shrink-0">
            <svg
              viewBox="0 0 400 44"
              fill="none"
              className={`w-full h-full ${isLight ? '' : 'drop-shadow-[0_3px_6px_rgba(0,0,0,0.8)]'}`}
              style={{ color: palette.goldSecondary }}
            >
              <path d="M200 6 L205 16 L200 22 L195 16 Z" fill="currentColor" />
              <path d="M192 12 C188 16, 190 22, 196 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M208 12 C212 16, 210 22, 204 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <circle cx="200" cy="4" r="2.2" fill="currentColor" />
              <circle cx="189" cy="10" r="1.8" fill="currentColor" />
              <circle cx="211" cy="10" r="1.8" fill="currentColor" />
              <path
                d="M192 22 C155 12, 85 10, 38 22 C20 27, 16 38, 28 40 C38 41, 44 33, 36 29 C30 26, 25 31, 29 35"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M208 22 C245 12, 315 10, 362 22 C380 27, 384 38, 372 40 C362 41, 356 33, 364 29 C370 26, 375 31, 371 35"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path d="M140 20 Q200 30 260 20" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.7" />
            </svg>
          </div>
        </div>

        {/* ══════════ MIDDLE SECTION: SAFE-ZONED INTRO, STUDENT NAME(S), POSTMARK SEAL & REASON ══════════ */}
        <div className="relative w-full flex-1 flex flex-col items-center justify-center py-2 px-[138px]">
          
          {/* Tilted Circular Postmark Stamp positioned safely in the right margin gutter */}
          <div
            className="absolute top-2 right-2 w-[120px] h-[120px] pointer-events-none opacity-40 z-0"
            style={{ transform: 'rotate(-14deg)', color: palette.goldPrimary }}
            dir="ltr"
          >
            <svg viewBox="0 0 140 140" className="w-full h-full">
              <circle cx="70" cy="70" r="64" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="8 3" />
              <circle cx="70" cy="70" r="58" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="70" cy="70" r="38" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <line x1="14" y1="54" x2="126" y2="54" stroke="currentColor" strokeWidth="1.5" />
              <line x1="14" y1="86" x2="126" y2="86" stroke="currentColor" strokeWidth="1.5" />
              <text x="70" y="30" textAnchor="middle" fill="currentColor" fontSize="8.5" fontWeight="bold" letterSpacing="1.5">
                ★ QUIZMASTER ★
              </text>
              <text x="70" y="45" textAnchor="middle" fill="currentColor" fontSize="6.5" fontWeight="bold">
                {postmarkTitle}
              </text>
              <text x="70" y="68" textAnchor="middle" fill="currentColor" fontSize="9.5" fontWeight="bold">
                APPROVED SEAL
              </text>
              <text x="70" y="81" textAnchor="middle" fill="currentColor" fontSize="8" fontFamily="monospace" fontWeight="bold">
                {dateStr}
              </text>
              <text x="70" y="106" textAnchor="middle" fill="currentColor" fontSize="8" fontWeight="bold">
                معتمد رسمياً · أبطال التفوق
              </text>
              <text x="70" y="120" textAnchor="middle" fill="currentColor" fontSize="9" fontWeight="bold">
                ★ ★ ★
              </text>
            </svg>
          </div>

          {/* Intro Line in Ruqaa: نمنحها بكل فخر واعتزاز لـ */}
          <p
            className="text-[26px] font-bold mb-1.5 relative z-10 max-w-full text-center break-words"
            style={{
              fontFamily: ruqaaFont,
              color: inkBody,
              lineHeight: 1.4,
              textShadow: bodyShadow,
            }}
          >
            {introText || 'نمنحها بكل فخر واعتزاز لـ'}
          </p>

          {/* Student / Winner Name(s) in Bold Radiant Calligraphic Ruqaa (Auto-scaled & wrap-safe) */}
          <div className="w-full my-1.5 relative z-10 flex items-center justify-center">
            {displayStudents.length <= 1 ? (
              <div
                className="font-bold px-3 py-1 max-w-full text-center break-words"
                style={{
                  fontSize: `${singleStudentFontSize}px`,
                  fontFamily: ruqaaFont,
                  color: inkPrimary,
                  lineHeight: 1.38,
                  textShadow: studentNameShadow,
                }}
              >
                {displayStudents[0]}
              </div>
            ) : displayStudents.length === 2 ? (
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 py-1 max-w-full">
                {displayStudents.map((stName, idx) => (
                  <React.Fragment key={idx}>
                    <span
                      className="font-bold text-center break-words max-w-[300px]"
                      style={{
                        fontSize: `${twoStudentFontSize}px`,
                        fontFamily: ruqaaFont,
                        color: inkPrimary,
                        lineHeight: 1.38,
                        textShadow: studentSubShadow,
                      }}
                    >
                      {stName}
                    </span>
                    {idx === 0 && (
                      <span className="text-2xl font-bold shrink-0" style={{ color: palette.goldPrimary }}>
                        ✦
                      </span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 max-w-full mx-auto py-1">
                {displayStudents.map((stName, idx) => (
                  <React.Fragment key={idx}>
                    <span
                      className="font-bold text-center break-words px-1"
                      style={{
                        fontSize: `${multiStudentFontSize}px`,
                        fontFamily: ruqaaFont,
                        color: inkPrimary,
                        lineHeight: 1.38,
                        textShadow: studentSubShadow,
                      }}
                    >
                      {stName}
                    </span>
                    {idx < displayStudents.length - 1 && (
                      <span className="text-lg font-bold shrink-0" style={{ color: palette.goldPrimary }}>
                        ✦
                      </span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>

          {/* Subtitle / Governorate / Score Line in Ruqaa */}
          {badgeSubtitle && (
            <div
              className="text-[21px] font-bold mt-1 mb-1.5 relative z-10 max-w-full text-center break-words"
              style={{
                fontFamily: ruqaaFont,
                color: palette.goldPrimary,
                lineHeight: 1.45,
                textShadow: bodyShadow,
              }}
            >
              {badgeSubtitle}
            </div>
          )}

          {/* Reason Line in Ruqaa: وذلك نظراً للتميز في ... */}
          <p
            className="text-[25px] font-bold max-w-full mx-auto mt-1 mb-1.5 relative z-10 text-center break-words"
            style={{
              fontFamily: ruqaaFont,
              color: inkBody,
              lineHeight: 1.55,
              textShadow: bodyShadow,
            }}
          >
            {reasonText}
          </p>

          {/* Highlighted Subject / Quiz / Unit Name in Ruqaa + Cinzel */}
          <div
            dir="auto"
            className={`${
              isLongQuizTitle ? 'text-[28px]' : 'text-[35px]'
            } font-bold uppercase tracking-wide my-1.5 px-2 max-w-full mx-auto relative z-10 text-center break-words`}
            style={{
              fontFamily: `${ruqaaFont}, 'Cinzel', serif`,
              color: palette.goldPrimary,
              lineHeight: 1.45,
              textShadow: arabicTitleShadow,
            }}
          >
            {unitOrQuizTitle || 'UNIT ONE'}
          </div>

          {/* Wishing Line in Ruqaa: مع تمنياتنا بدوام التميز والتفوق */}
          <div
            className="text-[23px] font-bold mt-1.5 relative z-10 max-w-full text-center break-words"
            style={{
              fontFamily: ruqaaFont,
              color: inkBody,
              lineHeight: 1.45,
              textShadow: bodyShadow,
            }}
          >
            {wishingText}
          </div>
        </div>

        {/* ══════════ BOTTOM FOOTER: 3-COLUMN LOCKED GRID SO SIGNATURE & BRANDS NEVER COLLIDE ══════════ */}
        <div
          className="relative w-full grid grid-cols-[220px_1fr_220px] items-end gap-3 pt-4 z-10"
          dir="ltr"
        >
          {/* Bottom-Left: Clean Geometric Monogram Emblem */}
          <div className="flex flex-col items-start justify-end justify-self-start min-w-0">
            <div className="flex flex-col items-center">
              <div
                className="w-9 h-9 border-2 flex items-center justify-center font-black text-lg tracking-tighter leading-none shadow-md"
                style={{ borderColor: isLight ? inkPrimary : 'rgba(255,255,255,0.9)', color: inkPrimary }}
              >
                QM
              </div>
              <span
                className="text-[8px] font-bold tracking-[0.22em] uppercase mt-1 whitespace-nowrap"
                style={{ color: inkMuted }}
              >
                ELGAMMAL
              </span>
            </div>
          </div>

          {/* Bottom-Center: Handwritten Cursive Signature + Numeric Vintage Date */}
          <div className="flex flex-col items-center justify-center px-3 min-w-0">
            <div
              dir="ltr"
              className="select-none mb-1 max-w-full text-center break-words"
              style={{
                fontSize: `${sigFontSize}px`,
                fontFamily: `'Great Vibes', ${ruqaaFont}, cursive`,
                color: inkPrimary,
                lineHeight: 1.25,
                textShadow: bodyShadow,
                transform: 'rotate(-2deg)',
              }}
            >
              {teacherSignature || 'Mohamed Elgammal'}
            </div>
            <div
              dir="ltr"
              className="text-[17px] font-bold tracking-[0.14em] whitespace-nowrap"
              style={{
                fontFamily: "'Cinzel', Georgia, serif",
                color: palette.goldPrimary,
                lineHeight: 1.2,
                textShadow: bodyShadow,
              }}
            >
              {dateStr}
            </div>
          </div>

          {/* Bottom-Right: Brand Lockup with 3 Slanted Bars */}
          <div className="flex items-center justify-end gap-2.5 text-left justify-self-end min-w-0">
            <div className="flex flex-col gap-1 shrink-0">
              <span className="w-7 h-2 rounded-full bg-[#10b981] -rotate-12 block shadow-xs" />
              <span className="w-7 h-2 rounded-full bg-[#6366f1] -rotate-12 block shadow-xs" />
              <span className="w-7 h-2 rounded-full bg-[#06b6d4] -rotate-12 block shadow-xs" />
            </div>
            <div className="leading-tight min-w-0">
              <div
                className="text-[17px] font-black tracking-wider uppercase whitespace-nowrap"
                style={{ fontFamily: "'Cinzel', 'Cairo', sans-serif", color: inkPrimary }}
              >
                QUIZMASTER
              </div>
              <div
                className="text-[12px] font-bold truncate max-w-[165px]"
                dir="rtl"
                style={{ fontFamily: ruqaaFont, color: palette.goldPrimary }}
              >
                {teacherArabicName}
              </div>
              <div className="text-[9px] font-mono tracking-wide whitespace-nowrap" style={{ color: inkMuted }}>
                smartboard-quiz.app
              </div>
            </div>
          </div>

        </div>

      </div>
    </div>
  );
}

/**
 * Reusable Color Palette Picker Bar for all Certificate Modals
 */
export function CertificatePalettePicker({
  selected,
  onSelect,
}: {
  selected: CertificatePaletteId;
  onSelect: (id: CertificatePaletteId) => void;
}) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[11px] font-bold text-amber-300 ml-1">🎨 لون الشهادة:</span>
      {(Object.values(CERTIFICATE_PALETTES) as CertificatePaletteConfig[]).map(p => {
        const active = selected === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelect(p.id)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
              active
                ? 'border-amber-600 bg-amber-500 text-slate-950 shadow-sm scale-102'
                : 'border-[rgb(var(--c-border))] surface text-[rgb(var(--c-text))] hover:border-amber-500'
            }`}
          >
            <span
              className="w-3.5 h-3.5 rounded-full border border-slate-400/90 shrink-0 shadow-xs"
              style={{ backgroundColor: p.swatchColor }}
            />
            <span className="whitespace-nowrap">{p.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Width-only responsive wrapper for VintageCertificateCanvas.
 * Scales strictly by container WIDTH (never viewport height), so opening the mobile/smartboard
 * virtual keyboard or typing text NEVER zooms, shrinks, or shifts the screen.
 */
export function ScaledCertificatePreview({
  children,
}: {
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number>(1);
  const [contentHeight, setContentHeight] = useState<number>(710);
  const lastWidthRef = useRef<number>(0);

  useEffect(() => {
    const el = containerRef.current;
    const innerEl = contentRef.current;
    if (!el) return;

    const recalc = () => {
      const w = el.clientWidth;
      if (w && Math.abs(w - lastWidthRef.current) >= 4) {
        lastWidthRef.current = w;
        const available = Math.max(260, w - 16);
        setScale(Math.min(1, available / 1040));
      }
      if (innerEl) {
        const h = Math.max(700, Math.ceil(innerEl.scrollHeight || innerEl.offsetHeight || 700));
        setContentHeight(prev => (Math.abs(prev - h) >= 2 ? h : prev));
      }
    };

    recalc();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(recalc);
      ro.observe(el);
      if (innerEl) ro.observe(innerEl);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', recalc);
    return () => window.removeEventListener('resize', recalc);
  }, []);

  const scaledW = Math.round(1040 * scale);
  const scaledH = Math.round(Math.max(700, contentHeight) * scale);

  return (
    <div
      ref={containerRef}
      className="w-full flex items-start justify-center p-2 sm:p-5 bg-[#0d0906] print:p-0 print:bg-white print:block"
    >
      <div
        dir="ltr"
        className="relative overflow-hidden shrink-0 print:!w-auto print:!h-auto print:overflow-visible"
        style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
      >
        <div
          ref={contentRef}
          className="origin-top-left print:!transform-none"
          style={{
            width: '1040px',
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function CertificateModal({
  isOpen,
  onClose,
  winnerName,
  quizTitle = 'UNIT ONE',
  score,
  isTeam = true,
  gameType,
}: CertificateModalProps) {
  const routePath = typeof window !== 'undefined' ? window.location.pathname : '';
  const defaults = getGameCertificateDefaults(gameType || routePath, { score, isTeam });

  const [paletteId, setPaletteId] = useState<CertificatePaletteId>(defaults.paletteId);
  const [studentList, setStudentList] = useState<string[]>(() => {
    const parsed = parseStudentNames(winnerName);
    return parsed.length > 0 ? parsed.slice(0, 7) : ['الاء حماده محمد سيد'];
  });

  const [customTitle, setCustomTitle] = useState(quizTitle || 'UNIT ONE');
  const [badgeSubtitle, setBadgeSubtitle] = useState(defaults.badgeSubtitle);
  const [customDate, setCustomDate] = useState<string>(() => formatVintageDateNumeric(new Date()));
  const [certificateTitle, setCertificateTitle] = useState('شهادة إنجاز وتكريم');
  const [introText, setIntroText] = useState('نمنحها بكل فخر واعتزاز لـ');
  const [appreciationText, setAppreciationText] = useState(defaults.reasonText);
  const [wishingText, setWishingText] = useState('مع تمنياتنا بدوام التميز والتفوق');
  const [stampLine1, setStampLine1] = useState(defaults.stampLine1);
  const [stampLine2, setStampLine2] = useState(defaults.stampLine2);
  const [teacherName, setTeacherName] = useState('مستر محمد الجمال');
  const [teacherSignature, setTeacherSignature] = useState('Mohamed Elgammal');
  const [showAdvancedEdit, setShowAdvancedEdit] = useState(false);

  const [isSharingImage, setIsSharingImage] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const certRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) ensureCertificateFontsLoaded();
  }, [isOpen]);

  if (!isOpen) return null;

  const activePalette = CERTIFICATE_PALETTES[paletteId] || CERTIFICATE_PALETTES.espresso;
  const activeStudents = studentList.map(s => s.trim()).filter(Boolean);
  const displayStudents = activeStudents.length > 0 ? activeStudents : ['اسم الطالب المكرم'];

  const handleAddStudent = () => {
    if (studentList.length < 7) {
      setStudentList([...studentList, '']);
    }
  };

  const handleUpdateStudent = (index: number, val: string) => {
    const updated = [...studentList];
    updated[index] = val;
    setStudentList(updated);
  };

  const handleRemoveStudent = (index: number) => {
    if (studentList.length > 1) {
      setStudentList(studentList.filter((_, i) => i !== index));
    }
  };

  const handlePrint = () => {
    window.print();
  };

  /**
   * Generates high-res image of the certificate and sends as image to WhatsApp
   */
  const handleShareImageToWhatsApp = async () => {
    if (!certRef.current) return;
    setIsSharingImage(true);
    setShareFeedback(null);

    try {
      const dataUrl = await exportCertificateElementToPng(
        certRef.current,
        activePalette.bgFallbackHex
      );

      const primaryName = displayStudents[0] || 'بطل';
      const fileName = `شهادة_إنجاز_${primaryName.replace(/\s+/g, '_')}.png`;

      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: 'image/png' });

      let sharedViaNative = false;

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `شهادة إنجاز وتكريم - ${displayStudents.join(' ، ')}`,
            text: `🏆 شهادة إنجاز وتكريم للمتميزين: ${displayStudents.join(' ، ')} ✨\n🎯 على: ${customTitle}\n⭐ إشراف: ${teacherName}\n📅 التاريخ: ${customDate}`,
          });
          sharedViaNative = true;
          setShareFeedback('تمت مشاركة الشهادة بنجاح! ✨');
          setTimeout(() => setShareFeedback(null), 3000);
        } catch (shareErr: any) {
          console.warn('Native share dismissed or not allowed:', shareErr);
        }
      }

      if (!sharedViaNative) {
        const link = document.createElement('a');
        link.download = fileName;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        try {
          if (navigator.clipboard && window.ClipboardItem) {
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob }),
            ]);
          }
        } catch {
          // ignore clipboard errors safely
        }

        const caption = `🏆 *شهادة إنجاز وتكريم للمتميزين: ${displayStudents.join(' ، ') || 'الأبطال'}* 🏆\n🎖️ ${badgeSubtitle}\n🎯 على: ${customTitle}\n⭐ إشراف: ${teacherName}\n📅 التاريخ: ${customDate}\n✨ تم حفظ صورة الشهادة بجهازك لإرسالها!`;
        shareToWhatsApp(caption);

        setShareFeedback('تم حفظ صورة الشهادة بجودة عالية وفتح واتساب لإرسالها! 📥📲');
        setTimeout(() => setShareFeedback(null), 4000);
      }
    } catch (err) {
      console.error('Error sharing certificate image:', err);
      const fallbackText = formatCertificateForWhatsApp({
        name: displayStudents.join(' ، '),
        customTitle,
        teacherName,
        appreciationText,
        score,
        dateStr: customDate,
        isTeam,
      });
      shareToWhatsApp(fallbackText);
    } finally {
      setIsSharingImage(false);
    }
  };

  /**
   * Save / Download certificate as a PNG Image file
   */
  const handleDownloadImage = async () => {
    if (!certRef.current) return;
    setIsDownloading(true);
    try {
      const dataUrl = await exportCertificateElementToPng(
        certRef.current,
        activePalette.bgFallbackHex
      );
      const primaryName = displayStudents[0] || 'بطل';
      const link = document.createElement('a');
      link.download = `شهادة_إنجاز_${primaryName.replace(/\s+/g, '_')}.png`;
      link.href = dataUrl;
      link.click();
      setShareFeedback('تم حفظ صورة الشهادة الفاخرة في جهازك بنجاح! 📥');
      setTimeout(() => setShareFeedback(null), 3000);
    } catch (err) {
      console.error('Error downloading certificate image:', err);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/92 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-hidden print:p-0 print:bg-white print:static print:z-auto">
      <div className="w-full max-w-5xl h-full sm:h-auto sm:max-h-[92svh] bg-[rgb(var(--c-surface))] sm:rounded-3xl border-0 sm:border border-amber-600/40 shadow-2xl overflow-hidden flex flex-col print:max-h-none print:h-auto print:shadow-none print:border-none print:bg-white print:w-full print:max-w-none">
        
        {/* Header Toolbar (Hidden during print) */}
        <div className="shrink-0 p-3 sm:p-4 border-b border-[rgb(var(--c-border))] flex items-center justify-between gap-3 bg-[rgb(var(--c-surface2))] print:hidden flex-wrap">
          <div className="flex items-center gap-2.5 text-[rgb(var(--c-text))]">
            <span className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold">
              <Icon name="Award" size={20} />
            </span>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold">
                شهادة إنجاز وتكريم بخط الرقعة الأصيل {defaults.gameEmblem}
              </h2>
              <p className="text-[11px] text-[rgb(var(--c-muted))]">
                لون الشهادة مخصص تلقائياً للعبتك ({activePalette.label}) مع إمكانية التبديل الفوري بين {Object.keys(CERTIFICATE_PALETTES).length} لوناً ملكياً ومشرقاً
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* WhatsApp Image Share Button */}
            <button
              type="button"
              onClick={handleShareImageToWhatsApp}
              disabled={isSharingImage}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display text-xs sm:text-sm font-bold shadow-md cursor-pointer active:scale-95 transition-all disabled:opacity-50"
              title="إرسال الشهادة كصورة مباشرة إلى واتساب"
            >
              {isSharingImage ? (
                <Icon name="RefreshCw" size={16} className="animate-spin" />
              ) : (
                <Icon name="Share2" size={16} />
              )}
              <span>{isSharingImage ? 'جارٍ تحضير الصورة...' : 'إرسال الشهادة كصورة للواتساب 📲'}</span>
            </button>

            {/* Download Image Button */}
            <button
              type="button"
              onClick={handleDownloadImage}
              disabled={isDownloading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-amber-500 font-display text-xs sm:text-sm font-bold transition-all cursor-pointer disabled:opacity-50"
              title="حفظ الشهادة كصورة PNG عالية الجودة بجهازك"
            >
              {isDownloading ? (
                <Icon name="RefreshCw" size={15} className="animate-spin" />
              ) : (
                <Icon name="Download" size={15} />
              )}
              <span>حفظ كصورة</span>
            </button>

            {/* Print / PDF Button */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-amber-500 font-display text-xs sm:text-sm font-bold transition-all cursor-pointer"
            >
              <Icon name="Printer" size={15} />
              <span>طباعة / PDF</span>
            </button>

            {/* Advanced Edit Toggle */}
            <button
              type="button"
              onClick={() => setShowAdvancedEdit(!showAdvancedEdit)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border font-display text-xs font-bold transition-all cursor-pointer ${
                showAdvancedEdit
                  ? 'bg-amber-500/20 border-amber-500 text-amber-400'
                  : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
              }`}
              title="تعديل النصوص وبيانات اللعبة والطابع والتوقيع"
            >
              <Icon name="Settings" size={15} />
              <span>تعديل بيانات الشهادة</span>
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] flex items-center justify-center cursor-pointer"
            >
              <Icon name="X" size={18} />
            </button>
          </div>
        </div>

        {/* Feedback notification toast */}
        {shareFeedback && (
          <div className="bg-emerald-600/20 text-emerald-300 border-b border-emerald-500/30 px-4 py-2 text-xs font-display font-bold text-center flex items-center justify-center gap-2 animate-fade">
            <Icon name="CheckCircle" size={15} className="text-emerald-400" />
            <span>{shareFeedback}</span>
          </div>
        )}

        {/* Single stable scroll body so soft keyboard never shrinks/jumps the modal */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain print:overflow-visible">
          {/* Customizable Fields Panel (Hidden during print) */}
          <div className="p-3 bg-[rgb(var(--c-surface))] border-b border-[rgb(var(--c-border))] text-xs space-y-2.5 print:hidden">
            {/* 1-Click Royal Color Palette Switcher */}
            <CertificatePalettePicker selected={paletteId} onSelect={setPaletteId} />

            <div className="space-y-2 pt-1.5 border-t border-[rgb(var(--c-border))]/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[rgb(var(--c-text))] font-bold text-xs">
                    أسماء المكرمين بخط الرقعة (حتى 7 أبطال):
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-400 font-bold text-[11px]">
                    {studentList.length} / 7
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {studentList.length < 7 && (
                    <button
                      type="button"
                      onClick={handleAddStudent}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <Icon name="Plus" size={15} />
                      <span>+ إضافة اسم مكرم</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                {studentList.map((st, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-1.5 surface2 p-1.5 rounded-lg border border-[rgb(var(--c-border))] focus-within:border-amber-400 transition-colors"
                  >
                    <span className="text-[11px] font-bold text-[rgb(var(--c-muted))] shrink-0 w-6 text-center">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      value={st}
                      onChange={e => handleUpdateStudent(idx, e.target.value)}
                      placeholder={`اسم المكرم ${idx + 1}`}
                      className="surface flex-1 min-w-0 px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-bold text-base sm:text-sm outline-none focus:border-amber-400"
                    />
                    {studentList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveStudent(idx)}
                        className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded transition-colors cursor-pointer"
                        title="حذف هذا الاسم"
                      >
                        <Icon name="Trash2" size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Advanced customization drawer */}
            {showAdvancedEdit && (
              <div className="pt-2 border-t border-[rgb(var(--c-border))] grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 animate-fade">
                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">🎯 اسم الدرس / الوحدة (مثال: UNIT ONE):</label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">🏅 السطر الذهبي تحت الاسم (المركز/المحافظة/النقاط):</label>
                  <input
                    type="text"
                    value={badgeSubtitle}
                    onChange={e => setBadgeSubtitle(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-amber-400 text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">🏷️ ختم الطابع (السطر الأول):</label>
                  <input
                    type="text"
                    value={stampLine1}
                    onChange={e => setStampLine1(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">🏷️ ختم الطابع (السطر الثاني):</label>
                  <input
                    type="text"
                    value={stampLine2}
                    onChange={e => setStampLine2(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">✍️ التوقيع الإنجليزي أو العربي:</label>
                  <input
                    type="text"
                    value={teacherSignature}
                    onChange={e => setTeacherSignature(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">👨‍🏫 اسم المعلم في الطابع والشعار:</label>
                  <input
                    type="text"
                    value={teacherName}
                    onChange={e => setTeacherName(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">📅 التاريخ (مثال: 20/10/2026):</label>
                  <input
                    type="text"
                    value={customDate}
                    onChange={e => setCustomDate(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">عنوان الشهادة بالعربية:</label>
                  <input
                    type="text"
                    value={certificateTitle}
                    onChange={e => setCertificateTitle(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">سبب التكريم والتميز:</label>
                  <input
                    type="text"
                    value={appreciationText}
                    onChange={e => setAppreciationText(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">نص الإهداء:</label>
                  <input
                    type="text"
                    value={introText}
                    onChange={e => setIntroText(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-[rgb(var(--c-muted))] font-bold block mb-1">عبارة التمني:</label>
                  <input
                    type="text"
                    value={wishingText}
                    onChange={e => setWishingText(e.target.value)}
                    className="surface w-full px-2.5 py-1.5 rounded border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Width-locked Scaled Certificate Preview (Never jumps when typing or opening keyboard) */}
          <ScaledCertificatePreview>
            <VintageCertificateCanvas
              certRef={certRef}
              id="certificate-print-area"
              paletteId={paletteId}
              gameEmblem={defaults.gameEmblem}
              students={displayStudents}
              stampTop={defaults.stampTop}
              stampLine1={stampLine1}
              stampLine2={stampLine2}
              stampBottom={teacherName}
              arabicHeaderTitle={certificateTitle}
              introText={introText}
              badgeSubtitle={badgeSubtitle}
              reasonText={appreciationText}
              unitOrQuizTitle={customTitle}
              wishingText={wishingText}
              teacherSignature={teacherSignature}
              teacherArabicName={teacherName}
              dateStr={customDate}
              postmarkTitle={defaults.postmarkTitle}
            />
          </ScaledCertificatePreview>
        </div>
      </div>
    </div>
  );
}

export {
  formatQuizForWhatsApp,
  formatCertificateForWhatsApp,
  shareToWhatsApp,
  WhatsAppShareButton,
} from './WhatsAppShareButton';

