import 'server-only';
import { detectScriptLanguage } from '../bilingual';
import type { TestLanguage } from '@/types';
import type { QuestionInput, TestSeriesInput } from '../validation';

const GTX_URL = 'https://translate.googleapis.com/translate_a/single';

/**
 * Translates a single text string between English ('en') and Marathi ('mr').
 * Uses Google Translate GTX endpoint (fast, supports full Unicode Devanagari + newlines),
 * with optional Gemini fallback if configured, and graceful degradation to original text.
 */
export async function translateText(
  text: string,
  from: TestLanguage,
  to: TestLanguage,
): Promise<string> {
  const trimmed = text?.trim();
  if (!trimmed || from === to) return text;

  try {
    const res = await fetch(`${GTX_URL}?client=gtx&sl=${from}&tl=${to}&dt=t`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: `q=${encodeURIComponent(trimmed)}`,
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json = (await res.json()) as unknown[];
      if (Array.isArray(json) && Array.isArray(json[0])) {
        const translated = (json[0] as [string | null][])
          .map((seg) => (Array.isArray(seg) ? seg[0] ?? '' : ''))
          .join('')
          .trim();
        if (translated) return translated;
      }
    }
  } catch {
    // Fall through to Gemini fallback
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const targetName = to === 'mr' ? 'Marathi (Devanagari script)' : 'English';
      const sourceName = from === 'mr' ? 'Marathi' : 'English';
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Translate the following ${sourceName} nursing exam text accurately into ${targetName}. Output ONLY the translated text without quotes or extra commentary.\n\n${trimmed}`,
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.1 },
          }),
          signal: AbortSignal.timeout(10000),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
        if (out) return out;
      }
    } catch {
      // Fallback to original text below
    }
  }

  return text;
}

async function runWithConcurrency<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= tasks.length) break;
      results[idx] = await tasks[idx]();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Translates an array of texts efficiently in batches.
 * Single-line entries are packed with `\n` separators for high throughput,
 * verifying exact 1:1 line count and automatically falling back to individual calls if needed.
 */
export async function translateTexts(
  texts: string[],
  from: TestLanguage,
  to: TestLanguage,
): Promise<string[]> {
  if (texts.length === 0 || from === to) return texts;

  const out = [...texts];
  const singleLineIndices: number[] = [];
  const multiLineIndices: number[] = [];

  for (let i = 0; i < texts.length; i++) {
    const t = texts[i]?.trim();
    if (!t) continue;
    if (/\r?\n/.test(t)) {
      multiLineIndices.push(i);
    } else {
      singleLineIndices.push(i);
    }
  }

  // Group single-line entries into chunks <= 20 items and <= 2500 chars
  const chunks: number[][] = [];
  let currentChunk: number[] = [];
  let currentChars = 0;

  for (const idx of singleLineIndices) {
    const len = texts[idx].trim().length + 1;
    if (currentChunk.length >= 20 || (currentChunk.length > 0 && currentChars + len > 2500)) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentChars = 0;
    }
    currentChunk.push(idx);
    currentChars += len;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  const chunkTasks = chunks.map((chunk) => async () => {
    const payload = chunk.map((idx) => texts[idx].trim()).join('\n');
    try {
      const res = await fetch(`${GTX_URL}?client=gtx&sl=${from}&tl=${to}&dt=t`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: `q=${encodeURIComponent(payload)}`,
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const json = (await res.json()) as unknown[];
        if (Array.isArray(json) && Array.isArray(json[0])) {
          const joined = (json[0] as [string | null][])
            .map((seg) => (Array.isArray(seg) ? seg[0] ?? '' : ''))
            .join('');
          const lines = joined.split(/\r?\n/);
          if (lines.length === chunk.length) {
            chunk.forEach((origIdx, pos) => {
              const val = lines[pos]?.trim();
              if (val) out[origIdx] = val;
            });
            return;
          }
        }
      }
    } catch {
      // Fallback to individual calls for this chunk below
    }

    await runWithConcurrency(
      chunk.map((origIdx) => async () => {
        out[origIdx] = await translateText(texts[origIdx], from, to);
      }),
      6,
    );
  });

  const multiTasks = multiLineIndices.map((origIdx) => async () => {
    out[origIdx] = await translateText(texts[origIdx], from, to);
  });

  await runWithConcurrency([...chunkTasks, ...multiTasks], 6);
  return out;
}

export interface BilingualTestSeriesFields {
  title: string;
  title_mr: string | null;
  description: string | null;
  description_mr: string | null;
  instructions: string | null;
  instructions_mr: string | null;
  source_language: TestLanguage;
}

/**
 * Normalises admin test series metadata so BOTH English and Marathi are populated:
 * - Admin enters English -> translates EN -> MR
 * - Admin enters Marathi (in Marathi fields OR directly into main fields) -> translates MR -> EN
 * - Admin supplies both -> preserves both verbatim
 */
export async function resolveBilingualTestSeries(
  input: Pick<
    TestSeriesInput,
    'title' | 'title_mr' | 'description' | 'description_mr' | 'instructions' | 'instructions_mr' | 'source_language'
  >,
): Promise<BilingualTestSeriesFields> {
  let titleEn = input.title?.trim() || '';
  let titleMr = input.title_mr?.trim() || '';
  let descEn = input.description?.trim() || '';
  let descMr = input.description_mr?.trim() || '';
  let instEn = input.instructions?.trim() || '';
  let instMr = input.instructions_mr?.trim() || '';

  // Handle Marathi typed directly into the primary fields when *_mr is blank
  if (titleEn && !titleMr && detectScriptLanguage(titleEn) === 'mr') {
    titleMr = titleEn;
    titleEn = '';
  }
  if (descEn && !descMr && detectScriptLanguage(descEn) === 'mr') {
    descMr = descEn;
    descEn = '';
  }
  if (instEn && !instMr && detectScriptLanguage(instEn) === 'mr') {
    instMr = instEn;
    instEn = '';
  }

  const detectedSource: TestLanguage =
    input.source_language ||
    (titleMr && !titleEn ? 'mr' : detectScriptLanguage(titleEn || titleMr));

  const toMr: { key: 'title' | 'desc' | 'inst'; text: string }[] = [];
  const toEn: { key: 'title' | 'desc' | 'inst'; text: string }[] = [];

  if (titleEn && !titleMr) toMr.push({ key: 'title', text: titleEn });
  else if (titleMr && !titleEn) toEn.push({ key: 'title', text: titleMr });

  if (descEn && !descMr) toMr.push({ key: 'desc', text: descEn });
  else if (descMr && !descEn) toEn.push({ key: 'desc', text: descMr });

  if (instEn && !instMr) toMr.push({ key: 'inst', text: instEn });
  else if (instMr && !instEn) toEn.push({ key: 'inst', text: instMr });

  const [mrResults, enResults] = await Promise.all([
    toMr.length ? translateTexts(toMr.map((x) => x.text), 'en', 'mr') : Promise.resolve([]),
    toEn.length ? translateTexts(toEn.map((x) => x.text), 'mr', 'en') : Promise.resolve([]),
  ]);

  toMr.forEach((item, idx) => {
    const val = mrResults[idx] || item.text;
    if (item.key === 'title') titleMr = val;
    if (item.key === 'desc') descMr = val;
    if (item.key === 'inst') instMr = val;
  });

  toEn.forEach((item, idx) => {
    const val = enResults[idx] || item.text;
    if (item.key === 'title') titleEn = val;
    if (item.key === 'desc') descEn = val;
    if (item.key === 'inst') instEn = val;
  });

  return {
    title: titleEn || titleMr,
    title_mr: titleMr || null,
    description: descEn || null,
    description_mr: descMr || null,
    instructions: instEn || null,
    instructions_mr: instMr || null,
    source_language: detectedSource,
  };
}

export interface BilingualQuestionFields {
  question_text: string;
  question_text_mr: string | null;
  option_a: string;
  option_a_mr: string | null;
  option_b: string;
  option_b_mr: string | null;
  option_c: string;
  option_c_mr: string | null;
  option_d: string;
  option_d_mr: string | null;
  correct_answer: QuestionInput['correct_answer'];
  explanation: string | null;
  explanation_mr: string | null;
  source_language: TestLanguage;
}

/**
 * Resolves a batch of questions (manual, edited, CSV/HTML/Text imported, or AI-generated)
 * so EVERY question is persisted with both English and Marathi versions.
 */
export async function resolveBilingualQuestions(inputs: QuestionInput[]): Promise<BilingualQuestionFields[]> {
  if (inputs.length === 0) return [];

  const working = inputs.map((raw) => {
    let qEn = raw.question_text?.trim() || '';
    let qMr = raw.question_text_mr?.trim() || '';
    let aEn = raw.option_a?.trim() || '';
    let aMr = raw.option_a_mr?.trim() || '';
    let bEn = raw.option_b?.trim() || '';
    let bMr = raw.option_b_mr?.trim() || '';
    let cEn = raw.option_c?.trim() || '';
    let cMr = raw.option_c_mr?.trim() || '';
    let dEn = raw.option_d?.trim() || '';
    let dMr = raw.option_d_mr?.trim() || '';
    let expEn = raw.explanation?.trim() || '';
    let expMr = raw.explanation_mr?.trim() || '';

    // Check if primary fields actually contain Marathi script while *_mr fields are blank
    const primaryIsMarathi =
      !qMr &&
      (detectScriptLanguage(qEn) === 'mr' ||
        detectScriptLanguage([qEn, aEn, bEn, cEn, dEn].join(' ')) === 'mr');

    if (primaryIsMarathi) {
      qMr = qEn;
      qEn = '';
      if (!aMr) { aMr = aEn; aEn = ''; }
      if (!bMr) { bMr = bEn; bEn = ''; }
      if (!cMr) { cMr = cEn; cEn = ''; }
      if (!dMr) { dMr = dEn; dEn = ''; }
      if (!expMr && expEn) { expMr = expEn; expEn = ''; }
    } else if (expEn && !expMr && detectScriptLanguage(expEn) === 'mr') {
      expMr = expEn;
      expEn = '';
    }

    const sourceLang: TestLanguage =
      raw.source_language ||
      (primaryIsMarathi || (qMr && !qEn) ? 'mr' : detectScriptLanguage(qEn || qMr));

    return {
      qEn, qMr, aEn, aMr, bEn, bMr, cEn, cMr, dEn, dMr, expEn, expMr,
      correct_answer: raw.correct_answer,
      sourceLang,
    };
  });

  type FieldKey = 'q' | 'a' | 'b' | 'c' | 'd' | 'exp';
  const toMrRequests: { row: number; key: FieldKey; text: string }[] = [];
  const toEnRequests: { row: number; key: FieldKey; text: string }[] = [];

  working.forEach((w, row) => {
    const pairs: [FieldKey, string, string][] = [
      ['q', w.qEn, w.qMr],
      ['a', w.aEn, w.aMr],
      ['b', w.bEn, w.bMr],
      ['c', w.cEn, w.cMr],
      ['d', w.dEn, w.dMr],
      ['exp', w.expEn, w.expMr],
    ];
    for (const [key, enVal, mrVal] of pairs) {
      if (enVal && !mrVal) toMrRequests.push({ row, key, text: enVal });
      else if (mrVal && !enVal) toEnRequests.push({ row, key, text: mrVal });
    }
  });

  const [mrTranslations, enTranslations] = await Promise.all([
    toMrRequests.length ? translateTexts(toMrRequests.map((r) => r.text), 'en', 'mr') : Promise.resolve([]),
    toEnRequests.length ? translateTexts(toEnRequests.map((r) => r.text), 'mr', 'en') : Promise.resolve([]),
  ]);

  toMrRequests.forEach((req, idx) => {
    const val = mrTranslations[idx] || req.text;
    const w = working[req.row];
    if (req.key === 'q') w.qMr = val;
    if (req.key === 'a') w.aMr = val;
    if (req.key === 'b') w.bMr = val;
    if (req.key === 'c') w.cMr = val;
    if (req.key === 'd') w.dMr = val;
    if (req.key === 'exp') w.expMr = val;
  });

  toEnRequests.forEach((req, idx) => {
    const val = enTranslations[idx] || req.text;
    const w = working[req.row];
    if (req.key === 'q') w.qEn = val;
    if (req.key === 'a') w.aEn = val;
    if (req.key === 'b') w.bEn = val;
    if (req.key === 'c') w.cEn = val;
    if (req.key === 'd') w.dEn = val;
    if (req.key === 'exp') w.expEn = val;
  });

  return working.map((w) => ({
    question_text: w.qEn || w.qMr,
    question_text_mr: w.qMr || null,
    option_a: w.aEn || w.aMr,
    option_a_mr: w.aMr || null,
    option_b: w.bEn || w.bMr,
    option_b_mr: w.bMr || null,
    option_c: w.cEn || w.cMr,
    option_c_mr: w.cMr || null,
    option_d: w.dEn || w.dMr,
    option_d_mr: w.dMr || null,
    correct_answer: w.correct_answer,
    explanation: w.expEn || null,
    explanation_mr: w.expMr || null,
    source_language: w.sourceLang,
  }));
}
