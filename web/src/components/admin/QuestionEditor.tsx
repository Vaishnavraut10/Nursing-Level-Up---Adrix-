'use client';

import { useState } from 'react';
import { Alert, Button, Field, Input, Textarea, cx } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { detectScriptLanguage } from '@/lib/bilingual';
import { questionInputSchema, type QuestionInput } from '@/lib/validation';
import type { TestLanguage } from '@/types';

export type QuestionDraft = {
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  question_text_mr?: string | null;
  option_a_mr?: string | null;
  option_b_mr?: string | null;
  option_c_mr?: string | null;
  option_d_mr?: string | null;
  correct_answer: string;
  explanation: string | null;
  explanation_mr?: string | null;
  source_language?: TestLanguage;
};

export const emptyQuestion: QuestionDraft = {
  question_text: '',
  option_a: '',
  option_b: '',
  option_c: '',
  option_d: '',
  question_text_mr: '',
  option_a_mr: '',
  option_b_mr: '',
  option_c_mr: '',
  option_d_mr: '',
  correct_answer: 'A',
  explanation: '',
  explanation_mr: '',
};

/** Shared by manual entry, import preview and AI draft review (Frontend doc §14 step 4). */
export function QuestionEditor({
  initial,
  onSave,
  onCancel,
  saveLabel = 'Save question',
  idPrefix,
}: {
  initial: QuestionDraft;
  onSave: (q: QuestionInput) => Promise<void> | void;
  onCancel?: () => void;
  saveLabel?: string;
  idPrefix: string;
}) {
  const [q, setQ] = useState<QuestionDraft>({
    ...initial,
    explanation: initial.explanation ?? '',
    question_text_mr: initial.question_text_mr ?? '',
    option_a_mr: initial.option_a_mr ?? '',
    option_b_mr: initial.option_b_mr ?? '',
    option_c_mr: initial.option_c_mr ?? '',
    option_d_mr: initial.option_d_mr ?? '',
    explanation_mr: initial.explanation_mr ?? '',
  });
  const [langTab, setLangTab] = useState<'en' | 'mr' | 'both'>(
    initial.source_language === 'mr' && !initial.question_text ? 'mr' : 'en',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [translating, setTranslating] = useState(false);

  async function autoTranslate(direction: 'en-to-mr' | 'mr-to-en') {
    setFormError(null);
    setTranslating(true);
    try {
      const from: TestLanguage = direction === 'en-to-mr' ? 'en' : 'mr';
      const to: TestLanguage = direction === 'en-to-mr' ? 'mr' : 'en';
      const fields =
        direction === 'en-to-mr'
          ? {
              question_text: q.question_text,
              option_a: q.option_a,
              option_b: q.option_b,
              option_c: q.option_c,
              option_d: q.option_d,
              explanation: q.explanation ?? '',
            }
          : {
              question_text: q.question_text_mr ?? '',
              option_a: q.option_a_mr ?? '',
              option_b: q.option_b_mr ?? '',
              option_c: q.option_c_mr ?? '',
              option_d: q.option_d_mr ?? '',
              explanation: q.explanation_mr ?? '',
            };

      const res = await api<{ fields: Record<string, string> }>('/api/admin/translate', {
        method: 'POST',
        json: { from, to, fields },
      });

      setQ((prev) =>
        direction === 'en-to-mr'
          ? {
              ...prev,
              question_text_mr: res.fields.question_text || prev.question_text_mr,
              option_a_mr: res.fields.option_a || prev.option_a_mr,
              option_b_mr: res.fields.option_b || prev.option_b_mr,
              option_c_mr: res.fields.option_c || prev.option_c_mr,
              option_d_mr: res.fields.option_d || prev.option_d_mr,
              explanation_mr: res.fields.explanation || prev.explanation_mr,
            }
          : {
              ...prev,
              question_text: res.fields.question_text || prev.question_text,
              option_a: res.fields.option_a || prev.option_a,
              option_b: res.fields.option_b || prev.option_b,
              option_c: res.fields.option_c || prev.option_c,
              option_d: res.fields.option_d || prev.option_d,
              explanation: res.fields.explanation || prev.explanation,
            },
      );
      setLangTab('both');
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setTranslating(false);
    }
  }

  async function save() {
    const hasEn = Boolean(q.question_text.trim());
    const hasMr = Boolean((q.question_text_mr ?? '').trim());
    const source_language: TestLanguage =
      hasMr && !hasEn ? 'mr' : detectScriptLanguage(q.question_text || q.question_text_mr);

    const parsed = questionInputSchema.safeParse({ ...q, source_language });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setFormError(null);
    setBusy(true);
    try {
      await onSave(parsed.data);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const id = (k: string) => `${idPrefix}-${k}`;
  const showEn = langTab === 'en' || langTab === 'both';
  const showMr = langTab === 'mr' || langTab === 'both';
  const inferMrToEn = langTab === 'mr' || (!q.question_text.trim() && Boolean((q.question_text_mr ?? '').trim()));

  return (
    <div className="space-y-4">
      {formError && <Alert>{formError}</Alert>}

      {/* Language Switcher + Auto Translate */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-sunken/50 px-3 py-2">
        <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-xs font-medium">
          {([
            ['en', 'English'],
            ['mr', 'मराठी (Marathi)'],
            ['both', 'Both (EN & मराठी)'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setLangTab(k)}
              className={cx(
                'rounded px-2.5 py-1 transition-colors cursor-pointer',
                langTab === k ? 'bg-brand-600 text-white' : 'text-muted hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={translating}
          disabled={!q.question_text.trim() && !(q.question_text_mr ?? '').trim()}
          onClick={() => autoTranslate(inferMrToEn ? 'mr-to-en' : 'en-to-mr')}
        >
          {inferMrToEn ? 'Auto-translate MR → EN' : 'Auto-translate EN → MR'}
        </Button>
      </div>

      {/* Correct answer selector (shared across both languages) */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-xs">
        <span className="font-semibold text-ink">Correct Answer:</span>
        {(['A', 'B', 'C', 'D'] as const).map((letter) => (
          <label
            key={letter}
            className={cx(
              'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 font-semibold transition-colors',
              q.correct_answer === letter
                ? 'border-ok bg-ok-50 text-ok'
                : 'border-line bg-surface text-ink-2 hover:bg-sunken',
            )}
          >
            <input
              type="radio"
              name={id('correct')}
              checked={q.correct_answer === letter}
              onChange={() => setQ({ ...q, correct_answer: letter })}
              className="accent-[var(--color-ok)]"
              aria-label={`${letter} is correct`}
            />
            {letter}
          </label>
        ))}
        <span className="text-muted ml-auto hidden sm:inline">
          Saving in either language auto-translates the other.
        </span>
      </div>

      <div className={cx('grid gap-5', langTab === 'both' ? 'lg:grid-cols-2' : 'grid-cols-1')}>
        {showEn && (
          <div className="space-y-4">
            {langTab === 'both' && <div className="text-xs font-bold uppercase tracking-wider text-brand-700">English</div>}
            <Field label="Question (English)" htmlFor={id('text')} error={errors.question_text} required={!((q.question_text_mr ?? '').trim())}>
              <Textarea id={id('text')} rows={3} value={q.question_text} onChange={(e) => setQ({ ...q, question_text: e.target.value })} placeholder="Enter question in English (or paste Marathi — auto-detected)" />
            </Field>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Options (English)</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                  const key = `option_${letter.toLowerCase()}` as 'option_a';
                  const correct = q.correct_answer === letter;
                  return (
                    <div key={letter}>
                      <div className={cx('flex items-center gap-2 rounded-lg border p-1.5 pl-2', correct ? 'border-ok bg-ok-50' : 'border-line-strong bg-surface', errors[key] && 'border-bad')}>
                        <span className={cx('text-xs font-bold', correct ? 'text-ok' : 'text-muted')}>{letter}</span>
                        <Input id={id(key)} aria-label={`Option ${letter}`} className="h-9 border-0 focus:ring-0" value={q[key]} onChange={(e) => setQ({ ...q, [key]: e.target.value })} />
                      </div>
                      {errors[key] && <p className="mt-1 text-xs text-bad">{errors[key]}</p>}
                    </div>
                  );
                })}
              </div>
            </fieldset>
            <Field label="Explanation (English)" htmlFor={id('exp')} hint="Shown to students after they submit.">
              <Textarea id={id('exp')} rows={2} value={q.explanation ?? ''} onChange={(e) => setQ({ ...q, explanation: e.target.value })} />
            </Field>
          </div>
        )}

        {showMr && (
          <div className="space-y-4">
            {langTab === 'both' && <div className="text-xs font-bold uppercase tracking-wider text-purple-700">मराठी (Marathi)</div>}
            <Field label="Question (मराठी)" htmlFor={id('text_mr')} error={errors.question_text_mr} required={!q.question_text.trim()}>
              <Textarea id={id('text_mr')} rows={3} value={q.question_text_mr ?? ''} onChange={(e) => setQ({ ...q, question_text_mr: e.target.value })} placeholder="प्रश्नाचा मजकूर मराठीत लिहा..." />
            </Field>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Options (मराठी)</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(['A', 'B', 'C', 'D'] as const).map((letter) => {
                  const key = `option_${letter.toLowerCase()}_mr` as 'option_a_mr';
                  const correct = q.correct_answer === letter;
                  return (
                    <div key={letter}>
                      <div className={cx('flex items-center gap-2 rounded-lg border p-1.5 pl-2', correct ? 'border-ok bg-ok-50' : 'border-line-strong bg-surface', errors[key] && 'border-bad')}>
                        <span className={cx('text-xs font-bold', correct ? 'text-ok' : 'text-muted')}>{letter}</span>
                        <Input id={id(key)} aria-label={`Marathi Option ${letter}`} className="h-9 border-0 focus:ring-0" value={q[key] ?? ''} onChange={(e) => setQ({ ...q, [key]: e.target.value })} />
                      </div>
                      {errors[key] && <p className="mt-1 text-xs text-bad">{errors[key]}</p>}
                    </div>
                  );
                })}
              </div>
            </fieldset>
            <Field label="Explanation (मराठी)" htmlFor={id('exp_mr')} hint="सबमिट केल्यानंतर विद्यार्थ्यांना स्पष्टीकरण दिसेल.">
              <Textarea id={id('exp_mr')} rows={2} value={q.explanation_mr ?? ''} onChange={(e) => setQ({ ...q, explanation_mr: e.target.value })} />
            </Field>
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2">
        {onCancel && <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button type="button" size="sm" onClick={save} loading={busy}>{saveLabel}</Button>
      </div>
    </div>
  );
}
