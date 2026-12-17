import type { Assessment, Result, SchoolPhase } from './types';

export const PRIMARY_GRADES = [
  'Grade 000',
  'Grade 00',
  'Grade 0',
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
] as const;

export const HIGH_GRADES = [
  'Grade 8',
  'Grade 9',
  'Grade 10',
  'Grade 11',
  'Grade 12',
] as const;

export function gradesForPhase(phase: SchoolPhase | null | undefined): string[] {
  return phase === 'high' ? [...HIGH_GRADES] : [...PRIMARY_GRADES];
}

/** Report periods. Marks are pulled from assessments by term. */
export const REPORT_PERIODS = [
  { key: 'T1', label: 'Term 1', terms: [1] },
  { key: 'T2', label: 'Term 2', terms: [2] },
  { key: 'T3', label: 'Term 3', terms: [3] },
  { key: 'T4', label: 'Term 4', terms: [4] },
  { key: 'MID', label: 'Mid-year (Terms 1–2)', terms: [1, 2] },
  { key: 'FINAL', label: 'Final (whole year)', terms: [1, 2, 3, 4] },
] as const;

export type ReportPeriodKey = (typeof REPORT_PERIODS)[number]['key'];

export function periodByKey(key: string) {
  return REPORT_PERIODS.find(p => p.key === key) ?? REPORT_PERIODS[0];
}

export const PERIOD_LABELS = {
  week: 'Weekly',
  month: 'Monthly',
  term: 'Term',
  biannual: 'Mid-year',
  annual: 'Annual',
} as const;

export const ASSESSMENT_KIND_LABELS = {
  test: 'Test',
  assessment: 'Assessment',
  assignment: 'Assignment',
  project: 'Project',
  exam: 'Exam',
  practical: 'Practical',
} as const;

export function percent(score: number | null | undefined, max: number): number | null {
  if (score === null || score === undefined || !max) return null;
  return Math.round((Number(score) / Number(max)) * 100);
}

/**
 * Weighted average (%) for one learner across the given assessments.
 * Assessments without a mark for the learner are left out rather than counted as zero.
 */
export function weightedAverage(assessments: Assessment[], results: Result[], studentId: string): number | null {
  let total = 0;
  let weights = 0;
  for (const a of assessments) {
    const r = results.find(x => x.assessment_id === a.id && x.student_id === studentId);
    if (!r || r.score === null) continue;
    const w = Number(a.weight) || 1;
    total += (Number(r.score) / Number(a.max_score)) * w;
    weights += w;
  }
  return weights ? Math.round((total / weights) * 100) : null;
}

/** South African CAPS achievement levels — familiar to teachers and parents. */
export function achievementLevel(pct: number | null): { level: number; label: string; tone: 'great' | 'good' | 'ok' | 'low' } | null {
  if (pct === null) return null;
  if (pct >= 80) return { level: 7, label: 'Outstanding', tone: 'great' };
  if (pct >= 70) return { level: 6, label: 'Meritorious', tone: 'great' };
  if (pct >= 60) return { level: 5, label: 'Substantial', tone: 'good' };
  if (pct >= 50) return { level: 4, label: 'Adequate', tone: 'ok' };
  if (pct >= 40) return { level: 3, label: 'Moderate', tone: 'ok' };
  if (pct >= 30) return { level: 2, label: 'Elementary', tone: 'low' };
  return { level: 1, label: 'Not achieved', tone: 'low' };
}
