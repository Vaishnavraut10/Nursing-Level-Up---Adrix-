'use client';

import { useCallback, useEffect, useState } from 'react';
import type { TestLanguage } from '@/types';
import { TEST_LANGUAGE_STORAGE_KEY } from '@/lib/bilingual';
import { cx } from '@/components/ui';

export function useTestLanguage(defaultLang: TestLanguage = 'en') {
  const [lang, setLangState] = useState<TestLanguage>(defaultLang);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TEST_LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'mr') {
        setLangState(saved);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const setLang = useCallback((next: TestLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem(TEST_LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  return [lang, setLang] as const;
}

export function LanguageToggle({
  lang,
  onChange,
  compact = false,
  className,
}: {
  lang: TestLanguage;
  onChange: (lang: TestLanguage) => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Test language"
      className={cx(
        'inline-flex items-center rounded-lg border border-line bg-sunken p-0.5 font-medium',
        compact ? 'text-[11px]' : 'text-xs',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onChange('en')}
        aria-pressed={lang === 'en'}
        className={cx(
          'rounded-md transition-all cursor-pointer whitespace-nowrap',
          compact ? 'px-2 py-1' : 'px-3 py-1.5',
          lang === 'en'
            ? 'bg-surface text-brand-700 font-semibold shadow-2xs'
            : 'text-muted hover:text-ink',
        )}
      >
        English
      </button>
      <button
        type="button"
        onClick={() => onChange('mr')}
        aria-pressed={lang === 'mr'}
        className={cx(
          'rounded-md transition-all cursor-pointer whitespace-nowrap',
          compact ? 'px-2 py-1' : 'px-3 py-1.5',
          lang === 'mr'
            ? 'bg-surface text-purple-700 font-semibold shadow-2xs'
            : 'text-muted hover:text-ink',
        )}
      >
        मराठी
      </button>
    </div>
  );
}
