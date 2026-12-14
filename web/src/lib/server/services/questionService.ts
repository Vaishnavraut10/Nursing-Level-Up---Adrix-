import 'server-only';
import type { PoolClient } from 'pg';
import { query, queryOne, transaction, type Queryable } from '../db';
import { ApiError, Errors } from '../../errors';
import type { Question, ReviewStatus, StudentQuestion, User } from '@/types';
import type { QuestionInput } from '../../validation';
import { logAudit } from './auditService';
import { resolveBilingualQuestions, type BilingualQuestionFields } from '../translation';

const ADMIN_COLUMNS = `id, test_series_id, question_text, question_text_mr, option_a, option_a_mr, option_b, option_b_mr,
  option_c, option_c_mr, option_d, option_d_mr, correct_answer, explanation, explanation_mr, source_language,
  question_order, source, source_document_id, review_status, created_at, updated_at`;

/**
 * Student-facing column allow-list. correct_answer and explanation are deliberately absent:
 * they are never selected for a student before the attempt is submitted (PRD §2.5, §39).
 */
const STUDENT_COLUMNS = `id, question_text, question_text_mr, option_a, option_a_mr, option_b, option_b_mr,
  option_c, option_c_mr, option_d, option_d_mr, source_language, question_order`;

export async function listForAttempt(questionIds: string[], db?: Queryable): Promise<StudentQuestion[]> {
  if (questionIds.length === 0) return [];
  return query<StudentQuestion>(
    `SELECT ${STUDENT_COLUMNS} FROM questions WHERE id = ANY($1::uuid[])
      ORDER BY array_position($1::uuid[], id)`,
    [questionIds],
    db,
  );
}

export async function approvedIdsForSeries(testSeriesId: string, db?: Queryable): Promise<string[]> {
  const rows = await query<{ id: string }>(
    `SELECT id FROM questions WHERE test_series_id = $1 AND review_status = 'APPROVED' ORDER BY question_order, created_at`,
    [testSeriesId],
    db,
  );
  return rows.map((r) => r.id);
}

export async function listForAdmin(testSeriesId: string, review?: ReviewStatus): Promise<Question[]> {
  return query<Question>(
    `SELECT ${ADMIN_COLUMNS} FROM questions
      WHERE test_series_id = $1 AND ($2::question_review_status IS NULL OR review_status = $2)
      ORDER BY (review_status = 'APPROVED') DESC, question_order`,
    [testSeriesId, review ?? null],
  );
}

export async function getById(id: string) {
  return queryOne<Question>(`SELECT ${ADMIN_COLUMNS} FROM questions WHERE id = $1`, [id]);
}

async function nextOrder(testSeriesId: string, db: Queryable) {
  // Lock the parent row so concurrent inserts can't compute the same order number.
  await query(`SELECT 1 FROM test_series WHERE id = $1 FOR UPDATE`, [testSeriesId], db);
  const row = await queryOne<{ next: number }>(
    `SELECT COALESCE(MAX(question_order), 0) + 1 AS next FROM questions WHERE test_series_id = $1`,
    [testSeriesId],
    db,
  );
  return row!.next;
}

export async function create(testSeriesId: string, input: QuestionInput, admin: User) {
  const [bilingual] = await resolveBilingualQuestions([input]);
  return transaction(async (db) => {
    const series = await queryOne(`SELECT 1 FROM test_series WHERE id = $1`, [testSeriesId], db);
    if (!series) throw Errors.notFound('Test series');
    const order = await nextOrder(testSeriesId, db);
    const row = await queryOne<Question>(
      `INSERT INTO questions (
         test_series_id, question_text, question_text_mr, option_a, option_a_mr, option_b, option_b_mr,
         option_c, option_c_mr, option_d, option_d_mr, correct_answer, explanation, explanation_mr,
         source_language, question_order, source, review_status
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'MANUAL','APPROVED')
       RETURNING ${ADMIN_COLUMNS}`,
      [
        testSeriesId,
        bilingual.question_text,
        bilingual.question_text_mr,
        bilingual.option_a,
        bilingual.option_a_mr,
        bilingual.option_b,
        bilingual.option_b_mr,
        bilingual.option_c,
        bilingual.option_c_mr,
        bilingual.option_d,
        bilingual.option_d_mr,
        bilingual.correct_answer,
        bilingual.explanation,
        bilingual.explanation_mr,
        bilingual.source_language,
        order,
      ],
      db,
    );
    await logAudit(admin.id, 'QUESTION_CREATED', 'question', row!.id, { test_series_id: testSeriesId }, db);
    return row!;
  });
}

