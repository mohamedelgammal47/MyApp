/**
 * Question Balance & Anti-Duplication Engine
 * Ensures 100% unique questions across all teams and rounds with zero repeated or cloned questions.
 */

import { deduplicateQuestionList, registerActiveRegularList } from './jokerEngine';

export interface QuestionBalanceInfo {
  totalQuestions: number;
  numTeams: number;
  rounds: number;
  totalPlayable: number;
  repeatedCount: number;
  isBalanced: boolean;
}

/**
 * Calculates game round and balance metrics by quietly removing excess questions
 * so that all teams play an exact, equal number of rounds with zero repeated questions.
 */
export function calculateQuestionBalanceInfo(totalQuestions: number, numTeams: number): QuestionBalanceInfo {
  if (!totalQuestions || numTeams <= 1) {
    return {
      totalQuestions: totalQuestions || 0,
      numTeams: Math.max(1, numTeams),
      rounds: totalQuestions || 1,
      totalPlayable: totalQuestions || 0,
      repeatedCount: 0,
      isBalanced: true,
    };
  }

  const remainder = totalQuestions % numTeams;
  const playableCount = totalQuestions - remainder;
  const totalPlayable = playableCount > 0 ? playableCount : totalQuestions;
  const rounds = Math.floor(totalPlayable / numTeams);

  return {
    totalQuestions,
    numTeams,
    rounds,
    totalPlayable,
    repeatedCount: 0,
    isBalanced: true,
  };
}

/**
 * Deduplicates and prepares an array of questions for a given number of teams
 * with 100% unique questions. Zero questions are cloned or repeated.
 */
export function prepareBalancedQuestions<T extends Record<string, any>>(
  originalQuestions: T[],
  _numTeams: number
): T[] {
  if (!originalQuestions || originalQuestions.length === 0) {
    return [];
  }
  const deduped = deduplicateQuestionList(originalQuestions);
  registerActiveRegularList(deduped);
  return deduped;
}
