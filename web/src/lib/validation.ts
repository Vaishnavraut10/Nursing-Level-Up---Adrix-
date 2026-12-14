// Zod schemas shared by client forms (instant feedback) and Route Handlers (authoritative validation).
import { z } from 'zod';

export const uuidSchema = z.uuid({ message: 'Invalid id' });

export const answerOptionSchema = z.enum(['A', 'B', 'C', 'D']);
export const testStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const purchaseStatusSchema = z.enum(['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED']);
export const attemptStatusSchema = z.enum(['IN_PROGRESS', 'COMPLETED', 'ABANDONED']);

/** Normalises common Indian formats ("98765 43210", "+91-9876543210", "09876543210") to E.164-ish. */
export function normalizePhone(raw: string): string {
  let p = raw.replace(/[\s\-().]/g, '');
  if (/^0[6-9]\d{9}$/.test(p)) p = p.slice(1);
  if (/^[6-9]\d{9}$/.test(p)) p = `+91${p}`;
  if (/^91[6-9]\d{9}$/.test(p)) p = `+${p}`;
  return p;
}

export const phoneSchema = z
  .string({ message: 'Phone number is required' })
  .trim()
  .min(1, 'Phone number is required')
  .transform(normalizePhone)
  // After normalisation, anything without a "+" country code was not a valid Indian mobile.
  .refine((p) => /^\+[0-9]{10,15}$/.test(p), 'Enter a valid phone number, e.g. 98765 43210')
  .refine((p) => !p.startsWith('+91') || /^\+91[6-9]\d{9}$/.test(p), 'Enter a valid 10-digit Indian mobile number');

export const profileUpdateSchema = z.object({ phone: phoneSchema }).strict();

export function parseAuthIdentifier(raw: string):
  | { type: 'email'; email: string }
  | { type: 'phone'; phone: string }
  | { type: 'invalid'; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { type: 'invalid', error: 'Email or mobile number is required' };
  if (trimmed.includes('@')) {
    const check = z.string().email().safeParse(trimmed);
    if (!check.success) return { type: 'invalid', error: 'Please enter a valid email address' };
    return { type: 'email', email: trimmed.toLowerCase() };
  }
  const check = phoneSchema.safeParse(trimmed);
  if (!check.success) {
    return { type: 'invalid', error: check.error.issues[0]?.message || 'Please enter a valid 10-digit mobile number' };
  }
  return { type: 'phone', phone: check.data };
}

export const loginIdentifierSchema = z
  .string({ message: 'Email or mobile number is required' })
  .trim()
  .min(1, 'Email or mobile number is required')
  .max(254)
  .superRefine((val, ctx) => {
    const res = parseAuthIdentifier(val);
    if (res.type === 'invalid') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: res.error,
      });
    }
  });

export const registerInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long'),
    identifier: z.string().trim().max(254).optional().nullable(),
    email: z.string().trim().max(254).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password is too long'),
  })
  .refine((data) => Boolean(data.identifier || data.email || data.phone), {
    message: 'Either email or mobile number is required',
    path: ['identifier'],
  });

export type RegisterInput = z.infer<typeof registerInputSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const testLanguageSchema = z.enum(['en', 'mr']);

export const testSeriesBaseSchema = z.object({
  title: z.string().trim().max(200, 'Title must be at most 200 characters').optional().default(''),
  title_mr: optionalText(200),
  description: optionalText(5000),
  description_mr: optionalText(5000),
  is_free: z.boolean(),
  price: z.coerce.number().min(0, 'Price must be 0 or more').max(100000, 'Price is too high'),
  currency: z.literal('INR').default('INR'),
  duration_minutes: z.coerce
    .number()
    .int('Duration must be a whole number of minutes')
    .min(1, 'Duration must be greater than 0')
    .max(600, 'Duration must be at most 600 minutes'),
  negative_marks: z.coerce.number().min(0, 'Negative marks cannot be negative').max(10).default(0),
  instructions: optionalText(10000),
  instructions_mr: optionalText(10000),
  source_language: testLanguageSchema.optional(),
  status: testStatusSchema.default('DRAFT'),
  course_id: z.string().uuid().optional().nullable().transform((v) => v || null),
  release_after_days: z.coerce.number().int().min(0).max(365).default(0),
});

export const testSeriesInputSchema = testSeriesBaseSchema
  .refine((v) => Boolean((v.title && v.title.trim().length > 0) || (v.title_mr && v.title_mr.trim().length > 0)), {
    message: 'Title is required (in English or Marathi)',
    path: ['title'],
  })
  .refine((v) => !v.is_free || v.price === 0, { message: 'Free tests must have price 0', path: ['price'] });

export type TestSeriesInput = z.infer<typeof testSeriesInputSchema>;

