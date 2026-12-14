import type { TestLanguage } from '@/types';

const DEVANAGARI_RE = /[\u0900-\u097F]/g;
const LATIN_RE = /[A-Za-z]/g;

/**
 * Detects whether text is primarily Marathi (Devanagari script) or English.
 * Accounts for Marathi nursing MCQs that contain short English medical abbreviations (e.g., ECG, BP, IV, ml).
 */
export function detectScriptLanguage(text: string | null | undefined): TestLanguage {
  if (!text) return 'en';
  const devaMatches = text.match(DEVANAGARI_RE);
  if (!devaMatches || devaMatches.length === 0) return 'en';

  const devaCount = devaMatches.length;
  const latinMatches = text.match(LATIN_RE);
  const latinCount = latinMatches ? latinMatches.length : 0;

  if (latinCount === 0) return 'mr';
  if (devaCount >= latinCount) return 'mr';
  // Mixed Marathi sentence with Latin abbreviations/labels
  if (devaCount >= 4 && devaCount >= latinCount * 0.25) return 'mr';

  return 'en';
}

export function normalizeTestLanguage(value: unknown): TestLanguage {
  return value === 'mr' ? 'mr' : 'en';
}

export function pickLocalizedText(
  enText: string | null | undefined,
  mrText: string | null | undefined,
  lang: TestLanguage,
): string {
  if (lang === 'mr') {
    if (mrText && mrText.trim().length > 0) return mrText;
    return enText ?? '';
  }
  if (enText && enText.trim().length > 0) return enText;
  return mrText ?? '';
}

export const TEST_LANGUAGE_STORAGE_KEY = 'nlu-test-language';
