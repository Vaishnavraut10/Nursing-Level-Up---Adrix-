import { describe, expect, it } from 'vitest';
import { detectScriptLanguage, pickLocalizedText } from '@/lib/bilingual';
import { questionInputSchema, testSeriesInputSchema } from '@/lib/validation';
import { parseTextMcqs, parseCsvMcqs } from '@/lib/server/importParsers';

describe('bilingual language detection & localization', () => {
  it('detects English vs Marathi text accurately including mixed medical terms', () => {
    expect(detectScriptLanguage('Normal adult heart rate is 60-100 bpm')).toBe('en');
    expect(detectScriptLanguage('प्रौढ व्यक्तीचा सामान्य हृदय गती दर किती असतो?')).toBe('mr');
    expect(detectScriptLanguage('रुग्णाला IV द्रव आणि ECG तपासा')).toBe('mr');
    expect(detectScriptLanguage('')).toBe('en');
  });

  it('picks localized text with fallback to other language', () => {
    expect(pickLocalizedText('Heart Rate', 'हृदय गती', 'en')).toBe('Heart Rate');
    expect(pickLocalizedText('Heart Rate', 'हृदय गती', 'mr')).toBe('हृदय गती');
    expect(pickLocalizedText('Heart Rate', null, 'mr')).toBe('Heart Rate');
    expect(pickLocalizedText('', 'हृदय गती', 'en')).toBe('हृदय गती');
  });
});

describe('bilingual validation schemas', () => {
  it('accepts Marathi-only test series input as well as English-only', () => {
    expect(
      testSeriesInputSchema.safeParse({
        title_mr: 'NORCET सराव चाचणी १',
        is_free: true,
        price: 0,
        duration_minutes: 30,
        status: 'DRAFT',
      }).success,
    ).toBe(true);

    expect(
      testSeriesInputSchema.safeParse({
        title: '   ',
        title_mr: null,
        is_free: true,
        price: 0,
        duration_minutes: 30,
        status: 'DRAFT',
      }).success,
    ).toBe(false);
  });

  it('accepts Marathi-only questions and rejects incomplete bilingual halves', () => {
    expect(
      questionInputSchema.safeParse({
        question_text_mr: 'सामान्य शरीराचे तापमान किती असते?',
        option_a_mr: '37°C',
        option_b_mr: '35°C',
        option_c_mr: '39°C',
        option_d_mr: '40°C',
        correct_answer: 'A',
      }).success,
    ).toBe(true);

    expect(
      questionInputSchema.safeParse({
        question_text_mr: 'प्रश्न',
        option_a_mr: 'अ',
        option_b_mr: '',
        option_c_mr: 'क',
        option_d_mr: 'ड',
        correct_answer: 'A',
      }).success,
    ).toBe(false);
  });
});

describe('Marathi import parsers', () => {
  it('parses Marathi numbered text with अ/ब/क/ड options and उत्तर', () => {
    const res = parseTextMcqs(`१. सामान्य प्रौढ श्वसन दर किती असतो?
अ) ६-१० प्रति मिनिट
ब) १२-२० प्रति मिनिट
क) २२-२८ प्रति मिनिट
ड) ३०-४० प्रति मिनिट
उत्तर: ब
स्पष्टीकरण: विश्रांतीच्या वेळी प्रौढ व्यक्ती मिनिटाला १२-२० वेळा श्वास घेतात.`);
    expect(res.issues).toEqual([]);
    expect(res.questions).toHaveLength(1);
    expect(res.questions[0].correct_answer).toBe('B');
    expect(res.questions[0].option_b).toBe('१२-२० प्रति मिनिट');
  });

  it('parses bilingual CSV columns including *_mr fields', () => {
    const csv = [
      'question,option_a,option_b,option_c,option_d,correct_answer,question_text_mr,option_a_mr,option_b_mr,option_c_mr,option_d_mr',
      '"Normal pH of blood?",7.0,7.35-7.45,7.8,6.8,B,"रक्ताचा सामान्य pH किती असतो?",7.0,7.35-7.45,7.8,6.8',
    ].join('\n');
    const res = parseCsvMcqs(csv);
    expect(res.issues).toEqual([]);
    expect(res.questions).toHaveLength(1);
    expect(res.questions[0].question_text_mr).toBe('रक्ताचा सामान्य pH किती असतो?');
  });
});