export const courseStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);

export const coursePromoItemSchema = z.object({
  id: z.string().uuid().optional().nullable().or(z.literal('')).transform((v) => v || null),
  code: z
    .string()
    .trim()
    .min(2, 'Code must be at least 2 characters')
    .max(50, 'Code must be at most 50 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Promo code can only contain letters, numbers, dashes and underscores')
    .transform((v) => v.toUpperCase()),
  discount_price: z.coerce.number().min(0, 'Discount price must be 0 or more').max(100000, 'Discount price is too high'),
  is_active: z.boolean().default(true),
});

export type CoursePromoItem = z.infer<typeof coursePromoItemSchema>;

export const courseInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(200, 'Title must be at most 200 characters'),
    description: optionalText(5000),
    is_free: z.boolean().default(false),
    price: z.coerce.number().min(0, 'Price must be 0 or more').max(100000, 'Price is too high').default(299),
    discount_price: z.coerce.number().min(0).max(100000).optional().nullable(),
    promo_code: z.string().trim().max(50).optional().nullable().transform((v) => (v ? v.toUpperCase() : null)),
    promo_codes: z.array(coursePromoItemSchema).optional(),
    currency: z.literal('INR').default('INR'),
    status: courseStatusSchema.default('DRAFT'),
  })
  .refine((v) => !v.is_free || v.price === 0, { message: 'Free courses must have price 0', path: ['price'] })
  .refine((v) => !v.is_free || !v.discount_price, { message: 'Free courses cannot have a discount price', path: ['discount_price'] })
  .refine((v) => !v.is_free || !v.promo_code, { message: 'Free courses cannot have a promo code', path: ['promo_code'] })
  .refine(
    (v) => {
      if (v.is_free || !v.promo_codes || v.promo_codes.length === 0) return true;
      return v.promo_codes.every((p) => p.discount_price < v.price);
    },
    { message: 'Discount price must be less than base price', path: ['promo_codes'] },
  )
  .refine(
    (v) => {
      if (!v.promo_codes || v.promo_codes.length <= 1) return true;
      const codes = v.promo_codes.map((p) => p.code.toUpperCase());
      return new Set(codes).size === codes.length;
    },
    { message: 'Duplicate promo codes are not allowed in the same course', path: ['promo_codes'] },
  );

export type CourseInput = z.infer<typeof courseInputSchema>;

export const questionInputSchema = z
  .object({
    question_text: z.string().trim().max(5000).optional().default(''),
    option_a: z.string().trim().max(1000).optional().default(''),
    option_b: z.string().trim().max(1000).optional().default(''),
    option_c: z.string().trim().max(1000).optional().default(''),
    option_d: z.string().trim().max(1000).optional().default(''),
    question_text_mr: optionalText(5000),
    option_a_mr: optionalText(1000),
    option_b_mr: optionalText(1000),
    option_c_mr: optionalText(1000),
    option_d_mr: optionalText(1000),
    correct_answer: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(answerOptionSchema),
    explanation: optionalText(5000),
    explanation_mr: optionalText(5000),
    source_language: testLanguageSchema.optional(),
  })
  .superRefine((v, ctx) => {
    const enFields = [
      ['question_text', v.question_text, 'Question is required'],
      ['option_a', v.option_a, 'Option A is required'],
      ['option_b', v.option_b, 'Option B is required'],
      ['option_c', v.option_c, 'Option C is required'],
      ['option_d', v.option_d, 'Option D is required'],
    ] as const;
    const mrFields = [
      ['question_text_mr', v.question_text_mr ?? '', 'Marathi question is required'],
      ['option_a_mr', v.option_a_mr ?? '', 'Marathi Option A is required'],
      ['option_b_mr', v.option_b_mr ?? '', 'Marathi Option B is required'],
      ['option_c_mr', v.option_c_mr ?? '', 'Marathi Option C is required'],
      ['option_d_mr', v.option_d_mr ?? '', 'Marathi Option D is required'],
    ] as const;

    const enFilledCount = enFields.filter(([, val]) => val.trim().length > 0).length;
    const mrFilledCount = mrFields.filter(([, val]) => val.trim().length > 0).length;
    const hasCompleteEn = enFilledCount === 5;
    const hasCompleteMr = mrFilledCount === 5;

    if (!hasCompleteEn && !hasCompleteMr) {
      if (mrFilledCount > enFilledCount) {
        for (const [pathKey, val, msg] of mrFields) {
          if (!val.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [pathKey], message: msg });
        }
      } else {
        for (const [pathKey, val, msg] of enFields) {
          if (!val.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [pathKey], message: msg });
        }
      }
      return;
    }

    // If admin started filling the secondary language manually, require all 5 fields in it too
    if (enFilledCount > 0 && !hasCompleteEn) {
      for (const [pathKey, val, msg] of enFields) {
        if (!val.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [pathKey], message: msg });
      }
    }
    if (mrFilledCount > 0 && !hasCompleteMr) {
      for (const [pathKey, val, msg] of mrFields) {
        if (!val.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [pathKey], message: msg });
      }
    }
  });

