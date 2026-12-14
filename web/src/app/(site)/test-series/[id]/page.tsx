import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button, ButtonLink, Card, Container, StatusBadge } from '@/components/ui';
import { BilingualSeriesContent } from '@/components/test-series/BilingualSeriesContent';
import { getCurrentUser } from '@/lib/server/session';
import { getPublished } from '@/lib/server/services/testSeriesService';
import { query } from '@/lib/server/db';
import { formatDate, formatPercent, formatPrice } from '@/lib/format';
import { uuidSchema } from '@/lib/validation';
import type { Attempt, PublicTestSeries, User } from '@/types';

export const dynamic = 'force-dynamic';

async function load(id: string) {
  if (!uuidSchema.safeParse(id).success) return null;
  const user = await getCurrentUser();
  const series = await getPublished(id, user);
  return series ? { user, series } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const data = await load((await params).id);
  return { title: data?.series.title ?? 'Test series' };
}

function cta(series: PublicTestSeries, user: User | null) {
  if (series.is_free) {
    if (!user) {
      return {
        label: 'Login to Start',
        href: `/login?next=${encodeURIComponent(`/tests/${series.id}`)}`,
        disabled: false,
      };
    }
    return { label: 'Start Test', href: `/tests/${series.id}`, disabled: false };
  }

  // Course-based series
  if (!user) {
    return {
      label: 'Login to Enroll',
      href: `/login?next=${encodeURIComponent(`/unlock/${series.id}`)}`,
      disabled: false,
    };
  }

  if (series.has_access) {
    return { label: 'Start Test', href: `/tests/${series.id}`, disabled: false };
  }

  if (series.access === 'PURCHASED' && series.release_state === 'UPCOMING') {
    const formattedDate = series.releases_at
      ? new Date(series.releases_at).toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          month: 'short',
          day: 'numeric',
        }) + ' at 5:00 PM IST'
      : '5:00 PM IST';
    return {
      label: `Unlocks ${formattedDate}`,
      href: '#',
      disabled: true,
    };
  }

  return {
    label: 'Enroll in Course (₹299)',
    href: `/unlock/${series.id}`,
    disabled: false,
  };
}

export default async function TestSeriesDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const data = await load((await params).id);
  if (!data) notFound();
  const { user, series } = data;
  const attempts = user
    ? await query<Attempt>(
        `SELECT id, status, percentage, score, total_questions, started_at, submitted_at FROM attempts
          WHERE user_id = $1 AND test_series_id = $2 ORDER BY started_at DESC LIMIT 5`,
        [user.id, series.id],
      )
    : [];
  const inProgress = attempts.find((a) => a.status === 'IN_PROGRESS');
  const action = cta(series, user);
  const ready = series.question_count > 0;

  return (
    <Container className="py-12">
      <nav className="mb-6 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/test-series" className="hover:text-brand-600">Test series</Link> <span aria-hidden>/</span>{' '}
        <span className="text-ink-2">{series.title}</span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <BilingualSeriesContent series={series} />

        <aside>
          <Card className="sticky top-24 p-6">
            <div className="font-serif text-3xl font-semibold">
              {series.is_free ? 'Free' : 'Included in Course'}
            </div>
            <p className="mt-1 text-sm text-muted">
              {series.is_free
                ? 'Free with a Nursing Level Up account'
                : series.has_access
                ? 'Unlocked with your course access'
                : series.access === 'PURCHASED' && series.release_state === 'UPCOMING'
                ? 'Scheduled to release soon at 5:00 PM IST'
                : 'Part of the Complete Course'}
            </p>

            <div className="mt-5 space-y-2">
              {!ready ? (
                <p className="rounded-lg bg-sunken p-3 text-sm text-muted">Questions are being added. Check back soon.</p>
              ) : user?.role !== 'ADMIN' && attempts.some((a) => a.status === 'COMPLETED') ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-brand-50 p-3 text-center border border-brand-200">
                    <p className="text-xs font-semibold text-brand-800">Test Completed</p>
                    <p className="mt-0.5 text-xs text-brand-700">
                      You scored {attempts.find((a) => a.status === 'COMPLETED')?.percentage ?? 0}%. Only 1 attempt is allowed per student.
                    </p>
                  </div>
                  <ButtonLink
                    href={`/results/${attempts.find((a) => a.status === 'COMPLETED')!.id}`}
                    size="lg"
                    className="w-full"
                  >
                    View Your Results →
                  </ButtonLink>
                </div>
              ) : inProgress && series.has_access ? (
                <ButtonLink href={`/tests/${series.id}`} size="lg" className="w-full">
                  Resume Test
                </ButtonLink>
              ) : action.disabled ? (
                <Button size="lg" className="w-full" disabled>
                  {action.label}
                </Button>
              ) : (
                <ButtonLink href={action.href} size="lg" className="w-full" data-testid="series-cta">
                  {action.label}
                </ButtonLink>
              )}
            </div>

            {attempts.length > 0 && (
              <div className="mt-6 border-t border-line pt-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">Your attempts</div>
                <ul className="mt-2 divide-y divide-line text-sm">
                  {attempts.map((a) => (
                    <li key={a.id} className="flex items-center justify-between py-2">
                      <span className="text-ink-2">{formatDate(a.submitted_at ?? a.started_at)}</span>
                      {a.status === 'COMPLETED' ? (
                        <Link href={`/results/${a.id}`} className="font-medium text-brand-600 hover:underline">
                          {formatPercent(a.percentage)}
                        </Link>
                      ) : (
                        <StatusBadge status={a.status} />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        </aside>
      </div>
    </Container>
  );
}
