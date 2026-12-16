/* eslint-disable react-refresh/only-export-components */
import { supabase, fullName, must } from '../lib/api';
import { achievementLevel, periodByKey, weightedAverage } from '../lib/grades';
import type { Assessment, Course, ReportCard as ReportCardRow, Result, School, Student } from '../lib/types';
import { Badge } from './ui';

export interface SubjectLine { course: Course; pct: number | null; assessed: number }

export interface ReportData {
  student: Student;
  lines: SubjectLine[];
  overall: number | null;
  card: ReportCardRow | null;
}

/** Everything needed to show report cards for a set of learners in one period. */
export async function loadReportData(schoolId: string, studentIds: string[], periodKey: string, year: number) {
  const period = periodByKey(periodKey);
  if (!studentIds.length) {
    return {
      students: [] as Student[], courses: [] as Course[], assessments: [] as Assessment[], results: [] as Result[], cards: [] as ReportCardRow[], period,
      build: (s: Student): ReportData => ({ student: s, lines: [], overall: null, card: null }),
    };
  }

  const links = must(await supabase.from('sch_cohort_students').select('cohort_id, student_id').in('student_id', studentIds)) as { cohort_id: string; student_id: string }[];
  const cohortIds = [...new Set(links.map(l => l.cohort_id))];
  const [students, courses, cards] = await Promise.all([
    supabase.from('sch_students').select('*').in('id', studentIds),
    cohortIds.length ? supabase.from('sch_courses').select('*').in('cohort_id', cohortIds).eq('year', year).order('subject') : Promise.resolve({ data: [], error: null }),
    supabase.from('sch_report_cards').select('*').eq('school_id', schoolId).eq('year', year).eq('period_key', periodKey).in('student_id', studentIds),
  ]);
  const courseRows = must(courses) as Course[];
  const assessments = courseRows.length
    ? must(await supabase.from('sch_assessments').select('*').in('course_id', courseRows.map(c => c.id)).in('term', [...period.terms])) as Assessment[]
    : [];
  const results = assessments.length
    ? must(await supabase.from('sch_results').select('*').in('assessment_id', assessments.map(a => a.id)).in('student_id', studentIds)) as Result[]
    : [];

  // Keep only the subjects each learner actually takes (via their classes/teams).
  const coursesByStudent = (sid: string) => {
    const mine = new Set(links.filter(l => l.student_id === sid).map(l => l.cohort_id));
    return courseRows.filter(c => mine.has(c.cohort_id));
  };

  const build = (s: Student): ReportData => {
    const lines = coursesByStudent(s.id).map(course => {
      const own = assessments.filter(a => a.course_id === course.id);
      return {
        course,
        pct: weightedAverage(own, results, s.id),
        assessed: own.filter(a => results.some(r => r.assessment_id === a.id && r.student_id === s.id && r.score !== null)).length,
      };
    });
    const scored = lines.filter(l => l.pct !== null);
    const overall = scored.length ? Math.round(scored.reduce((a, l) => a + (l.pct as number), 0) / scored.length) : null;
    return { student: s, lines, overall, card: (must(cards) as ReportCardRow[]).find(c => c.student_id === s.id) ?? null };
  };

  return {
    students: must(students) as Student[], courses: courseRows, assessments, results,
    cards: must(cards) as ReportCardRow[], period, build,
  };
}

export function ReportCardView({ school, data, periodKey, year }: { school: School; data: ReportData; periodKey: string; year: number }) {
  const period = periodByKey(periodKey);
  const overallLevel = achievementLevel(data.overall);
  return (
    <article className="sch-report">
      <header className="sch-report-head">
        <img src="/logo.png?v=2" alt="" />
        <div>
          <h2>{school.name}</h2>
          <p>Learner report · {period.label} {year}</p>
        </div>
      </header>
      <div className="sch-report-meta">
        <div><small>Learner</small><strong>{fullName(data.student)}</strong></div>
        <div><small>Grade</small><strong>{data.student.grade ?? '—'}</strong></div>
        {data.student.student_number && <div><small>Learner no.</small><strong>{data.student.student_number}</strong></div>}
        {data.card?.days_absent != null && <div><small>Days absent</small><strong>{data.card.days_absent}</strong></div>}
      </div>
      <table className="sch-report-table">
        <thead><tr><th>Subject</th><th>Mark</th><th>Level</th><th className="sch-hide-sm">Comment</th></tr></thead>
        <tbody>
          {data.lines.map(l => {
            const lvl = achievementLevel(l.pct);
            const comment = data.card?.subject_comments?.[l.course.subject];
            return (
              <tr key={l.course.id}>
                <td><strong>{l.course.subject}</strong>{comment && <small className="sch-show-sm">{comment}</small>}</td>
                <td>{l.pct === null ? '—' : `${l.pct}%`}</td>
                <td>{lvl ? <Badge tone={lvl.tone}>{lvl.level} · {lvl.label}</Badge> : '—'}</td>
                <td className="sch-hide-sm">{comment}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr><td><strong>Overall</strong></td><td><strong>{data.overall === null ? '—' : `${data.overall}%`}</strong></td><td colSpan={2}>{overallLevel && <Badge tone={overallLevel.tone}>{overallLevel.level} · {overallLevel.label}</Badge>}</td></tr>
        </tfoot>
      </table>
      {data.card?.teacher_comment && <section className="sch-report-comment"><h3>Class teacher</h3><p>{data.card.teacher_comment}</p></section>}
      {data.card?.principal_comment && <section className="sch-report-comment"><h3>Principal</h3><p>{data.card.principal_comment}</p></section>}
      <footer className="sch-report-foot">
        Levels: 7 Outstanding (80–100) · 6 Meritorious (70–79) · 5 Substantial (60–69) · 4 Adequate (50–59) · 3 Moderate (40–49) · 2 Elementary (30–39) · 1 Not achieved (0–29)
      </footer>
    </article>
  );
}
