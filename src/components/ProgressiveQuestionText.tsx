import React, { useMemo } from 'react';
import { formatScientificText } from '../lib/formatScientific';

interface ProgressiveQuestionTextProps {
  text: string;
  enabled?: boolean;
  speed?: 'serene' | 'calm' | 'medium';
  readingHighlight?: boolean;
  onComplete?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Renders question text smoothly word-by-word with GPU-composited opacity & transform,
 * respecting brackets, numbers, formulas, and math punctuation.
 */
export function ProgressiveQuestionText({
  text,
  enabled = true,
  speed = 'serene',
  readingHighlight = true,
  onComplete,
  className = '',
  style = {},
}: ProgressiveQuestionTextProps) {
  const formatted = useMemo(() => formatScientificText(String(text || '')), [text]);

  const words = useMemo(() => {
    if (!formatted) return [];
    return formatted.split(/(\s+)/).filter(Boolean);
  }, [formatted]);

  const { baseDelay, wordDuration } = useMemo(() => {
    switch (speed) {
      case 'serene':
        return { baseDelay: 0.16, wordDuration: 0.36 };
      case 'calm':
        return { baseDelay: 0.1, wordDuration: 0.28 };
      case 'medium':
      default:
        return { baseDelay: 0.06, wordDuration: 0.22 };
    }
  }, [speed]);

  if (!enabled || words.length <= 1) {
    if (/(\(.*?\)|\[.*?\]|«.*?»)/.test(formatted)) {
      const parts = formatted.split(/(\(.*?\)|\[.*?\]|«.*?»)/g);
      return (
        <span className={className} style={style}>
          {parts.map((part, idx) => {
            if (/^[\(\[«].+[\)\]»]$/.test(part)) {
              return (
                <span key={idx} className="bracket-term shadow-sm">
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

  const totalWords = words.filter((w) => !/^\s+$/.test(w)).length;
  const wordDelay = Math.min(baseDelay, 3.2 / Math.max(totalWords, 1));
  let wordCounter = 0;

  return (
    <span className={`inline ${className}`} style={style}>
      {words.map((chunk, idx) => {
        if (/^\s+$/.test(chunk)) {
          return <span key={idx}> </span>;
        }

        const currentWordIndex = wordCounter++;
        const isLastWord = currentWordIndex === totalWords - 1;
        const isBracketHighlight = /^[\(\[«].+[\)\]»]$/.test(chunk);

        return (
          <span
            key={idx}
            onAnimationEnd={isLastWord && onComplete ? onComplete : undefined}
            style={{
              animationDelay: `${(currentWordIndex * wordDelay).toFixed(3)}s`,
              animationDuration: `${wordDuration}s`,
            }}
            className={`inline-block origin-bottom ${
              readingHighlight ? 'qm-word-reveal' : 'qm-word-reveal-flat'
            } ${isBracketHighlight ? 'bracket-term shadow-sm' : ''}`}
          >
            {chunk}
          </span>
        );
      })}
    </span>
  );
}
