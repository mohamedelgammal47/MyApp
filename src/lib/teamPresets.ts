import { GROUP_NAME_PRESETS } from '../appData';

export type TeamNamingCategory =
  | 'boys_groups'
  | 'girls_groups'
  | 'boys_ind'
  | 'girls_ind'
  | 'boys'
  | 'girls'
  | 'colors'
  | 'custom';

export interface NamingCategoryOption<T extends string = TeamNamingCategory> {
  id: T;
  label: string;
  icon: string;
}

export function cleanTeamName(name: string): string {
  if (!name) return '';
  return name.replace(/^(مجموعة|فريق|الفريق)\s+/i, '').trim();
}

export function isIndividualCategory(category: string): boolean {
  return category.includes('ind');
}

export function getStandardNamingOptions(variant: 'groups' | 'short' = 'groups'): NamingCategoryOption<any>[] {
  return [
    { id: variant === 'groups' ? 'boys_groups' : 'boys', label: 'مجموعات أولاد 👦', icon: 'Shield' },
    { id: variant === 'groups' ? 'girls_groups' : 'girls', label: 'مجموعات بنات 👧', icon: 'Sparkles' },
    { id: 'boys_ind', label: 'فردي أولاد ⚡', icon: 'User' },
    { id: 'girls_ind', label: 'فردي بنات 🌸', icon: 'Heart' },
  ];
}

export const FORMULA_COLORS_NAMES = [
  'الأحمر الناري',
  'السيان التيربو',
  'الذهبي الملكي',
  'الأخضر الزمردي',
  'البنفسجي الخارق',
  'الوردي السريع',
];

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generatePresetNames(
  category: TeamNamingCategory,
  count: number,
  options?: {
    stripPrefix?: boolean;
    boyLabel?: string;
    girlLabel?: string;
    colorNames?: string[];
    fallbackPrefix?: string;
    shuffle?: boolean;
    avoidSameAs?: string[];
  }
): string[] {
  const {
    stripPrefix = false,
    boyLabel = 'طالب',
    girlLabel = 'طالبة',
    colorNames = FORMULA_COLORS_NAMES,
    fallbackPrefix = 'فريق',
    shuffle = false,
    avoidSameAs,
  } = options || {};

  const buildList = (shouldShuffle: boolean): string[] => {
    let list: string[];
    if (category === 'boys_ind') {
      list = Array.from({ length: count }, (_, i) => `${boyLabel} ${i + 1}`);
      if (shouldShuffle) list = shuffleArray(list);
    } else if (category === 'girls_ind') {
      list = Array.from({ length: count }, (_, i) => `${girlLabel} ${i + 1}`);
      if (shouldShuffle) list = shuffleArray(list);
    } else if (category === 'colors') {
      const basePool = colorNames.length > 0 ? colorNames : GROUP_NAME_PRESETS.colors;
      const src = shouldShuffle ? shuffleArray(basePool) : basePool;
      list = Array.from({ length: count }, (_, i) => src[i] || GROUP_NAME_PRESETS.colors[i] || `${fallbackPrefix} ${i + 1}`);
    } else if (category === 'girls' || category === 'girls_groups') {
      const src = shouldShuffle ? shuffleArray(GROUP_NAME_PRESETS.girls) : GROUP_NAME_PRESETS.girls;
      list = Array.from({ length: count }, (_, i) => src[i] || `${fallbackPrefix} ${i + 1}`);
    } else {
      const src = shouldShuffle ? shuffleArray(GROUP_NAME_PRESETS.boys) : GROUP_NAME_PRESETS.boys;
      list = Array.from({ length: count }, (_, i) => src[i] || `${fallbackPrefix} ${i + 1}`);
    }

    return stripPrefix ? list.map(cleanTeamName) : list;
  };

  let result = buildList(shuffle);
  if (shuffle && avoidSameAs && avoidSameAs.length === result.length && count > 1) {
    const prevKey = avoidSameAs.join('|');
    for (let attempt = 0; attempt < 4; attempt++) {
      if (result.join('|') !== prevKey) break;
      result = buildList(true);
    }
  }
  return result;
}