export type QuestionInput = z.infer<typeof questionInputSchema>;

export const reorderSchema = z.object({
  questionIds: z.array(uuidSchema).min(1).max(1000),
});

export const importSaveSchema = z.object({
  questions: z.array(questionInputSchema).min(1, 'Nothing to import').max(500, 'Import at most 500 questions at once'),
});

export const submitSchema = z.object({
  attemptId: uuidSchema,
  // Only question ids and selected options are read. Any score/isCorrect/percentage keys are ignored.
  answers: z
    .array(z.object({ questionId: uuidSchema, selectedAnswer: answerOptionSchema.nullable() }))
    .max(1000),
});

export const settingsSchema = z
  .object({
    ocr_provider: z.enum(['tesseract', 'ocrspace']),
    ai_provider: z.enum(['gemini', 'groq']),
    mcq_default_count: z.coerce.number().int().min(1).max(100),
  })
  .partial();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
});

export const dailyTestInputSchema = z.object({
  test_date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  title: z.string().trim().min(1, 'Title is required').max(200, 'Title must be at most 200 characters'),
  description: optionalText(5000),
  category: optionalText(100),
  duration_minutes: z.coerce
    .number()
    .int('Duration must be a whole number of minutes')
    .min(1, 'Duration must be greater than 0')
    .max(600, 'Duration must be at most 600 minutes'),
  negative_marks: z.coerce.number().min(0, 'Negative marks cannot be negative').max(10).default(0),
  instructions: optionalText(10000),
  status: testStatusSchema.default('DRAFT'),
});

export type DailyTestInput = z.infer<typeof dailyTestInputSchema>;

export const dailyQuestionInputSchema = z.object({
  question_text: z.string().trim().min(1, 'Question is required').max(5000),
  option_a: z.string().trim().min(1, 'Option A is required').max(1000),
  option_b: z.string().trim().min(1, 'Option B is required').max(1000),
  option_c: z.string().trim().min(1, 'Option C is required').max(1000),
  option_d: z.string().trim().min(1, 'Option D is required').max(1000),
  correct_answer: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(answerOptionSchema),
  explanation: optionalText(5000),
  marks: z.coerce.number().int().min(1, 'Marks must be at least 1').max(100).default(1),
});

export type DailyQuestionInput = z.infer<typeof dailyQuestionInputSchema>;

export const dailyQuestionBulkItemSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  question_text: z.string().trim().min(1, 'Question text is required').max(5000),
  option_a: z.string().trim().min(1, 'Option A is required').max(1000),
  option_b: z.string().trim().min(1, 'Option B is required').max(1000),
  option_c: z.string().trim().min(1, 'Option C is required').max(1000),
  option_d: z.string().trim().min(1, 'Option D is required').max(1000),
  correct_answer: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(answerOptionSchema),
  explanation: optionalText(5000),
  marks: z.coerce.number().int().min(1, 'Marks must be at least 1').max(100).default(1),
});

export const bulkDailyQuestionsSchema = z.object({
  questions: z.array(dailyQuestionBulkItemSchema),
});

export type DailyQuestionBulkItem = z.infer<typeof dailyQuestionBulkItemSchema>;

export const promoDiscountTypeSchema = z.enum(['PERCENTAGE', 'FIXED']);

export const promoCodeInputSchema = z
  .object({
    course_id: uuidSchema,
    code: z
      .string()
      .trim()
      .min(2, 'Code must be at least 2 characters')
      .max(50, 'Code must be at most 50 characters')
      .regex(/^[A-Za-z0-9_-]+$/, 'Promo code can only contain letters, numbers, dashes and underscores')
      .transform((v) => v.toUpperCase()),
    discount_type: promoDiscountTypeSchema.default('FIXED'),
    discount_value: z.coerce.number().positive('Discount value must be greater than 0'),
    max_uses: z.coerce.number().int().positive().optional().nullable().transform((v) => v || null),
    per_user_limit: z.coerce.number().int().min(1).default(1),
    expires_at: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v && v.trim() ? new Date(v).toISOString() : null)),
    is_active: z.boolean().default(true),
  })
  .refine(
    (data) => {
      if (data.discount_type === 'PERCENTAGE') {
        return data.discount_value <= 100;
      }
      return true;
    },
    {
      message: 'Percentage discount cannot exceed 100%',
      path: ['discount_value'],
    },
  );

export type PromoCodeInput = z.infer<typeof promoCodeInputSchema>;