export async function insertMany(
  db: PoolClient,
  testSeriesId: string,
  questions: (QuestionInput | BilingualQuestionFields)[],
  opts: { source: 'IMPORTED' | 'AI_GENERATED'; reviewStatus: ReviewStatus; documentId?: string | null },
) {
  let order = await nextOrder(testSeriesId, db);
  const ids: string[] = [];
  for (const q of questions) {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO questions (
         test_series_id, question_text, question_text_mr, option_a, option_a_mr, option_b, option_b_mr,
         option_c, option_c_mr, option_d, option_d_mr, correct_answer, explanation, explanation_mr,
         source_language, question_order, source, review_status, source_document_id
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
      [
        testSeriesId,
        q.question_text,
        q.question_text_mr ?? null,
        q.option_a,
        q.option_a_mr ?? null,
        q.option_b,
        q.option_b_mr ?? null,
        q.option_c,
        q.option_c_mr ?? null,
        q.option_d,
        q.option_d_mr ?? null,
        q.correct_answer,
        q.explanation ?? null,
        q.explanation_mr ?? null,
        q.source_language ?? 'en',
        order++,
        opts.source,
        opts.reviewStatus,
        opts.documentId ?? null,
      ],
      db,
    );
    ids.push(row!.id);
  }
  return ids;
}

/** Saves admin-confirmed questions from an HTML/JSON/CSV import (PRD §6.9: preview → edit → save). */
export async function importQuestions(testSeriesId: string, questions: QuestionInput[], admin: User, filename?: string) {
  const bilingual = await resolveBilingualQuestions(questions);
  return transaction(async (db) => {
    const series = await queryOne(`SELECT 1 FROM test_series WHERE id = $1`, [testSeriesId], db);
    if (!series) throw Errors.notFound('Test series');
    const ids = await insertMany(db, testSeriesId, bilingual, { source: 'IMPORTED', reviewStatus: 'APPROVED' });
    await logAudit(admin.id, 'QUESTION_IMPORTED', 'test_series', testSeriesId, { count: ids.length, filename }, db);
    return ids;
  });
}

export async function update(id: string, input: QuestionInput, admin: User) {
  const [bilingual] = await resolveBilingualQuestions([input]);
  const row = await queryOne<Question>(
    `UPDATE questions
        SET question_text = $2, question_text_mr = $3,
            option_a = $4, option_a_mr = $5,
            option_b = $6, option_b_mr = $7,
            option_c = $8, option_c_mr = $9,
            option_d = $10, option_d_mr = $11,
            correct_answer = $12,
            explanation = $13, explanation_mr = $14,
            source_language = $15
      WHERE id = $1 RETURNING ${ADMIN_COLUMNS}`,
    [
      id,
      bilingual.question_text,
      bilingual.question_text_mr,
      bilingual.option_a,
      bilingual.option_a_mr,
      bilingual.option_b,
      bilingual.option_b_mr,
      bilingual.option_c,
      bilingual.option_c_mr,
      bilingual.option_d,
      bilingual.option_d_mr,
      bilingual.correct_answer,
      bilingual.explanation,
      bilingual.explanation_mr,
      bilingual.source_language,
    ],
  );
  if (!row) throw Errors.notFound('Question');
  await logAudit(admin.id, 'QUESTION_UPDATED', 'question', id, { test_series_id: row.test_series_id });
  return row;
}

/**
 * Ensures any legacy or untranslated questions in a list have both English & Marathi persisted in DB.
 */
export async function ensureQuestionsTranslated<
  T extends {
    id?: string;
    question_id?: string;
    question_text: string;
    question_text_mr?: string | null;
    option_a: string;
    option_a_mr?: string | null;
    option_b: string;
    option_b_mr?: string | null;
    option_c: string;
    option_c_mr?: string | null;
    option_d: string;
    option_d_mr?: string | null;
    explanation?: string | null;
    explanation_mr?: string | null;
    correct_answer?: 'A' | 'B' | 'C' | 'D';
    source_language?: 'en' | 'mr';
  },
