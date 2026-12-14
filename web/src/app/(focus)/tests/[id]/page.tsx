import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { TestRunner } from '@/components/test/TestRunner';
import { requireStudentPage } from '@/lib/server/session';
import { getPublished } from '@/lib/server/services/testSeriesService';
import { uuidSchema } from '@/lib/validation';

export const metadata: Metadata = { title: 'Test' };
export const dynamic = 'force-dynamic';

export default async function TestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const user = await requireStudentPage(`/tests/${id}`);
  const series = await getPublished(id, user);
  if (!series) notFound();
  // Security redirect: if enrolled but upcoming, show drip schedule notice.
  // If not enrolled at all, send to course payment.
  if (!series.has_access) {
    if (series.access === 'PURCHASED' && series.release_state === 'UPCOMING') {
      redirect(`/unlock/${id}`);
    }
    const courseId = series.course_id || series.resolved_course_id;
    if (courseId) {
      redirect(`/course?id=${courseId}#course-payment`);
    }
    redirect('/course#course-payment');
  }

  // If already completed by student, direct them straight to view their results
  if (user.role !== 'ADMIN' && series.user_attempt?.status === 'COMPLETED') {
    redirect(`/results/${series.user_attempt.id}`);
  }

  return (
    <TestRunner
      testSeriesId={series.id}
      title={series.title}
      titleMr={series.title_mr ?? null}
      durationMinutes={series.duration_minutes}
      questionCount={series.question_count}
      negativeMarks={series.negative_marks}
      instructions={series.instructions}
      instructionsMr={series.instructions_mr ?? null}
    />
  );
}
