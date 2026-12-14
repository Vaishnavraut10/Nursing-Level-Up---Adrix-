'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Card, Field, Input, Select, Textarea, cx } from '@/components/ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { testSeriesInputSchema } from '@/lib/validation';
import { detectScriptLanguage } from '@/lib/bilingual';
import type { TestLanguage, TestSeries } from '@/types';

const DEFAULT_INSTRUCTIONS = [
  'Each question has exactly one correct answer.',
  'Review the negative marking rules specified for this test.',
  'You can move between questions and mark any of them for review.',
  'The test submits automatically when the timer reaches zero.',
].join('\n');

const DEFAULT_INSTRUCTIONS_MR = [
  'प्रत्येक प्रश्नाला फक्त एकच बरोबर उत्तर आहे.',
  'या चाचणीसाठी दिलेल्या नकारात्मक गुणांकनाचे नियम तपासा.',
  'तुम्ही प्रश्नांमध्ये मागे-पुढे जाऊ शकता आणि कोणताही प्रश्न पुनरावलोकनासाठी चिन्हांकित करू शकता.',
  'वेळ संपल्यानंतर चाचणी आपोआप सबमिट होईल.',
].join('\n');

export function TestSeriesForm({
  initial,
  courses = [],
}: {
  initial?: TestSeries;
  courses?: { id: string; title: string; status: string }[];
}) {
  const router = useRouter();
  const editing = Boolean(initial);
  const [langTab, setLangTab] = useState<'en' | 'mr' | 'both'>(initial?.source_language === 'mr' ? 'mr' : 'en');
  const [translating, setTranslating] = useState(false);

  const [values, setValues] = useState({
    title: initial?.title ?? '',
    title_mr: initial?.title_mr ?? '',
    description: initial?.description ?? '',
    description_mr: initial?.description_mr ?? '',
    course_id: initial?.course_id ?? (courses.length > 0 ? courses[0].id : ''),
    is_free: initial?.is_free ?? true,
    price: String(initial?.price ?? 0),
    duration_minutes: String(initial?.duration_minutes ?? 30),
    negative_marks: String(initial?.negative_marks ?? 0),
    instructions: initial?.instructions ?? DEFAULT_INSTRUCTIONS,
    instructions_mr: initial?.instructions_mr ?? (initial ? '' : DEFAULT_INSTRUCTIONS_MR),
    status: initial?.status ?? 'DRAFT',
    release_after_days: String(initial?.release_after_days ?? 0),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  async function autoTranslate(direction: 'en-to-mr' | 'mr-to-en') {
    setFormError(null);
    setTranslating(true);
    try {
      const from: TestLanguage = direction === 'en-to-mr' ? 'en' : 'mr';
      const to: TestLanguage = direction === 'en-to-mr' ? 'mr' : 'en';
      const fields =
        direction === 'en-to-mr'
          ? {
              title: values.title,
              description: values.description,
              instructions: values.instructions,
            }
          : {
              title: values.title_mr,
              description: values.description_mr,
              instructions: values.instructions_mr,
            };

      const res = await api<{ fields: Record<string, string> }>('/api/admin/translate', {
        method: 'POST',
        json: { from, to, fields },
      });

      setValues((v) =>
        direction === 'en-to-mr'
          ? {
              ...v,
              title_mr: res.fields.title || v.title_mr,
              description_mr: res.fields.description || v.description_mr,
              instructions_mr: res.fields.instructions || v.instructions_mr,
            }
          : {
              ...v,
              title: res.fields.title || v.title,
              description: res.fields.description || v.description,
              instructions: res.fields.instructions || v.instructions,
            },
      );
      setLangTab('both');
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setTranslating(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const detectedSource: TestLanguage =
      values.title_mr.trim() && !values.title.trim()
        ? 'mr'
        : detectScriptLanguage(values.title || values.title_mr);

    const payload = {
      ...values,
      source_language: detectedSource,
      course_id: values.course_id || null,
      price: values.is_free ? 0 : Number(values.price),
      duration_minutes: Number(values.duration_minutes),
      negative_marks: Number(values.negative_marks),
      release_after_days: Number(values.release_after_days),
      currency: 'INR' as const,
    };
    const check = testSeriesInputSchema.safeParse(payload);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    setFormError(null);
    setBusy(true);
    try {
      const saved = await api<TestSeries>(editing ? `/api/admin/test-series/${initial!.id}` : '/api/admin/test-series', {
        method: editing ? 'PUT' : 'POST',
        json: payload,
      });
      router.push(editing ? `/admin/test-series/${saved.id}` : `/admin/test-series/${saved.id}/questions`);
      router.refresh();
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  const showEn = langTab === 'en' || langTab === 'both';
  const showMr = langTab === 'mr' || langTab === 'both';

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card className="space-y-5 p-6">
        {formError && <Alert>{formError}</Alert>}

        {/* Bilingual Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-sunken/60 p-3">
          <div>
            <div className="text-xs font-semibold text-ink">Bilingual Content (English &amp; मराठी)</div>
            <p className="text-[11px] text-muted">
              Enter details in English OR Marathi — the other language is auto-translated on save if left blank.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs font-medium">
              {([
                ['en', 'English'],
                ['mr', 'मराठी'],
                ['both', 'Both'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLangTab(key)}
                  className={cx(
                    'rounded-md px-2.5 py-1 transition-colors cursor-pointer',
                    langTab === key ? 'bg-brand-600 text-white' : 'text-muted hover:text-ink',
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
              disabled={!values.title.trim() && !values.title_mr.trim()}
              onClick={() => autoTranslate(langTab === 'mr' || (!values.title.trim() && Boolean(values.title_mr.trim())) ? 'mr-to-en' : 'en-to-mr')}
            >
              {langTab === 'mr' || (!values.title.trim() && Boolean(values.title_mr.trim()))
                ? 'Auto-translate MR → EN'
                : 'Auto-translate EN → MR'}
            </Button>
          </div>
        </div>

        <div className={cx('grid gap-5', langTab === 'both' ? 'lg:grid-cols-2' : 'grid-cols-1')}>
          {showEn && (
            <div className="space-y-4">
              {langTab === 'both' && <div className="text-xs font-bold uppercase tracking-wider text-brand-700">English</div>}
              <Field label="Title (English)" htmlFor="title" error={errors.title} required={!values.title_mr.trim()}>
                <Input id="title" value={values.title} onChange={set('title')} maxLength={200} placeholder="e.g. NORCET Mock Test 1" aria-invalid={Boolean(errors.title)} />
              </Field>
              <Field label="Description (English)" htmlFor="description" error={errors.description} hint="Shown on the catalog card and detail page.">
                <Textarea id="description" value={values.description} onChange={set('description')} rows={3} />
              </Field>
              <Field label="Instructions (English)" htmlFor="instructions" error={errors.instructions} hint="One instruction per line.">
                <Textarea id="instructions" value={values.instructions} onChange={set('instructions')} rows={4} />
              </Field>
            </div>
          )}

          {showMr && (
            <div className="space-y-4">
              {langTab === 'both' && <div className="text-xs font-bold uppercase tracking-wider text-purple-700">मराठी (Marathi)</div>}
              <Field label="Title (मराठी)" htmlFor="title_mr" error={errors.title_mr} required={!values.title.trim()}>
                <Input id="title_mr" value={values.title_mr} onChange={set('title_mr')} maxLength={200} placeholder="उदा. NORCET सराव चाचणी १" />
              </Field>
              <Field label="Description (मराठी)" htmlFor="description_mr" error={errors.description_mr} hint="मराठीत चाचणीचे वर्णन.">
                <Textarea id="description_mr" value={values.description_mr} onChange={set('description_mr')} rows={3} />
              </Field>
              <Field label="Instructions (मराठी)" htmlFor="instructions_mr" error={errors.instructions_mr} hint="प्रत्येक ओळीवर एक सूचना.">
                <Textarea id="instructions_mr" value={values.instructions_mr} onChange={set('instructions_mr')} rows={4} />
              </Field>
            </div>
          )}
        </div>

        {courses.length > 0 && (
          <Field label="Assign to Course" htmlFor="course_id" error={errors.course_id} hint="Test series will be bundled inside this course and released based on the drip schedule.">
            <Select id="course_id" value={values.course_id} onChange={set('course_id')}>
              <option value="">No Course (Independent)</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.status})
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <Field label="Pricing" htmlFor="is_free">
            <Select id="is_free" value={values.is_free ? 'free' : 'paid'} onChange={(e) => setValues((v) => ({ ...v, is_free: e.target.value === 'free', price: e.target.value === 'free' ? '0' : '0' }))}>
              <option value="free">Free</option>
              <option value="paid">Course Pass</option>
            </Select>
          </Field>
          <Field label="Duration (minutes)" htmlFor="duration" error={errors.duration_minutes} required>
            <Input id="duration" type="number" min={1} max={600} value={values.duration_minutes} onChange={set('duration_minutes')} aria-invalid={Boolean(errors.duration_minutes)} />
          </Field>
          <Field label="Negative Marks per Wrong" htmlFor="negative_marks" error={errors.negative_marks} hint="e.g. 0 for none, 0.25, 0.33, 1">
            <Input id="negative_marks" type="number" step="0.01" min={0} max={10} value={values.negative_marks} onChange={set('negative_marks')} aria-invalid={Boolean(errors.negative_marks)} />
          </Field>
          <Field label="Drip Release (Day)" htmlFor="release_after_days" error={errors.release_after_days} hint="0 = Day 1 (Instant), 1 = Day 2...">
            <Input id="release_after_days" type="number" min={0} max={365} value={values.release_after_days} onChange={set('release_after_days')} aria-invalid={Boolean(errors.release_after_days)} />
          </Field>
          <Field label="Legacy Price" htmlFor="price" error={errors.price} hint="Optional (bundled in course)">
            <Input id="price" type="number" min={0} step="1" value={values.is_free ? '0' : values.price} onChange={set('price')} disabled={values.is_free} aria-invalid={Boolean(errors.price)} />
          </Field>
        </div>
        <Field label="Status" htmlFor="status" error={errors.status} hint={editing ? 'Publishing requires at least one approved question.' : 'New test series start as drafts; publish after adding questions.'}>
          <Select id="status" value={values.status} onChange={set('status')} disabled={!editing}>
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </Select>
        </Field>
        <div className="flex justify-end gap-2 border-t border-line pt-5">
          <Button type="button" variant="secondary" onClick={() => router.back()}>Cancel</Button>
          <Button type="submit" loading={busy}>{editing ? 'Save changes' : 'Create and add questions'}</Button>
        </div>
      </Card>
    </form>
  );
}