>(rows: T[]): Promise<T[]> {
  const missingIndices: number[] = [];
  rows.forEach((r, idx) => {
    const needsMr =
      !r.question_text_mr ||
      !r.option_a_mr ||
      !r.option_b_mr ||
      !r.option_c_mr ||
      !r.option_d_mr ||
      (Boolean(r.explanation) && !r.explanation_mr);
    if (needsMr) missingIndices.push(idx);
  });

  if (missingIndices.length === 0) return rows;

  const toResolve: QuestionInput[] = missingIndices.map((idx) => {
    const r = rows[idx];
    return {
      question_text: r.question_text,
      option_a: r.option_a,
      option_b: r.option_b,
      option_c: r.option_c,
      option_d: r.option_d,
      question_text_mr: r.question_text_mr ?? null,
      option_a_mr: r.option_a_mr ?? null,
      option_b_mr: r.option_b_mr ?? null,
      option_c_mr: r.option_c_mr ?? null,
      option_d_mr: r.option_d_mr ?? null,
      explanation: r.explanation ?? null,
      explanation_mr: r.explanation_mr ?? null,
      correct_answer: r.correct_answer ?? 'A',
      source_language: r.source_language,
    };
  });

  const resolved = await resolveBilingualQuestions(toResolve);
  const updated = [...rows];

  const dbUpdates: Promise<unknown>[] = [];
  missingIndices.forEach((rowIdx, pos) => {
    const orig = updated[rowIdx];
    const b = resolved[pos];
    const rowId = orig.id ?? orig.question_id;
    updated[rowIdx] = {
      ...orig,
      question_text: b.question_text,
      question_text_mr: b.question_text_mr,
      option_a: b.option_a,
      option_a_mr: b.option_a_mr,
      option_b: b.option_b,
      option_b_mr: b.option_b_mr,
      option_c: b.option_c,
      option_c_mr: b.option_c_mr,
      option_d: b.option_d,
      option_d_mr: b.option_d_mr,
      ...(orig.explanation !== undefined ? { explanation: b.explanation } : {}),
      ...(orig.explanation_mr !== undefined || b.explanation_mr ? { explanation_mr: b.explanation_mr } : {}),
      source_language: b.source_language,
    };
    if (rowId) {
      dbUpdates.push(
        query(
          `UPDATE questions
              SET question_text = $2,
                  question_text_mr = $3,
                  option_a = $4, option_a_mr = $5,
                  option_b = $6, option_b_mr = $7,
                  option_c = $8, option_c_mr = $9,
                  option_d = $10, option_d_mr = $11,
                  explanation = COALESCE($12, explanation),
                  explanation_mr = COALESCE($13, explanation_mr),
                  source_language = $14
            WHERE id = $1`,
          [
            rowId,
            b.question_text,
            b.question_text_mr,
            b.option_a,
            b.option_a_mr,
            b.option_b,
            b.option_b_mr,
            b.option_c,
            b.option_c_mr,
            b.option_d,
            b.option_d_mr,
            b.explanation,
            b.explanation_mr,
            b.source_language,
          ],
        ).catch(() => {}),
      );
    }
  });

  await Promise.all(dbUpdates);
  return updated;
}

export async function translateMissingForSeries(testSeriesId: string): Promise<number> {
  const all = await listForAdmin(testSeriesId);
  const missing = all.filter(
    (q) =>
      !q.question_text_mr ||
      !q.option_a_mr ||
      !q.option_b_mr ||
      !q.option_c_mr ||
      !q.option_d_mr ||
      (Boolean(q.explanation) && !q.explanation_mr),
  );
  if (missing.length === 0) return 0;
  await ensureQuestionsTranslated(missing);
  return missing.length;
}

export async function setReviewStatus(id: string, status: ReviewStatus, admin: User) {
  const row = await queryOne<Question>(
    `UPDATE questions SET review_status = $2 WHERE id = $1 RETURNING ${ADMIN_COLUMNS}`,
    [id, status],
  );
  if (!row) throw Errors.notFound('Question');
  if (status === 'REJECTED') await logAudit(admin.id, 'QUESTION_REJECTED', 'question', id, {});
  return row;
}

export async function remove(id: string, admin: User) {
  return transaction(async (db) => {
    const row = await queryOne<{ test_series_id: string; answered: boolean }>(
      `SELECT test_series_id, EXISTS (SELECT 1 FROM user_answers WHERE question_id = $1) AS answered
         FROM questions WHERE id = $1 FOR UPDATE`,
      [id],
      db,
    );
    if (!row) throw Errors.notFound('Question');
    if (row.answered) {
      // Historical attempts reference this question; deleting it would rewrite past results (PRD §22).
      throw new ApiError(409, 'CONFLICT', 'Students have already answered this question. Edit it instead, or archive the test series.');
    }
    await query(`DELETE FROM questions WHERE id = $1`, [id], db);
    await logAudit(admin.id, 'QUESTION_DELETED', 'question', id, { test_series_id: row.test_series_id }, db);
  });
}

/**
 * Reorders the APPROVED questions to match `orderedIds` (must be exactly that set). Drafts and rejected
 * questions are moved after them, keeping their relative order.
 */
export async function reorder(testSeriesId: string, orderedIds: string[], admin: User) {
  return transaction(async (db) => {
    const approved = await approvedIdsForSeries(testSeriesId, db);
    const given = new Set(orderedIds);
    if (given.size !== orderedIds.length || approved.length !== given.size || approved.some((id) => !given.has(id))) {
      throw Errors.validation('questionIds must list every approved question of this test series exactly once');
    }
    const others = await query<{ id: string }>(
      `SELECT id FROM questions WHERE test_series_id = $1 AND review_status <> 'APPROVED' ORDER BY question_order`,
      [testSeriesId],
      db,
    );
    const all = [...orderedIds, ...others.map((o) => o.id)];
    await db.query('SET CONSTRAINTS uq_question_order DEFERRED');
    await query(
      `UPDATE questions q SET question_order = v.ord
         FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord)
        WHERE q.id = v.id AND q.test_series_id = $2`,
      [all, testSeriesId],
      db,
    );
    await logAudit(admin.id, 'QUESTIONS_REORDERED', 'test_series', testSeriesId, { count: orderedIds.length }, db);
  });
}
