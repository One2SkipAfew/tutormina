import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LearningEvent, SessionRecording, SharedFile } from '../../types/lms';
import { formatFileSize, getProviderAudienceLabel } from '../../types/lms';
import {
  getMyLearningEvents,
  getProviderLearningEvents,
  addLearningEventsForTargets,
  logEventResult,
  deleteLearningEvent,
  getMyTutors,
  submitFileToProvider,
  getReceivedSubmissions,
  getLearningStreak,
  getMyRecentRecordings,
  type MyTutor,
} from '../../lib/learningZone';
import { getMyStudents, type MyStudent } from '../../lib/students';
import { downloadFile } from '../../lib/sharedDrive';
import { uploadStudentDocument } from '../../lib/studentDetails';
import { getSessionNotes, deleteSessionNote, type AiSessionNote } from '../../lib/aiNotes';
import { useAuth } from '../../contexts/AuthContext';
import { useModal } from '../../contexts/NotificationContext';
import {
  Target,
  Calendar as CalendarIcon,
  Upload,
  BookOpen,
  Clock,
  FileText,
  Flame,
  ClipboardList,
  ClipboardCheck,
  CheckCircle,
  TrendingUp,
  Send,
  Mic,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Users,
  Download,
  Inbox,
} from 'lucide-react';

const EVENT_TYPE_LABELS: Record<LearningEvent['event_type'], string> = {
  benchmark: 'Benchmark',
  deadline: 'Deadline',
  submission: 'Submission',
  test: 'Test',
  exam: 'Exam',
  meeting_session: 'Meeting/Session',
  review: 'Review',
};

const getEventIcon = (type: LearningEvent['event_type'], size = 16) => {
  switch (type) {
    case 'benchmark': return <Target size={size} color="#265336" />;
    case 'deadline': return <Clock size={size} color="#C03B0E" />;
    case 'submission': return <Upload size={size} color="#265336" />;
    case 'test': return <FileText size={size} color="#0053DB" />;
    case 'exam': return <BookOpen size={size} color="#904D00" />;
    case 'meeting_session': return <Users size={size} color="#265336" />;
    case 'review': return <ClipboardCheck size={size} color="#7A3E00" />;
  }
};

const ASSIGN_ALL_LEARNERS = '__all_learners__';
const ASSIGN_SELF_PLAN = '__self_plan__';

