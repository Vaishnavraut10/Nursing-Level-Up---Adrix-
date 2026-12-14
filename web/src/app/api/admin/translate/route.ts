import { z } from 'zod';
import { route, ok, readJson } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/session';
import { translateTexts } from '@/lib/server/translation';

export const dynamic = 'force-dynamic';

const translateSchema = z.object({
  from: z.enum(['en', 'mr']),
  to: z.enum(['en', 'mr']),
  fields: z.record(z.string(), z.string()),
});

export const POST = route(async (req) => {
  await requireAdmin();
  const { from, to, fields } = await readJson(req, translateSchema);

  const keys = Object.keys(fields);
  const values = keys.map((k) => fields[k] ?? '');
  const translated = await translateTexts(values, from, to);

  const result: Record<string, string> = {};
  keys.forEach((k, idx) => {
    result[k] = translated[idx] ?? '';
  });

  return ok({ fields: result });
});
