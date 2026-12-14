'use client';

import type { PublicTestSeries } from '@/types';
import { AccessBadge } from './TestSeriesCard';
import { LanguageToggle, useTestLanguage } from '@/components/test/LanguageToggle';
import { pickLocalizedText } from '@/lib/bilingual';

export function BilingualSeriesContent({ series }: { series: PublicTestSeries }) {
  const [lang, setLang] = useTestLanguage('en');

  const title = pickLocalizedText(series.title, series.title_mr, lang);
  const description = pickLocalizedText(series.description, series.description_mr, lang);
  const instructions = pickLocalizedText(series.instructions, series.instructions_mr, lang);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <AccessBadge access={series.access} />
          <span className="inline-flex items-center rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-700 ring-1 ring-inset ring-purple-200">
            English &amp; मराठी Available
          </span>
        </div>
        <LanguageToggle lang={lang} onChange={setLang} />
      </div>

      <h1 className="mt-3 text-3xl font-semibold leading-tight sm:text-4xl">{title}</h1>
      {description && <p className="mt-4 text-lg leading-relaxed text-ink-2">{description}</p>}

      <dl className="mt-8 grid grid-cols-2 gap-4 rounded-card border border-line bg-surface p-5 sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted">{lang === 'mr' ? 'प्रश्न (Questions)' : 'Questions'}</dt>
          <dd className="mt-1 font-serif text-2xl">{series.question_count}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{lang === 'mr' ? 'वेळ (Duration)' : 'Duration'}</dt>
          <dd className="mt-1 font-serif text-2xl">{series.duration_minutes} min</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{lang === 'mr' ? 'नकारात्मक गुण' : 'Negative Marks'}</dt>
          <dd className="mt-1 font-serif text-xl">
            {series.negative_marks > 0 ? `-${series.negative_marks}` : 'None'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{lang === 'mr' ? 'प्रवेश (Access)' : 'Access'}</dt>
          <dd className="mt-1 font-serif text-xl">
            {series.is_free ? 'Free' : 'Course Pass'}
          </dd>
        </div>
      </dl>

      {/* Drip release notice for upcoming tests */}
      {series.access === 'PURCHASED' && series.release_state === 'UPCOMING' && (
        <div className="mt-6 rounded-xl border border-amber-200/80 bg-amber-50/60 p-4">
          <div className="flex items-center gap-2 font-semibold text-amber-800 text-sm">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            Scheduled Daily Release
          </div>
          <p className="mt-1 text-xs text-amber-900/80 leading-relaxed">
            You own the complete course! This test will unlock on{' '}
            <strong>
              {series.releases_at
                ? new Date(series.releases_at).toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : 'the scheduled date'}
            </strong>{' '}
            at 5:00 PM IST as part of your step-by-step preparation plan.
          </p>
        </div>
      )}

      {instructions && (
        <section className="mt-8">
          <h2 className="text-xl font-semibold">{lang === 'mr' ? 'सूचना (Instructions)' : 'Instructions'}</h2>
          <ul className="mt-3 space-y-2 text-ink-2">
            {instructions.split('\n').filter(Boolean).map((line, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" />
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8 rounded-card border border-line bg-surface p-5 text-sm text-ink-2">
        <div className="font-medium text-ink">Prepared by Dhruva Thakre</div>
        <div className="text-muted">Nursing Officer, GMCH Nagpur · Nursing Level Up</div>
      </section>
    </div>
  );
}