export default function LearningZone() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStudentParam = searchParams.get('student') || 'all';

  const role = profile?.role ?? 'customer';
  const isProvider = role === 'tutor' || role === 'coach';
  const isCoach = role === 'coach';
  const isClientCustomer = role === 'customer' && profile?.learner_type === 'client';

  const audienceSingular = getProviderAudienceLabel(role, false); // 'Client' | 'Student'
  const audiencePlural = getProviderAudienceLabel(role, true); // 'Clients' | 'Students'

  const [events, setEvents] = useState<LearningEvent[]>([]);
  const [learners, setLearners] = useState<MyStudent[]>([]);
  const [selectedLearnerFilter, setSelectedLearnerFilter] = useState<string>(initialStudentParam);
  const [assignTarget, setAssignTarget] = useState<string>(
    initialStudentParam !== 'all' && initialStudentParam !== ASSIGN_SELF_PLAN
      ? initialStudentParam
      : ''
  );

  const [recordings, setRecordings] = useState<SessionRecording[]>([]);
  const [aiNotes, setAiNotes] = useState<AiSessionNote[]>([]);
  const [streak, setStreak] = useState(0);
  const [loading, setLoading] = useState(true);
  const { showModal } = useModal();

  const [notesFilter, setNotesFilter] = useState<'all' | 'ai' | 'live'>('all');
  const [expandedNote, setExpandedNote] = useState<string | null>(null);

  const [eventType, setEventType] = useState<LearningEvent['event_type']>('benchmark');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [addingEvent, setAddingEvent] = useState(false);

  const [loggingFor, setLoggingFor] = useState<string | null>(null);
  const [resultText, setResultText] = useState('');
  const [resultNotes, setResultNotes] = useState('');
  const [resultFile, setResultFile] = useState<File | null>(null);
  const [uploadingResult, setUploadingResult] = useState(false);

  const [tutors, setTutors] = useState<MyTutor[]>([]);
  const [receivedSubmissions, setReceivedSubmissions] = useState<SharedFile[]>([]);
  const [selectedTutor, setSelectedTutor] = useState('');
  const [submissionTitle, setSubmissionTitle] = useState('');
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);
  const [submittingWork, setSubmittingWork] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (isProvider) {
        const [{ students }, rec, ain, submissions] = await Promise.all([
          getMyStudents(),
          getMyRecentRecordings(),
          getSessionNotes(),
          getReceivedSubmissions(),
        ]);
        const ev = await getProviderLearningEvents(students.map((s) => s.id));
        setLearners(students);
        setEvents(ev);
        setRecordings(rec);
        setAiNotes(ain);
        setReceivedSubmissions(submissions);
        setAssignTarget((prev) => {
          if (prev && (prev === ASSIGN_ALL_LEARNERS || prev === ASSIGN_SELF_PLAN || students.some((s) => s.id === prev))) {
            return prev;
          }
          if (students.length === 1) return students[0].id;
          if (students.length > 1) return ASSIGN_ALL_LEARNERS;
          return ASSIGN_SELF_PLAN;
        });
      } else {
        const [ev, tut, s, rec, ain] = await Promise.all([
          getMyLearningEvents(),
          getMyTutors(),
          getLearningStreak(),
          getMyRecentRecordings(),
          getSessionNotes(),
        ]);
        setEvents(ev);
        setTutors(tut);
        setStreak(s);
        setRecordings(rec);
        setAiNotes(ain);
      }
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Load Failed',
        message: err instanceof Error ? err.message : 'Failed to load learning zone',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setLoading(false);
    }
  }, [isProvider, showModal]);

  useEffect(() => {
    load();
  }, [load]);

  const handleLearnerFilterChange = (nextFilter: string) => {
    setSelectedLearnerFilter(nextFilter);
    if (nextFilter === 'all') {
      if (searchParams.has('student')) {
        const next = new URLSearchParams(searchParams);
        next.delete('student');
        setSearchParams(next, { replace: true });
      }
      if (learners.length > 1) {
        setAssignTarget(ASSIGN_ALL_LEARNERS);
      } else if (learners.length === 1) {
        setAssignTarget(learners[0].id);
      }
    } else if (nextFilter === ASSIGN_SELF_PLAN) {
      const next = new URLSearchParams(searchParams);
      next.delete('student');
      setSearchParams(next, { replace: true });
      setAssignTarget(ASSIGN_SELF_PLAN);
    } else {
      setSearchParams({ student: nextFilter }, { replace: true });
      setAssignTarget(nextFilter);
    }
  };

  const visibleEvents = useMemo(() => {
    if (!isProvider || selectedLearnerFilter === 'all') return events;
    if (selectedLearnerFilter === ASSIGN_SELF_PLAN) {
      return events.filter((e) => e.student_id === profile?.id);
    }
    return events.filter((e) => e.student_id === selectedLearnerFilter);
  }, [events, isProvider, selectedLearnerFilter, profile?.id]);

  const visibleSubmissions = useMemo(() => {
    if (!isProvider || selectedLearnerFilter === 'all' || selectedLearnerFilter === ASSIGN_SELF_PLAN) {
      return receivedSubmissions;
    }
    return receivedSubmissions.filter((f) => f.uploaded_by === selectedLearnerFilter);
  }, [isProvider, receivedSubmissions, selectedLearnerFilter]);

  const handleAddEvent = async () => {
    if (!title.trim() || addingEvent) return;

    let targetIds: string[] = [profile?.id ?? ''];
    if (isProvider) {
      if (assignTarget === ASSIGN_ALL_LEARNERS) {
        if (learners.length === 0) {
          targetIds = [profile?.id ?? ''];
        } else {
          targetIds = learners.map((l) => l.id);
        }
      } else if (assignTarget === ASSIGN_SELF_PLAN || !assignTarget) {
        targetIds = [profile?.id ?? ''];
      } else {
        targetIds = [assignTarget];
      }
    }

    setAddingEvent(true);
    try {
      const createdRows = await addLearningEventsForTargets(
        {
          event_type: eventType,
          title: title.trim(),
          description: description.trim() || null,
          event_date: eventDate || null,
        },
        targetIds
      );
      setEvents((prev) => [...prev, ...createdRows]);
      setTitle('');
      setDescription('');
      setEventDate('');
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Add Failed',
        message: err instanceof Error ? err.message : 'Failed to add item to syllabus',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setAddingEvent(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteLearningEvent(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
      if (loggingFor === id) setLoggingFor(null);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Delete Failed',
        message: err instanceof Error ? err.message : 'Failed to delete item',
        buttons: [{ label: 'Dismiss', variant: 'primary', onClick: 'dismiss' }],
      });
    }
  };

  const openResultLogger = (ev: LearningEvent) => {
    setLoggingFor(ev.id);
    setResultText(ev.result_text ?? '');
    setResultNotes(ev.result_notes ?? '');
    setResultFile(null);
  };

  const handleLogResult = async (event: LearningEvent) => {
    setUploadingResult(true);
    try {
      let resultFileUrl: string | null = event.result_file_url ?? null;
      if (resultFile) {
        resultFileUrl = await uploadStudentDocument(resultFile);
      }
      const trimmedScore = resultText.trim() || null;
      const trimmedNotes = resultNotes.trim() || null;

      await logEventResult(event.id, {
        resultText: trimmedScore,
        resultNotes: trimmedNotes,
        resultFileUrl,
      });

      setEvents((prev) =>
        prev.map((e) =>
          e.id === event.id
            ? {
                ...e,
                status: 'completed',
                result_text: trimmedScore,
                result_notes: trimmedNotes,
                result_file_url: resultFileUrl,
              }
            : e
        )
      );
      setLoggingFor(null);
      setResultText('');
      setResultNotes('');
      setResultFile(null);
      if (!isProvider) {
        const newStreak = await getLearningStreak();
        setStreak(newStreak);
      }
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Failed to log result',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setUploadingResult(false);
    }
  };

  const handleSubmitWork = async () => {
    if (!selectedTutor || !submissionFile || !submissionTitle.trim()) return;
    setSubmittingWork(true);
    try {
      await submitFileToProvider(submissionFile, selectedTutor, submissionTitle.trim());
      showModal({
        type: 'success',
        title: 'Submitted',
        message: 'Work submitted successfully.',
        buttons: [{ label: 'Done', variant: 'primary', onClick: 'dismiss' }],
      });
      setSubmissionTitle('');
      setSubmissionFile(null);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Submission Failed',
        message: err instanceof Error ? err.message : 'Failed to submit',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setSubmittingWork(false);
    }
  };

  const upcoming = visibleEvents
    .filter((e) => e.status === 'upcoming')
    .sort((a, b) => {
      if (!a.event_date) return 1;
      if (!b.event_date) return -1;
      return a.event_date.localeCompare(b.event_date);
    });

  const completed = visibleEvents
    .filter((e) => e.status === 'completed')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const handleDeleteAiNote = async (id: string) => {
    try {
      await deleteSessionNote(id);
      setAiNotes((prev) => prev.filter((n) => n.id !== id));
    } catch {
      showModal({
        type: 'error',
        title: 'Delete Failed',
        message: 'Failed to delete note',
        buttons: [{ label: 'Dismiss', variant: 'primary', onClick: 'dismiss' }],
      });
    }
  };

  type UnifiedNote =
    | { id: string; type: 'live'; title: string; date: string; data: SessionRecording }
    | { id: string; type: 'ai'; title: string; date: string; data: AiSessionNote };
  const unifiedNotes: UnifiedNote[] = [
    ...recordings.map((r): UnifiedNote => ({
      id: `rec_${r.id}`,
      type: 'live',
      title: r.title || 'Untitled recording',
      date: r.completed_at || r.created_at,
      data: r,
    })),
    ...aiNotes.map((n): UnifiedNote => ({
      id: `ai_${n.id}`,
      type: 'ai',
      title: n.title,
      date: n.created_at,
      data: n,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((n) => notesFilter === 'all' || n.type === notesFilter);

  const renderAttributionBadges = (ev: LearningEvent) => {
    const badges: React.ReactNode[] = [];

    if (isProvider) {
      const isSelfPlan = ev.student_id === profile?.id;
      const learnerFromList = learners.find((l) => l.id === ev.student_id);
      const learnerLabel = isSelfPlan
        ? 'My Master Plan'
        : ev.student_name || (learnerFromList ? `${learnerFromList.first_name} ${learnerFromList.last_name}`.trim() : audienceSingular);

      badges.push(
        <span
          key="learner"
          style={{
            fontSize: '0.68rem',
            fontWeight: 700,
            padding: '0.14rem 0.5rem',
            borderRadius: '999px',
            background: isSelfPlan ? '#EBE8DF' : '#E2EFE6',
            color: isSelfPlan ? '#454E46' : '#143520',
            border: '1px solid #D5D2C8',
          }}
        >
          {isSelfPlan ? learnerLabel : `${audienceSingular}: ${learnerLabel}`}
        </span>
      );

      if (!isSelfPlan && ev.created_by && ev.created_by === ev.student_id) {
        badges.push(
          <span
            key="added-by-learner"
            style={{
              fontSize: '0.66rem',
              fontWeight: 600,
              padding: '0.14rem 0.48rem',
              borderRadius: '999px',
              background: '#FFEDE6',
              color: '#6B1A00',
            }}
          >
            Added by {audienceSingular.toLowerCase()}
          </span>
        );
      }
    } else if (ev.created_by && ev.created_by !== profile?.id) {
      const creatorTitle =
        ev.creator_role === 'coach' ? 'Coach' : ev.creator_role === 'tutor' ? 'Tutor' : 'Provider';
      badges.push(
        <span
          key="set-by-provider"
          style={{
            fontSize: '0.68rem',
            fontWeight: 700,
            padding: '0.14rem 0.5rem',
            borderRadius: '999px',
            background: ev.creator_role === 'coach' ? '#FFEDE6' : '#E2EFE6',
            color: ev.creator_role === 'coach' ? '#6B1A00' : '#143520',
          }}
        >
          Set by {creatorTitle}{ev.creator_name ? ` ${ev.creator_name}` : ''}
        </span>
      );
    }

    return badges;
  };

  const renderResultLoggerCard = (ev: LearningEvent) => {
    const isSessionOrReview = ev.event_type === 'meeting_session' || ev.event_type === 'review';
    return (
      <div
        style={{
          marginTop: '0.85rem',
          padding: '1rem 1.15rem',
          background: '#F4F1EA',
          border: '1px solid #D5D2C8',
          borderRadius: '10px',
          maxWidth: '560px',
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: '0.65rem', fontSize: '0.9rem', color: '#151E17' }}>
          Log result for &ldquo;{ev.title}&rdquo;
        </div>
        <div style={{ marginBottom: '0.65rem' }}>
          <label style={labelStyle}>
            {isSessionOrReview ? 'Outcome / score (optional)' : 'Score / grade'}
          </label>
          <input
            type="text"
            value={resultText}
            onChange={(e) => setResultText(e.target.value)}
            placeholder={isSessionOrReview ? 'e.g. Completed — Goals reviewed' : 'e.g. 82%'}
            style={inputStyle}
          />
        </div>
        <div style={{ marginBottom: '0.65rem' }}>
          <label style={labelStyle}>Notes (optional)</label>
          <textarea
            rows={3}
            value={resultNotes}
            onChange={(e) => setResultNotes(e.target.value)}
            placeholder="Add notes, feedback, key takeaways, or areas to review next..."
            style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
          />
        </div>
        <div style={{ marginBottom: '0.85rem' }}>
          <label style={labelStyle}>
            {isCoach || isClientCustomer || isSessionOrReview
              ? 'Upload supporting file / notes (optional)'
              : 'Upload marked paper (optional)'}
          </label>
          <input
            type="file"
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
            onChange={(e) => setResultFile(e.target.files?.[0] ?? null)}
          />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => handleLogResult(ev)}
            disabled={uploadingResult}
          >
            {uploadingResult ? 'Saving...' : 'Save result'}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setLoggingFor(null)}>
            Cancel
          </button>
        </div>
      </div>
    );
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.62rem 0.8rem',
    borderRadius: '8px',
    border: '1px solid #D5D2C8',
    background: '#FFFFFF',
    color: '#151E17',
    fontFamily: 'inherit',
    fontSize: '0.88rem',
  };
  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.78rem',
    fontWeight: 600,
    marginBottom: '0.35rem',
    color: '#454E46',
  };

  const pageSubtitle = isCoach
    ? 'Set up programmes and syllabuses for your clients, schedule sessions and reviews, and track milestones and outcomes.'
    : role === 'tutor'
      ? 'Set up syllabuses and study plans for your students, schedule sessions and reviews, and track academic progress.'
      : 'Set up your programme and syllabus, track benchmarks and deadlines, and submit work to your tutors and coaches.';

  const activeFilterLearner = useMemo(
    () => learners.find((l) => l.id === selectedLearnerFilter) ?? null,
    [learners, selectedLearnerFilter]
  );

  return (
    <div className="animate-slide-up">
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <Target size={26} color="#265336" /> Learning Zone
        </h1>
        <p className="dashboard-page-subtitle">{pageSubtitle}</p>
      </div>

      {/* Coach / Tutor Syllabus View Filter Bar */}
      {isProvider && (
        <div
          className="content-panel"
          style={{
            marginBottom: '1.25rem',
            padding: '0.9rem 1.15rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.85rem',
            background: '#F4F1EA',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <Users size={18} color="#265336" />
            <div>
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#151E17' }}>
                {activeFilterLearner
                  ? `Viewing Syllabus for ${activeFilterLearner.first_name} ${activeFilterLearner.last_name}`
                  : selectedLearnerFilter === ASSIGN_SELF_PLAN
                    ? 'Viewing My Master Plan'
                    : `Viewing All ${audiencePlural} & Syllabus Items`}
              </div>
              <div style={{ fontSize: '0.76rem', color: '#454E46' }}>
                {learners.length === 0
                  ? `No active ${audiencePlural.toLowerCase()} yet — you can draft items in your Master Plan, and assign directly once ${audiencePlural.toLowerCase()} book with you.`
                  : `Filter by a specific ${audienceSingular.toLowerCase()} to manage their dedicated syllabus and review their logged results.`}
              </div>
            </div>
          </div>
          <div style={{ minWidth: '230px', flex: '0 1 280px' }}>
            <select
              aria-label={`Filter by ${audienceSingular.toLowerCase()}`}
              value={selectedLearnerFilter}
              onChange={(e) => handleLearnerFilterChange(e.target.value)}
              style={inputStyle}
            >
              <option value="all">All {audiencePlural} ({learners.length})</option>
              {learners.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.first_name} {l.last_name}
                </option>
              ))}
              <option value={ASSIGN_SELF_PLAN}>My Master Plan (Personal)</option>
            </select>
          </div>
        </div>
      )}

      {/* 3 Metric Cards */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="stat-card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem 1.4rem' }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: '#FFEDE6',
              color: '#C03B0E',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {isProvider ? <Users size={22} /> : <Flame size={22} />}
          </div>
          <div>
            <div className="stat-card-value" style={{ marginBottom: '0.1rem' }}>
              {loading ? '—' : isProvider ? learners.length : streak}
            </div>
            <div className="stat-card-label">
              {isProvider ? `Active ${audiencePlural}` : 'Week Streak'}
            </div>
          </div>
        </div>

        <div className="stat-card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem 1.4rem' }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: '#E2EFE6',
              color: '#143520',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ClipboardList size={22} />
          </div>
          <div>
            <div className="stat-card-value" style={{ marginBottom: '0.1rem' }}>{loading ? '—' : upcoming.length}</div>
            <div className="stat-card-label">Upcoming Items</div>
          </div>
        </div>

        <div className="stat-card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem 1.4rem' }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: '#DCF5DC',
              color: '#0A3810',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CheckCircle size={22} />
          </div>
          <div>
            <div className="stat-card-value" style={{ marginBottom: '0.1rem' }}>{loading ? '—' : completed.length}</div>
            <div className="stat-card-label">Logged Results</div>
          </div>
        </div>
      </div>

      {/* Plan Your Year */}
      <div className="content-panel" style={{ marginBottom: '1.5rem' }}>
        <div className="content-panel-header" style={{ display: 'block' }}>
          <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <CalendarIcon size={19} color="#265336" /> Plan Your Year
          </h3>
          <p style={{ fontSize: '0.82rem', color: '#454E46', marginTop: '0.25rem', marginBottom: 0 }}>
            {isProvider
              ? `Set syllabus milestones, meetings/sessions, reviews, deadlines, submissions, and assessments for your ${audiencePlural.toLowerCase()}.`
              : 'Add benchmarks, meetings/sessions, reviews, deadlines, submission dates, and test/exam dates.'}
          </p>
        </div>
        <div className="content-panel-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '0.85rem',
              marginBottom: '0.85rem',
            }}
          >
            {isProvider && (
              <div>
                <label style={labelStyle}>Assign to</label>
                <select
                  value={assignTarget}
                  onChange={(e) => setAssignTarget(e.target.value)}
                  style={inputStyle}
                >
                  {learners.length > 1 && (
                    <option value={ASSIGN_ALL_LEARNERS}>
                      All Active {audiencePlural} ({learners.length})
                    </option>
                  )}
                  {learners.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.first_name} {l.last_name}
                    </option>
                  ))}
                  <option value={ASSIGN_SELF_PLAN}>My Master Plan (Only me)</option>
                </select>
              </div>
            )}
            <div>
              <label style={labelStyle}>Type</label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as LearningEvent['event_type'])}
                style={inputStyle}
              >
                {Object.entries(EVENT_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ gridColumn: isProvider ? 'span 1' : 'span 2' }}>
              <label style={labelStyle}>Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  isCoach || isClientCustomer
                    ? 'e.g. Q2 Leadership Review or Goal Check-in'
                    : 'e.g. Algebra unit test'
                }
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Date (optional)</label>
              <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} style={inputStyle} />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              flexWrap: 'wrap',
              gap: '0.85rem',
            }}
          >
            <div style={{ flex: '1 1 320px' }}>
              <label style={labelStyle}>Syllabus / Plan Notes (optional)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  isCoach || isClientCustomer
                    ? 'Session agenda, focus areas, reflection prompts, or preparation reminders...'
                    : 'Topics covered, chapters, or preparation reminders...'
                }
                style={inputStyle}
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAddEvent}
              disabled={!title.trim() || addingEvent}
            >
              {addingEvent ? 'Adding...' : isProvider ? 'Add to Syllabus' : 'Add to Plan'}
            </button>
          </div>

          {upcoming.length > 0 && (
            <div style={{ marginTop: '1.35rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {upcoming.map((ev) => (
                <div key={ev.id}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                      padding: '0.8rem 1rem',
                      borderRadius: '10px',
                      background: '#F4F1EA',
                      border: '1px solid #D5D2C8',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: '0.9rem',
                          fontWeight: 600,
                          color: '#151E17',
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '0.45rem',
                        }}
                      >
                        {getEventIcon(ev.event_type)} {EVENT_TYPE_LABELS[ev.event_type] ?? ev.event_type} — {ev.title}
                        {renderAttributionBadges(ev)}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#454E46', marginTop: '0.2rem', fontFamily: 'var(--font-mono)' }}>
                        {ev.event_date
                          ? new Date(ev.event_date + 'T00:00:00').toLocaleDateString(undefined, { dateStyle: 'medium' })
                          : 'No date set'}
                        {ev.description ? ` · ${ev.description}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => openResultLogger(ev)}
                      >
                        Log result
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(ev.id)}
                        aria-label="Delete item"
                        style={{
                          border: 'none',
                          background: 'none',
                          color: '#93000A',
                          cursor: 'pointer',
                          fontWeight: 700,
                          fontSize: '1.1rem',
                          padding: '0 0.35rem',
                        }}
                      >
                        &times;
                      </button>
                    </div>
                  </div>
                  {loggingFor === ev.id && renderResultLoggerCard(ev)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2-Column Grid: Results & Progress + Session Notes */}
      <div className="lz-two-col" style={{ marginBottom: '1.5rem' }}>
        {/* Results & Progress */}
        <div className="content-panel" style={{ height: '100%' }}>
          <div className="content-panel-header">
            <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <TrendingUp size={19} color="#265336" /> Results &amp; Progress
            </h3>
          </div>
          <div className="content-panel-body">
            {completed.length === 0 ? (
              <p style={{ color: '#454E46', fontSize: '0.86rem', margin: 0, lineHeight: 1.6 }}>
                No results logged yet. Once {isProvider ? `a ${audienceSingular.toLowerCase()} completes` : 'you complete'} a session, review, test, exam, or deadline, log the result and notes above to track progress over time.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {completed.map((ev) => (
                  <div key={ev.id}>
                    <div
                      style={{
                        padding: '0.8rem 0.95rem',
                        borderRadius: '10px',
                        background: '#F4F1EA',
                        border: '1px solid #D5D2C8',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div
                          style={{
                            fontSize: '0.88rem',
                            fontWeight: 600,
                            color: '#151E17',
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '0.45rem',
                          }}
                        >
                          {getEventIcon(ev.event_type)} {EVENT_TYPE_LABELS[ev.event_type] ?? ev.event_type} — {ev.title}
                          {renderAttributionBadges(ev)}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <button
                            type="button"
                            onClick={() => openResultLogger(ev)}
                            style={{
                              border: 'none',
                              background: 'none',
                              color: '#265336',
                              cursor: 'pointer',
                              fontSize: '0.76rem',
                              fontWeight: 600,
                              padding: '0.15rem 0.35rem',
                            }}
                          >
                            {ev.result_notes ? 'Edit result' : '+ Add notes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(ev.id)}
                            aria-label="Delete result"
                            style={{
                              border: 'none',
                              background: 'none',
                              color: '#93000A',
                              cursor: 'pointer',
                              fontWeight: 700,
                              fontSize: '1rem',
                              padding: '0 0.25rem',
                            }}
                          >
                            &times;
                          </button>
                        </div>
                      </div>

                      {(ev.result_text || ev.result_file_url) && (
                        <div style={{ fontSize: '0.84rem', color: '#265336', marginTop: '0.3rem' }}>
                          {ev.result_text && <strong>{ev.result_text}</strong>}
                          {ev.result_text && ev.result_file_url && ' · '}
                          {ev.result_file_url && (
                            <a
                              href={ev.result_file_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: '#C03B0E', fontWeight: 600 }}
                            >
                              View file
                            </a>
                          )}
                        </div>
                      )}

                      {ev.result_notes && (
                        <div
                          style={{
                            marginTop: '0.45rem',
                            padding: '0.55rem 0.7rem',
                            borderRadius: '8px',
                            background: '#FFFFFF',
                            border: '1px solid #E2DFD5',
                            fontSize: '0.82rem',
                            color: '#151E17',
                            lineHeight: 1.55,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          <span style={{ fontWeight: 700, color: '#454E46', fontSize: '0.74rem', display: 'block', marginBottom: '0.15rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            Notes
                          </span>
                          {ev.result_notes}
                        </div>
                      )}
                    </div>
                    {loggingFor === ev.id && renderResultLoggerCard(ev)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Session Notes */}
        <div className="content-panel" style={{ height: '100%' }}>
          <div
            className="content-panel-header"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}
          >
            <div>
              <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Mic size={19} color="#265336" /> Session Notes
              </h3>
              <p style={{ fontSize: '0.78rem', color: '#454E46', marginTop: '0.25rem', marginBottom: 0 }}>
                Transcripts, fact-checks, and insights from your sessions and materials.
              </p>
            </div>
            <div
              style={{
                display: 'inline-flex',
                gap: '0.25rem',
                background: '#F4F1EA',
                padding: '0.22rem',
                borderRadius: '999px',
                border: '1px solid #D5D2C8',
              }}
            >
              {(
                [
                  { id: 'all', label: 'All Notes' },
                  { id: 'live', label: 'Live Sessions' },
                  { id: 'ai', label: 'AI Insights' },
                ] as const
              ).map((tab) => {
                const active = notesFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotesFilter(tab.id)}
                    style={{
                      border: 'none',
                      background: active ? '#265336' : 'transparent',
                      padding: '0.3rem 0.8rem',
                      minHeight: '36px',
                      borderRadius: '999px',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      color: active ? '#FFFFFF' : '#454E46',
                      cursor: 'pointer',
                      transition: 'all 0.15s',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="content-panel-body">
            {unifiedNotes.length === 0 ? (
              <p style={{ color: '#454E46', fontSize: '0.86rem', margin: 0, lineHeight: 1.6 }}>
                No notes found. Try uploading a recording, using the Chommie extension, or generating an AI Insight.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '0.65rem' }}>
                {unifiedNotes.map((note) => (
                  <div
                    key={note.id}
                    style={{
                      border: '1px solid #D5D2C8',
                      borderRadius: '10px',
                      overflow: 'hidden',
                      background: '#F4F1EA',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.75rem 0.9rem',
                        cursor: note.type === 'ai' ? 'pointer' : 'default',
                      }}
                      onClick={() => {
                        if (note.type === 'ai') setExpandedNote(expandedNote === note.id ? null : note.id);
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.88rem', color: '#151E17', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          {note.title}
                          <span
                            style={{
                              fontSize: '0.66rem',
                              fontWeight: 700,
                              padding: '0.16rem 0.48rem',
                              borderRadius: '999px',
                              background: note.type === 'ai' ? '#FFEDE6' : '#E2EFE6',
                              color: note.type === 'ai' ? '#6B1A00' : '#143520',
                            }}
                          >
                            {note.type === 'ai' ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                <Sparkles size={10} /> AI Insight
                              </span>
                            ) : (
                              'Live Session'
                            )}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#717971', marginTop: '0.2rem', fontFamily: 'var(--font-mono)' }}>
                          {new Date(note.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                        {note.type === 'live' ? (
                          <Link
                            to="/dashboard/session-recordings"
                            style={{ fontSize: '0.78rem', fontWeight: 600, color: '#265336', textDecoration: 'none' }}
                          >
                            Open Recording →
                          </Link>
                        ) : (
                          <>
                            <span style={{ color: '#265336' }}>
                              {expandedNote === note.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAiNote(note.data.id);
                              }}
                              style={{
                                border: 'none',
                                background: 'none',
                                color: '#93000A',
                                cursor: 'pointer',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                padding: '0.65rem 0.5rem',
                              }}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {note.type === 'ai' && expandedNote === note.id && (
                      <div style={{ padding: '0.9rem', borderTop: '1px solid #D5D2C8', background: '#FFFFFF' }}>
                        {note.data.summary && (
                          <p style={{ fontSize: '0.84rem', marginBottom: '0.75rem', lineHeight: 1.65, color: '#151E17' }}>
                            <strong style={{ color: '#265336' }}>Summary:</strong> {note.data.summary}
                          </p>
                        )}
                        {note.data.key_topics && note.data.key_topics.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                            {note.data.key_topics.map((t: string, i: number) => (
                              <span
                                key={i}
                                style={{
                                  display: 'inline-block',
                                  padding: '0.2rem 0.6rem',
                                  borderRadius: '999px',
                                  background: '#F4F1EA',
                                  color: '#151E17',
                                  fontSize: '0.74rem',
                                  fontWeight: 600,
                                  border: '1px solid #D5D2C8',
                                }}
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Panel: Submit Work (for Students/Clients) OR Received Submissions (for Coaches/Tutors) */}
      {isProvider ? (
        <div className="content-panel">
          <div className="content-panel-header" style={{ display: 'block' }}>
            <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Inbox size={19} color="#265336" /> Submitted Work from Your {audiencePlural}
            </h3>
            <p style={{ fontSize: '0.82rem', color: '#454E46', marginTop: '0.25rem', marginBottom: 0 }}>
              Private files and assignments submitted directly to you from the Learning Zone.
            </p>
          </div>
          <div className="content-panel-body">
            {visibleSubmissions.length === 0 ? (
              <p style={{ color: '#454E46', fontSize: '0.86rem', margin: 0 }}>
                No submitted work yet{activeFilterLearner ? ` from ${activeFilterLearner.first_name} ${activeFilterLearner.last_name}` : ''}. Files submitted to you by your {audiencePlural.toLowerCase()} will appear here.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {visibleSubmissions.map((file) => (
                  <div
                    key={file.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                      padding: '0.75rem 1rem',
                      borderRadius: '10px',
                      background: '#F4F1EA',
                      border: '1px solid #D5D2C8',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.88rem', color: '#151E17', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <FileText size={16} color="#265336" /> {file.title}
                        {file.uploader_name && (
                          <span
                            style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '0.14rem 0.5rem',
                              borderRadius: '999px',
                              background: '#E2EFE6',
                              color: '#143520',
                            }}
                          >
                            {file.uploader_name}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#717971', marginTop: '0.2rem', fontFamily: 'var(--font-mono)' }}>
                        {new Date(file.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                        {file.file_size_bytes ? ` · ${formatFileSize(file.file_size_bytes)}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => downloadFile(file)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Download size={14} /> Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="content-panel">
          <div className="content-panel-header" style={{ display: 'block' }}>
            <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Send size={19} color="#265336" /> Submit Work to a {isClientCustomer ? 'Coach' : 'Tutor'}
            </h3>
            <p style={{ fontSize: '0.82rem', color: '#454E46', marginTop: '0.25rem', marginBottom: 0 }}>
              Only the tutor or coach you choose will be able to see this file.
            </p>
          </div>
          <div className="content-panel-body">
            {tutors.length === 0 ? (
              <p style={{ color: '#454E46', fontSize: '0.86rem', margin: 0 }}>
                You&apos;ll be able to submit work once you&apos;ve booked a session with a tutor or coach.
              </p>
            ) : (
              <div style={{ maxWidth: '520px' }}>
                <div style={{ marginBottom: '0.75rem' }}>
                  <label style={labelStyle}>Send to</label>
                  <select value={selectedTutor} onChange={(e) => setSelectedTutor(e.target.value)} style={inputStyle}>
                    <option value="">Select a tutor or coach...</option>
                    {tutors.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ marginBottom: '0.75rem' }}>
                  <label style={labelStyle}>Title</label>
                  <input
                    type="text"
                    value={submissionTitle}
                    onChange={(e) => setSubmissionTitle(e.target.value)}
                    placeholder={isClientCustomer ? 'e.g. Reflection worksheet' : 'e.g. Essay draft 2'}
                    style={inputStyle}
                  />
                </div>
                <div style={{ marginBottom: '0.9rem' }}>
                  <label style={labelStyle}>File</label>
                  <input type="file" onChange={(e) => setSubmissionFile(e.target.files?.[0] ?? null)} />
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSubmitWork}
                  disabled={!selectedTutor || !submissionFile || !submissionTitle.trim() || submittingWork}
                >
                  {submittingWork ? 'Submitting...' : 'Submit Work'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
