-- Migration: Add bilingual (English + Marathi) support to test_series and questions tables
-- Allows admins to author/import test series in English or Marathi and makes every test available in both languages.

ALTER TABLE test_series
  ADD COLUMN IF NOT EXISTS title_mr TEXT,
  ADD COLUMN IF NOT EXISTS description_mr TEXT,
  ADD COLUMN IF NOT EXISTS instructions_mr TEXT,
  ADD COLUMN IF NOT EXISTS source_language VARCHAR(5) NOT NULL DEFAULT 'en';

DO $$ BEGIN
  ALTER TABLE test_series
    ADD CONSTRAINT chk_test_series_source_language CHECK (source_language IN ('en', 'mr'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS question_text_mr TEXT,
  ADD COLUMN IF NOT EXISTS option_a_mr TEXT,
  ADD COLUMN IF NOT EXISTS option_b_mr TEXT,
  ADD COLUMN IF NOT EXISTS option_c_mr TEXT,
  ADD COLUMN IF NOT EXISTS option_d_mr TEXT,
  ADD COLUMN IF NOT EXISTS explanation_mr TEXT,
  ADD COLUMN IF NOT EXISTS source_language VARCHAR(5) NOT NULL DEFAULT 'en';

DO $$ BEGIN
  ALTER TABLE questions
    ADD CONSTRAINT chk_questions_source_language CHECK (source_language IN ('en', 'mr'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
