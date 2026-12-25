import React from 'react';

/**
 * Smart formatting for scientific formulas, chemical equations, mathematical superscripts/subscripts,
 * and fractions in question text and choices.
 * e.g. H2O -> H₂O, CO2 -> CO₂, X^2 -> X², 1/2 -> ½, etc.
 */

// Super and Subscript Unicode maps
const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'x': 'ˣ', 'y': 'ʸ'
};

const SUBSCRIPTS: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', 'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ'
};

export function formatScientificText(text: string): string {
  if (!text) return '';
  let str = text;

  // 1. Format explicit power signs like X^2 -> X² or (a+b)^3 -> (a+b)³
  str = str.replace(/\^([0-9+\-nxy]+)/g, (_, p1) => {
    return p1.split('').map((char: string) => SUPERSCRIPTS[char] || char).join('');
  });

  // 2. Format valid chemical symbols with subscripts like H2O, CO2, CaCO3, H2SO4, Fe2O3
  // Ignore non-chemical numbered labels like Q1, A2, G1, F1, P1
  const CHEMICAL_ELEMENTS = new Set([
    'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar',
    'K', 'Ca', 'Fe', 'Cu', 'Zn', 'Ag', 'Au', 'Hg', 'Pb', 'Sn', 'Mn', 'Cr', 'Ni', 'Co', 'Br', 'I', 'Ba', 'Pt', 'U',
  ]);
  str = str.replace(/\b([A-Z][a-z]?)([0-9]+)(?=[A-Z(\s.,،؛؟)]|$)/g, (match, element, count, offset, full) => {
    if (!CHEMICAL_ELEMENTS.has(element)) return match;
    // Single-letter ambiguous labels like F1, P1, S1, B2, C3 when standing completely alone (not part of a formula like H2O / CO2 / O2)
    const nextChar = full[offset + match.length] || '';
    const isStandaloneAmbiguous =
      element.length === 1 &&
      !['H', 'O', 'N', 'C'].includes(element) &&
      !/[A-Z]/.test(nextChar);
    if (isStandaloneAmbiguous) return match;
    const sub = count.split('').map((c: string) => SUBSCRIPTS[c] || c).join('');
    return `${element}${sub}`;
  });

  // Compound chemical patterns like (OH)2, (SO4)3
  str = str.replace(/\(([A-Z][a-z0-9]*)\)([0-9]+)/g, (_match, group, count) => {
    const sub = count.split('').map((c: string) => SUBSCRIPTS[c] || c).join('');
    return `(${group})${sub}`;
  });

  // 3. Convert basic fractions like 1/2, 1/4, 3/4 to standard glyphs if alone
  str = str.replace(/\b1\/2\b/g, '½')
           .replace(/\b1\/4\b/g, '¼')
           .replace(/\b3\/4\b/g, '¾')
           .replace(/\b1\/3\b/g, '⅓')
           .replace(/\b2\/3\b/g, '⅔');

  return str;
}

/**
 * Auto-scaling font helper based on text length to prevent overflow and eliminate vertical scrolling on smart boards.
 * Generously sized for classroom visibility from the last desk.
 */
export function getAdaptiveFontSize(text: string, type: 'title' | 'choice' | 'body' = 'title'): string {
  const len = String(text || '').length;

  if (type === 'title') {
    if (len < 45) return 'clamp(2.1rem, 4.4vw, 4.2rem)';
    if (len < 90) return 'clamp(1.75rem, 3.4vw, 3.2rem)';
    if (len < 160) return 'clamp(1.45rem, 2.7vw, 2.5rem)';
    return 'clamp(1.2rem, 2.1vw, 2.0rem)'; // Long case study / math question
  }

  if (type === 'choice') {
    if (len < 20) return 'clamp(1.35rem, 2.6vw, 2.3rem)';
    if (len < 50) return 'clamp(1.18rem, 2.2vw, 1.85rem)';
    return 'clamp(1.05rem, 1.8vw, 1.55rem)'; // Long choice paragraph
  }

  return 'clamp(1.15rem, 2vw, 1.7rem)';
}

/**
 * Component to safely render rich formatted question text with bracket styling and math symbols
 */
export function FormattedText({
  text,
  isQuestionTitle = false,
  className = '',
  style = {},
}: {
  text: string;
  isQuestionTitle?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const formatted = formatScientificText(String(text || ''));

  // If question contains brackets like (الكلمة) or [الرمز] to highlight
  if (isQuestionTitle && /(\(.*?\)|\[.*?\]|«.*?»)/.test(formatted)) {
    const parts = formatted.split(/(\(.*?\)|\[.*?\]|«.*?»)/g);
    return (
      <span className={className} style={style}>
        {parts.map((part, idx) => {
          if (/^[\(\[«].+[\)\]»]$/.test(part)) {
            return (
              <span
                key={idx}
                className="bracket-term shadow-sm"
              >
                {part}
              </span>
            );
          }
          return <span key={idx}>{part}</span>;
        })}
      </span>
    );
  }

  return (
    <span className={className} style={style}>
      {formatted}
    </span>
  );
}
