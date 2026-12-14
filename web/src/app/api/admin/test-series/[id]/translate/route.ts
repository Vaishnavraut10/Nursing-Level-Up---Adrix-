import { route, ok, parseId } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/session';
import { adminGet, ensureSeriesTranslated } from '@/lib/server/services/testSeriesService';
import { translateMissingForSeries } from '@/lib/server/services/questionService';

export const dynamic = 'force-dynamic';

export const POST = route<{ id: string }>(async (_req, { params }) => {
  await requireAdmin();
  const id = parseId(params.id, 'Test series');
  const series = await adminGet(id);
  const [, translatedQuestions] = await Promise.all([
    ensureSeriesTranslated(series),
    translateMissingForSeries(id),
  ]);
  return ok({ translatedQuestions });
});
