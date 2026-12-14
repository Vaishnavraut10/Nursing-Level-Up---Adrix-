'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AnswerOption, StudentQuestion } from '@/types';
import { Alert, Button, Card, cx } from '@/components/ui';
import { LogoMark } from '@/components/navigation/Logo';
import { api, ApiClientError, errorMessage } from '@/lib/api';
import { LanguageToggle, useTestLanguage } from './LanguageToggle';
import { pickLocalizedText } from '@/lib/bilingual';

interface StartResponse {
  attempt: { id: string; started_at: string; expires_at: string; server_now: string; duration_minutes: number; resumed: boolean };
  test: { id: string; title: string; title_mr?: string | null; instructions: string | null; instructions_mr?: string | null };
  questions: StudentQuestion[];
  saved_answers: { questionId: string; selectedAnswer: AnswerOption | null }[];
}

const LETTERS: AnswerOption[] = ['A', 'B', 'C', 'D'];

function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function TestRunner({
  testSeriesId,
  title,
  titleMr = null,
  durationMinutes,
  questionCount,
  negativeMarks = 0,
  instructions,
  instructionsMr = null,
}: {
  testSeriesId: string;
  title: string;
  titleMr?: string | null;
  durationMinutes: number;
  questionCount: number;
  negativeMarks?: number;
  instructions: string | null;
  instructionsMr?: string | null;
}) {
  const router = useRouter();
  const [lang, setLang] = useTestLanguage('en');
  const [phase, setPhase] = useState<'intro' | 'starting' | 'running' | 'submitting' | 'error'>('intro');
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<StartResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerOption | null>>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(durationMinutes * 60_000);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');

  // Anti-cheating & screen-leave states
  const [violationActive, setViolationActive] = useState(false);
  const [violationSeconds, setViolationSeconds] = useState(10);
  const [screenshotWarning, setScreenshotWarning] = useState(false);
  const violationStartedAtRef = useRef<number | null>(null);
  const violationTimerRef = useRef<NodeJS.Timeout | null>(null);
  const screenshotWarningTimerRef = useRef<NodeJS.Timeout | null>(null);

  const clockOffset = useRef(0); // server_now - client_now, so the timer follows the server clock
  const dirty = useRef<Set<string>>(new Set());
  const submittedRef = useRef(false);

  const questions = useMemo(() => data?.questions ?? [], [data]);
  const current = questions[index];
  const storageKey = data ? `nlu-attempt-${data.attempt.id}` : null;

  const startViolation = useCallback(() => {
    if (submittedRef.current || violationStartedAtRef.current !== null) return;
    violationStartedAtRef.current = Date.now();
    setViolationActive(true);
    setViolationSeconds(10);
  }, []);

  const cancelViolation = useCallback(() => {
    if (violationTimerRef.current) {
      clearInterval(violationTimerRef.current);
      violationTimerRef.current = null;
    }
    violationStartedAtRef.current = null;
    setViolationActive(false);
    setViolationSeconds(10);
  }, []);

  // ---------------------------------------------------------------- submit
  const submit = useCallback(async (auto = false) => {
    if (!data || submittedRef.current) return;
    submittedRef.current = true;
    setConfirmOpen(false);
    setPhase('submitting');
    const payload = {
      attemptId: data.attempt.id,
      answers: data.questions.map((q) => ({ questionId: q.id, selectedAnswer: answers[q.id] ?? null })),
    };
    for (let tryNo = 0; tryNo < 3; tryNo++) {
      try {
        await api(`/api/tests/${testSeriesId}/submit`, { method: 'POST', json: payload });
        try { sessionStorage.removeItem(`nlu-attempt-${data.attempt.id}`); } catch {}
        router.replace(`/results/${data.attempt.id}`);
        return;
      } catch (err) {
        // Already submitted (e.g. double click or another tab) — the result exists.
        if (err instanceof ApiClientError && err.status === 409) {
          router.replace(`/results/${data.attempt.id}`);
          return;
        }
        if (tryNo === 2 || (err instanceof ApiClientError && err.status !== 0 && err.status < 500)) {
          submittedRef.current = false;
          setPhase('running');
          setError(`${auto ? 'Time is up, but the' : 'The'} submission failed: ${errorMessage(err)}. Your answers are saved — please try again.`);
          return;
        }
        await new Promise((r) => setTimeout(r, 1500 * (tryNo + 1)));
      }
    }
  }, [answers, data, router, testSeriesId]);

  // ---------------------------------------------------------------- anti-screenshot & anti-copy protection
  useEffect(() => {
    if (phase !== 'running') return;

    const showScreenshotAlert = () => {
      setScreenshotWarning(true);
      if (screenshotWarningTimerRef.current) clearTimeout(screenshotWarningTimerRef.current);
      screenshotWarningTimerRef.current = setTimeout(() => {
        setScreenshotWarning(false);
      }, 3500);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      const keyUpper = e.key.toUpperCase();

      // PrintScreen key
      if (e.key === 'PrintScreen' || keyUpper === 'PRINTSCREEN' || e.code === 'PrintScreen') {
        e.preventDefault();
        showScreenshotAlert();
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText('').catch(() => {});
          }
        } catch {}
        return;
      }

      // Screenshot Shortcuts (Win+Shift+S, Cmd+Shift+3/4/5, Ctrl+Shift+S)
      if (
        (e.shiftKey && (isCmdOrCtrl || e.key === 'Meta' || e.key === 'Win')) ||
        (isCmdOrCtrl && e.shiftKey && ['S', '3', '4', '5'].includes(keyUpper))
      ) {
        e.preventDefault();
        showScreenshotAlert();
        return;
      }

      // Copy / Cut / SelectAll shortcuts (Ctrl/Cmd + C, X, A) - if not in editable input field
      if (isCmdOrCtrl && ['C', 'X', 'A'].includes(keyUpper)) {
        if (!isInput) {
          e.preventDefault();
          showScreenshotAlert();
        }
      }
    };

    const handleCopyCutSelect = (e: Event) => {
      const isInput = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if (!isInput) {
        e.preventDefault();
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText('').catch(() => {});
          }
        } catch {}
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    document.addEventListener('copy', handleCopyCutSelect, true);
    document.addEventListener('cut', handleCopyCutSelect, true);
    document.addEventListener('contextmenu', handleContextMenu, true);
    document.addEventListener('selectstart', handleCopyCutSelect, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      document.removeEventListener('copy', handleCopyCutSelect, true);
      document.removeEventListener('cut', handleCopyCutSelect, true);
      document.removeEventListener('contextmenu', handleContextMenu, true);
      document.removeEventListener('selectstart', handleCopyCutSelect, true);
      if (screenshotWarningTimerRef.current) clearTimeout(screenshotWarningTimerRef.current);
    };
  }, [phase]);

  // ---------------------------------------------------------------- anti-cheat tab-switch detection
  useEffect(() => {
    if (phase !== 'running' || submittedRef.current) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        startViolation();
      } else if (document.visibilityState === 'visible') {
        if (violationStartedAtRef.current !== null) {
          const elapsedSec = Math.floor((Date.now() - violationStartedAtRef.current) / 1000);
          if (elapsedSec >= 10) {
            cancelViolation();
            submit(true);
          } else {
            cancelViolation();
          }
        }
      }
    };

    const handleWindowBlur = () => {
      startViolation();
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === 'visible' && violationStartedAtRef.current !== null) {
        const elapsedSec = Math.floor((Date.now() - violationStartedAtRef.current) / 1000);
        if (elapsedSec >= 10) {
          cancelViolation();
          submit(true);
        } else {
          cancelViolation();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [phase, startViolation, cancelViolation, submit]);

  // ---------------------------------------------------------------- start / resume
  async function begin() {
    setPhase('starting');
    setError(null);
    try {
      const res = await api<StartResponse>(`/api/tests/${testSeriesId}/start`, { method: 'POST' });
      clockOffset.current = new Date(res.attempt.server_now).getTime() - Date.now();
      const restored: Record<string, AnswerOption | null> = {};
      for (const a of res.saved_answers) restored[a.questionId] = a.selectedAnswer;
      // Local backup covers answers chosen after the last successful autosave (e.g. a refresh while offline).
      try {
        const local = JSON.parse(sessionStorage.getItem(`nlu-attempt-${res.attempt.id}`) ?? 'null');
        if (local?.answers) Object.assign(restored, local.answers);
        if (local?.marked) setMarked(new Set(local.marked));
      } catch {}
      setAnswers(restored);
      setVisited(new Set(res.questions[0] ? [res.questions[0].id] : []));
      setData(res);
      setRemaining(new Date(res.attempt.expires_at).getTime() - (Date.now() + clockOffset.current));
      setPhase('running');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'PURCHASE_REQUIRED') return router.replace(`/unlock/${testSeriesId}`);
      if (err instanceof ApiClientError && err.code === 'PROFILE_INCOMPLETE') return router.replace(`/complete-profile?next=/tests/${testSeriesId}`);
      if (err instanceof ApiClientError && err.status === 401) return router.replace(`/login?next=/tests/${testSeriesId}`);
      if (err instanceof ApiClientError && err.code === 'ATTEMPT_ALREADY_USED') {
        const attemptId = (err.details as any)?.attemptId;
        if (attemptId) {
          return router.replace(`/results/${attemptId}`);
        }
      }
      setError(errorMessage(err));
      setPhase('error');
    }
  }



  useEffect(() => {
    if (!violationActive || phase !== 'running' || submittedRef.current || !violationStartedAtRef.current) {
      if (violationTimerRef.current) {
        clearInterval(violationTimerRef.current);
        violationTimerRef.current = null;
      }
      return;
    }

    const checkViolation = () => {
      if (!violationStartedAtRef.current) return;
      const elapsedSec = Math.floor((Date.now() - violationStartedAtRef.current) / 1000);
      const remainingSec = Math.max(0, 10 - elapsedSec);
      setViolationSeconds(remainingSec);

      if (elapsedSec >= 10) {
        if (violationTimerRef.current) {
          clearInterval(violationTimerRef.current);
          violationTimerRef.current = null;
        }
        violationStartedAtRef.current = null;
        setViolationActive(false);
        submit(true);
      }
    };

    checkViolation();
    violationTimerRef.current = setInterval(checkViolation, 250);

    return () => {
      if (violationTimerRef.current) {
        clearInterval(violationTimerRef.current);
        violationTimerRef.current = null;
      }
    };
  }, [violationActive, phase, submit]);

  // ---------------------------------------------------------------- timer
  useEffect(() => {
    if (phase !== 'running' || !data) return;
    const expires = new Date(data.attempt.expires_at).getTime();
    const tick = () => {
      const left = expires - (Date.now() + clockOffset.current);
      setRemaining(left);
      if (left <= 0) submit(true);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [phase, data, submit]);

  // ---------------------------------------------------------------- persistence
  useEffect(() => {
    if (!storageKey) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ answers, marked: [...marked] })); } catch {}
  }, [answers, marked, storageKey]);

  useEffect(() => {
    if (phase !== 'running' || !data || dirty.current.size === 0) return;
    const t = setTimeout(async () => {
      const ids = [...dirty.current];
      dirty.current.clear();
      setSaveState('saving');
      try {
        await api(`/api/tests/${testSeriesId}/answers`, {
          method: 'POST',
          json: { attemptId: data.attempt.id, answers: ids.map((id) => ({ questionId: id, selectedAnswer: answers[id] ?? null })) },
        });
        setSaveState('saved');
      } catch {
        ids.forEach((id) => dirty.current.add(id));
        setSaveState('offline');
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [answers, phase, data, testSeriesId]);

  useEffect(() => {
    if (phase !== 'running') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  // ---------------------------------------------------------------- actions
  const choose = useCallback((qid: string, letter: AnswerOption) => {
    dirty.current.add(qid);
    setAnswers((prev) => ({ ...prev, [qid]: prev[qid] === letter ? null : letter }));
  }, []);

  const goTo = useCallback((i: number) => {
    if (!data) return;
    const next = Math.max(0, Math.min(data.questions.length - 1, i));
    setIndex(next);
    setVisited((v) => new Set(v).add(data.questions[next].id));
    setNavOpen(false);
  }, [data]);

  useEffect(() => {
    if (phase !== 'running' || !current || confirmOpen || violationActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const k = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D'].includes(k)) choose(current.id, k as AnswerOption);
      else if (['1', '2', '3', '4'].includes(k)) choose(current.id, LETTERS[Number(k) - 1]);
      else if (e.key === 'ArrowRight') goTo(index + 1);
      else if (e.key === 'ArrowLeft') goTo(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, current, index, confirmOpen, violationActive, choose, goTo]);

  const counts = useMemo(() => {
    const answered = questions.filter((q) => answers[q.id]).length;
    return { answered, unanswered: questions.length - answered, marked: questions.filter((q) => marked.has(q.id)).length };
  }, [questions, answers, marked]);

  // ---------------------------------------------------------------- screens
  if (phase === 'intro' || phase === 'starting' || phase === 'error') {
    const introTitle = pickLocalizedText(title, titleMr, lang);
    const introInstructions = pickLocalizedText(instructions, instructionsMr, lang);
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-4 py-10">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link href={`/test-series/${testSeriesId}`} className="flex items-center gap-2 text-sm text-muted hover:text-brand-600">
            <LogoMark className="size-6" /> ← Back to test details
          </Link>
          <LanguageToggle lang={lang} onChange={setLang} />
        </div>
        <Card className="p-7 sm:p-9">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-600">
              {lang === 'mr' ? 'सुरू करण्यापूर्वी' : 'Before you begin'}
            </div>
            <span className="rounded-full bg-purple-50 px-2.5 py-0.5 text-[11px] font-semibold text-purple-700">
              EN • मराठी
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold leading-snug">{introTitle}</h1>
          <div className="mt-5 grid grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg bg-sunken p-3"><div className="text-muted">{lang === 'mr' ? 'प्रश्न' : 'Questions'}</div><div className="font-serif text-xl">{questionCount}</div></div>
            <div className="rounded-lg bg-sunken p-3"><div className="text-muted">{lang === 'mr' ? 'वेळ मर्यादा' : 'Time limit'}</div><div className="font-serif text-xl">{durationMinutes} min</div></div>
            <div className="rounded-lg bg-sunken p-3"><div className="text-muted">{lang === 'mr' ? 'नकारात्मक गुण' : 'Negative marks'}</div><div className="font-serif text-xl">{negativeMarks > 0 ? `-${negativeMarks}` : 'None'}</div></div>
          </div>
          {introInstructions && (
            <ul className="mt-5 space-y-1.5 text-sm text-ink-2">
              {introInstructions.split('\n').filter(Boolean).map((l, i) => <li key={i}>• {l}</li>)}
            </ul>
          )}
          <p className="mt-4 text-xs text-muted">
            {lang === 'mr'
              ? 'टीप: चाचणी दरम्यानही तुम्ही कधीही वरच्या बारमधून English आणि मराठी भाषा बदलू शकता.'
              : 'Tip: You can switch between English and मराठी anytime during the test. Keys A–D (or 1–4) select answers and ←/→ move between questions.'}
          </p>
          {error && <Alert className="mt-5">{error}</Alert>}
          <Button size="lg" className="mt-6 w-full" onClick={begin} loading={phase === 'starting'} data-testid="begin-test">
            {phase === 'error' ? 'Try again' : lang === 'mr' ? 'चाचणी सुरू करा (Begin test)' : 'Begin test'}
          </Button>
        </Card>
      </div>
    );
  }

  if (!data || !current) return null;
  const lowTime = remaining < 60_000;
  const q = current;
  const activeTitle = pickLocalizedText(data.test.title, data.test.title_mr, lang);
  const activeQuestionText = pickLocalizedText(q.question_text, q.question_text_mr, lang);

  return (
    <div
      className="flex min-h-dvh flex-col select-none"
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Screenshot protection warning toast */}
      {screenshotWarning && phase === 'running' && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 animate-bounce-in">
          <div className="flex items-center gap-2.5 rounded-full border border-bad/30 bg-bad-50 px-5 py-2.5 text-xs font-semibold text-bad shadow-lg backdrop-blur-sm">
            <span>⚠️</span>
            <span>Screenshot actions are not allowed during the test.</span>
          </div>
        </div>
      )}

      {/* Anti-Cheating Tab Switch Warning Modal */}
      {violationActive && phase === 'running' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/75 backdrop-blur-sm p-4 animate-fade-in"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="cheat-warning-title"
          aria-describedby="cheat-warning-desc"
        >
          <Card className="w-full max-w-md border-2 border-bad/40 p-6 text-center shadow-2xl">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-bad-50 text-2xl font-bold text-bad">
              ⚠️
            </div>
            <h2 id="cheat-warning-title" className="mt-4 text-2xl font-bold text-ink">
              You left the test
            </h2>
            <p id="cheat-warning-desc" className="mt-2 text-sm text-ink-2">
              Return to the test within 10 seconds or your test will be submitted automatically.
            </p>
            <div className="mt-6 rounded-xl border border-bad/30 bg-bad-50/80 py-4 px-6">
              <div className="font-mono text-4xl font-black tabular-nums text-bad">
                {violationSeconds}
              </div>
              <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-bad">
                {violationSeconds === 1 ? 'second remaining' : 'seconds remaining'}
              </div>
            </div>
            <p className="mt-4 text-xs text-muted">
              If you do not return to this window before the timer expires, your test will be automatically submitted.
            </p>
          </Card>
        </div>
      )}

      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 sm:gap-3 px-4">
          <LogoMark className="size-7 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{activeTitle}</div>
            <div className="text-xs text-muted">
              {counts.answered}/{questions.length} answered
              <span className="ml-2 hidden sm:inline">
                {saveState === 'saving' ? '· Saving…' : saveState === 'saved' ? '· All changes saved' : saveState === 'offline' ? '· Offline — will retry' : ''}
              </span>
            </div>
          </div>
          <LanguageToggle lang={lang} onChange={setLang} compact />
          <div
            className={cx('rounded-lg px-2.5 sm:px-3 py-1.5 font-mono text-sm sm:text-base font-semibold tabular-nums', lowTime ? 'bg-bad-50 text-bad' : 'bg-sunken text-ink')}
            role="timer"
            aria-live={lowTime ? 'assertive' : 'off'}
            aria-label="Time remaining"
          >
            {formatClock(remaining)}
          </div>
          <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={phase === 'submitting'}>Submit</Button>
        </div>
        <div className="h-1 bg-sunken">
          <div className="h-1 bg-brand-500 transition-all" style={{ width: `${(counts.answered / questions.length) * 100}%` }} />
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_280px]">
        {/* Question */}
        <section aria-labelledby="question-text">
          {error && <Alert className="mb-4">{error}</Alert>}
          <Card className="p-5 sm:p-8">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-muted">Question {index + 1} of {questions.length}</span>
              <button
                type="button"
                onClick={() => setMarked((m) => { const n = new Set(m); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}
                className={cx('flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors', marked.has(q.id) ? 'bg-warn-50 text-warn' : 'text-muted hover:bg-sunken')}
                aria-pressed={marked.has(q.id)}
              >
                <svg className="size-4" viewBox="0 0 20 20" fill={marked.has(q.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M5 3h10v14l-5-3.5L5 17z" /></svg>
                {marked.has(q.id) ? 'Marked for review' : 'Mark for review'}
              </button>
            </div>
            <p id="question-text" className="mt-5 font-serif text-lg leading-relaxed text-ink sm:text-xl">{activeQuestionText}</p>
            <div className="mt-6 space-y-2.5" role="radiogroup" aria-labelledby="question-text">
              {LETTERS.map((letter) => {
                const selected = answers[q.id] === letter;
                const lower = letter.toLowerCase();
                const optionText = pickLocalizedText(
                  q[`option_${lower}` as 'option_a'],
                  q[`option_${lower}_mr` as 'option_a_mr'],
                  lang,
                );
                return (
                  <button
                    key={letter}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => choose(q.id, letter)}
                    className={cx(
                      'flex w-full items-start gap-3 rounded-lg border px-4 py-3.5 text-left transition-colors',
                      selected ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-line-strong hover:border-brand-200 hover:bg-sunken/60',
                    )}
                  >
                    <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                      selected ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong text-ink-2')}>{letter}</span>
                    <span className="pt-0.5 text-[0.95rem] text-ink">{optionText}</span>
                  </button>
                );
              })}
            </div>
          </Card>
          <div className="mt-4 flex items-center justify-between gap-2">
            <Button variant="secondary" onClick={() => goTo(index - 1)} disabled={index === 0}>← Previous</Button>
            <Button variant="ghost" className="lg:hidden" onClick={() => setNavOpen(true)}>All questions</Button>
            {index < questions.length - 1 ? (
              <Button onClick={() => goTo(index + 1)}>Next →</Button>
            ) : (
              <Button onClick={() => setConfirmOpen(true)}>Finish</Button>
            )}
          </div>
        </section>

        {/* Navigator */}
        <aside className={cx('lg:block', navOpen ? 'fixed inset-0 z-30 flex items-end bg-ink/40 lg:static lg:bg-transparent' : 'hidden')} onClick={() => setNavOpen(false)}>
          <Card className="w-full rounded-b-none p-5 lg:sticky lg:top-24 lg:rounded-b-card" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-sans text-sm font-semibold">Questions</h2>
              <button type="button" className="text-sm text-muted lg:hidden" onClick={() => setNavOpen(false)}>Close</button>
            </div>
            <div className="mt-4 grid grid-cols-6 gap-2 lg:grid-cols-5">
              {questions.map((item, i) => {
                const answered = Boolean(answers[item.id]);
                const isMarked = marked.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goTo(i)}
                    aria-label={`Question ${i + 1}${answered ? ', answered' : ''}${isMarked ? ', marked for review' : ''}`}
                    aria-current={i === index}
                    className={cx(
                      'relative flex aspect-square items-center justify-center rounded-md border text-sm font-medium tabular-nums transition-colors',
                      answered ? 'border-brand-600 bg-brand-600 text-white' : visited.has(item.id) ? 'border-line-strong bg-sunken text-ink-2' : 'border-line text-muted',
                      i === index && 'ring-2 ring-accent ring-offset-1',
                    )}
                  >
                    {i + 1}
                    {isMarked && <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-warn ring-2 ring-surface" />}
                  </button>
                );
              })}
            </div>
            <ul className="mt-5 space-y-1.5 text-xs text-muted">
              <li className="flex items-center gap-2"><span className="size-3 rounded-sm bg-brand-600" /> Answered ({counts.answered})</li>
              <li className="flex items-center gap-2"><span className="size-3 rounded-sm border border-line-strong bg-sunken" /> Not answered ({counts.unanswered})</li>
              <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-warn" /> Marked for review ({counts.marked})</li>
            </ul>
          </Card>
        </aside>
      </div>

      {/* Submit confirmation */}
      {(confirmOpen || phase === 'submitting') && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="submit-title">
          <Card className="animate-fade-up w-full max-w-sm p-6">
            <h2 id="submit-title" className="text-xl font-semibold">{phase === 'submitting' ? 'Submitting…' : 'Submit your test?'}</h2>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-brand-50 p-2"><dt className="text-xs text-brand-700">Answered</dt><dd className="font-serif text-xl">{counts.answered}</dd></div>
              <div className="rounded-lg bg-sunken p-2"><dt className="text-xs text-muted">Unanswered</dt><dd className="font-serif text-xl">{counts.unanswered}</dd></div>
              <div className="rounded-lg bg-warn-50 p-2"><dt className="text-xs text-warn">Marked</dt><dd className="font-serif text-xl">{counts.marked}</dd></div>
            </dl>
            {negativeMarks > 0 && phase !== 'submitting' && (
              <p className="mt-2 text-xs text-bad">Incorrect answers deduct {negativeMarks} marks each.</p>
            )}
            {counts.unanswered > 0 && phase !== 'submitting' && (
              <p className="mt-3 text-sm text-muted">Unanswered questions score zero. You can go back and answer them.</p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              {phase !== 'submitting' && <Button variant="secondary" onClick={() => setConfirmOpen(false)}>Keep working</Button>}
              <Button onClick={() => submit(false)} loading={phase === 'submitting'} data-testid="confirm-submit">Submit test</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
