export type Role = 'STUDENT' | 'ADMIN';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';
export type TestStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | 'DELETED';
export type AnswerOption = 'A' | 'B' | 'C' | 'D';
export type PurchaseStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
export type AttemptStatus = 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';
export type ReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
export type QuestionSource = 'MANUAL' | 'IMPORTED' | 'AI_GENERATED';
export type DocumentStatus =
  | 'UPLOADED' | 'EXTRACTING' | 'EXTRACTED' | 'EXTRACT_FAILED'
  | 'GENERATING' | 'GENERATED' | 'GENERATE_FAILED' | 'APPROVED';
export type AccessState = 'FREE' | 'LOGIN_REQUIRED' | 'PURCHASE_REQUIRED' | 'PURCHASED';
export type SeriesReleaseState = 'AVAILABLE' | 'LOCKED' | 'UPCOMING';
export type PromoDiscountType = 'PERCENTAGE' | 'FIXED';
export type NoteFileType = 'PDF' | 'DOCX' | 'DOC';
export type NoteMaterialType = 'NOTE' | 'PYQ';
export type TestLanguage = 'en' | 'mr';

export interface User {
  id: string;
  google_id: string | null;
  password_hash: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  role: Role;
  status: UserStatus;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface Course {
  id: string;
  title: string;
  description: string | null;
  price: number;
  discount_price: number | null;
  promo_code: string | null;
  currency: string;
  status: CourseStatus;
  is_free: boolean;
  thumbnail_key?: string | null;
  thumbnail_url?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  promo_codes?: PromoCode[];
}

export interface TestSeries {
  id: string;
  title: string;
  title_mr?: string | null;
  description: string | null;
  description_mr?: string | null;
  price: number;
  currency: string;
  is_free: boolean;
  duration_minutes: number;
  negative_marks: number;
  status: TestStatus;
  instructions: string | null;
  instructions_mr?: string | null;
  source_language?: TestLanguage;
  course_id: string | null;
  release_after_days: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  question_count: number;
}

export interface DailyTest {
  id: string;
  test_date: string;
  title: string;
  description: string | null;
  category: string | null;
  duration_minutes: number;
  total_marks: number;
  negative_marks: number;
  status: TestStatus;
  instructions: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  question_count: number;
}

export interface PublicDailyTest {
  id: string;
  test_date: string;
  title: string;
  description: string | null;
  category: string | null;
  duration_minutes: number;
  total_marks: number;
  negative_marks: number;
  instructions: string | null;
  published_at: string | null;
  question_count: number;
  is_today: boolean;
  is_past: boolean;
  user_attempt?: {
    id: string;
    status: AttemptStatus;
    score: number | null;
    total_marks: number;
    percentage: number | null;
  } | null;
}

export interface DailyTestQuestion {
  id: string;
  daily_test_id: string;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: AnswerOption;
  explanation: string | null;
  marks: number;
  question_order: number;
  created_at: string;
  updated_at: string;
}

export interface StudentDailyTestQuestion {
  id: string;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  marks: number;
  question_order: number;
}

export interface DailyTestAttempt {
  id: string;
  user_id: string;
  daily_test_id: string;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  total_marks: number;
  total_questions: number;
  correct_answers: number | null;
  incorrect_answers: number | null;
  unanswered: number | null;
  percentage: number | null;
  time_taken_seconds: number | null;
  status: AttemptStatus;
  test_title?: string;
  test_date?: string;
  user_name?: string;
  user_email?: string;
}

export interface DailyTestReviewItem {
  question_id: string;
  question_order: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: AnswerOption;
  explanation: string | null;
  marks: number;
  selected_answer: AnswerOption | null;
  is_correct: boolean | null;
}

export interface DailyTestResult extends DailyTestAttempt {
  test_title: string;
  test_date: string;
  category: string | null;
  duration_minutes: number;
  review: DailyTestReviewItem[];
}


/** Public catalog item: includes the viewer-specific access state computed server-side. */
export interface PublicTestSeries {
  id: string;
  title: string;
  title_mr?: string | null;
  description: string | null;
  description_mr?: string | null;
  price: number;
  currency: string;
  is_free: boolean;
  duration_minutes: number;
  negative_marks: number;
  instructions: string | null;
  instructions_mr?: string | null;
  source_language?: TestLanguage;
  published_at: string | null;
  question_count: number;
  access: AccessState;
  has_access: boolean;
  course_id?: string | null;
  resolved_course_id?: string | null;
  course_title?: string | null;
  course_description?: string | null;
  course_is_free?: boolean;
  course_price?: number;
  course_discount_price?: number | null;
  thumbnail_url?: string | null;
  /** Drip-release: days after course purchase this series becomes available */
  release_after_days: number;
  /** Drip-release: whether this series is currently available to the viewer */
  release_state: SeriesReleaseState;
  /** Drip-release: when this series unlocks (null if already available or not purchased) */
  releases_at: string | null;
  /** Current viewer's attempt on this test series, if any */
  user_attempt?: {
    id: string;
    status: AttemptStatus;
    score: number | null;
    percentage: number | null;
  } | null;
}

export interface PromoCode {
  id: string;
  course_id: string;
  code: string;
  discount_type: PromoDiscountType;
  discount_value: number;
  discount_price?: number | null;
  max_uses: number | null;
  per_user_limit: number;
  expires_at: string | null;
  is_active: boolean;
  usage_count: number;
  created_at: string;
  updated_at: string;
  course_title?: string;
}

export interface Question {
  id: string;
  test_series_id: string;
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
  correct_answer: AnswerOption;
  explanation: string | null;
  explanation_mr?: string | null;
  source_language?: TestLanguage;
  question_order: number;
  source: QuestionSource;
  source_document_id: string | null;
  review_status: ReviewStatus;
  created_at: string;
  updated_at: string;
}

/** What a student receives when a test starts. No correct_answer / explanation fields exist on it. */
export interface StudentQuestion {
  id: string;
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
  source_language?: TestLanguage;
  question_order: number;
}

export interface Purchase {
  id: string;
  user_id: string;
  test_series_id: string | null;
  course_id: string | null;
  amount: number;
  currency: string;
  provider: 'RAZORPAY' | 'STRIPE' | 'FREE' | 'PROMO';
  order_id: string;
  payment_id: string | null;
  promo_code_used: string | null;
  status: PurchaseStatus;
  created_at: string;
  updated_at: string;
  test_title?: string;
  course_title?: string;
  user_name?: string;
  user_email?: string;
  original_price?: number | null;
  discount_amount?: number | null;
  has_active_access?: boolean;
}

export interface Attempt {
  id: string;
  user_id: string;
  test_series_id: string;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  total_questions: number;
  correct_answers: number | null;
  incorrect_answers: number | null;
  unanswered: number | null;
  percentage: number | null;
  time_taken_seconds: number | null;
  status: AttemptStatus;
  test_title?: string;
  user_name?: string;
  user_email?: string;
}

export interface ReviewItem {
  question_id: string;
  question_order: number;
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
  correct_answer: AnswerOption;
  explanation: string | null;
  explanation_mr?: string | null;
  selected_answer: AnswerOption | null;
  is_correct: boolean | null;
}

export interface AttemptResult extends Attempt {
  test_title: string;
  test_title_mr?: string | null;
  duration_minutes: number;
  review: ReviewItem[];
}

export interface Progress {
  tests_attempted: number;
  tests_completed: number;
  distinct_tests: number;
  average_percentage: number | null;
  best_percentage: number | null;
  total_questions_answered: number;
  accuracy: number | null;
  trend: { attempt_id: string; test_title: string; percentage: number; submitted_at: string }[];
}

export interface DocumentRow {
  id: string;
  test_series_id: string | null;
  uploaded_by: string;
  original_filename: string;
  file_type: 'PDF' | 'DOCX' | 'HTML';
  mime_type: string;
  size_bytes: number;
  storage_key: string;
  status: DocumentStatus;
  extracted_text_key: string | null;
  ocr_provider: string | null;
  ai_provider: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  pending_count?: number;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PlatformSettings {
  ocr_provider: 'tesseract' | 'ocrspace';
  ai_provider: 'gemini' | 'groq';
  mcq_default_count: number;
}

export interface Note {
  id: string;
  title: string;
  description: string | null;
  subject: string | null;
  material_type: NoteMaterialType;
  exam_name: string | null;
  exam_year: number | null;
  course_id: string | null;
  course_title?: string | null;
  file_name: string;
  file_type: NoteFileType;
  mime_type: string;
  size_bytes: number;
  storage_key: string;
  download_count: number;
  is_published: boolean;
  uploaded_by: string | null;
  uploader_name?: string | null;
  created_at: string;
  updated_at: string;
}
