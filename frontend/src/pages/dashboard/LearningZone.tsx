import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import type { LearningEvent, SessionRecording } from '../../types/lms';
import {
  getMyLearningEvents,
  addLearningEvent,
  logEventResult,
  deleteLearningEvent,
  getMyTutors,
  submitFileToProvider,
  getLearningStreak,
  getMyRecentRecordings,
  type MyTutor,
} from '../../lib/learningZone';
import { uploadStudentDocument } from '../../lib/studentDetails';
import { getSessionNotes, deleteSessionNote, type AiSessionNote } from '../../lib/aiNotes';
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
  CheckCircle,
  TrendingUp,
  Send,
  Mic,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

const EVENT_TYPE_LABELS: Record<LearningEvent['event_type'], string> = {
  benchmark: 'Benchmark',
  deadline: 'Deadline',
  submission: 'Submission',
  test: 'Test',
  exam: 'Exam',
};

const getEventIcon = (type: LearningEvent['event_type'], size = 16) => {
  switch (type) {
    case 'benchmark': return <Target size={size} color="#265336" />;
    case 'deadline': return <Clock size={size} color="#C03B0E" />;
    case 'submission': return <Upload size={size} color="#265336" />;
    case 'test': return <FileText size={size} color="#0053DB" />;
    case 'exam': return <BookOpen size={size} color="#904D00" />;
  }
};

export default function LearningZone() {
  const [events, setEvents] = useState<LearningEvent[]>([]);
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

  const [loggingFor, setLoggingFor] = useState<string | null>(null);
  const [resultText, setResultText] = useState('');
  const [resultFile, setResultFile] = useState<File | null>(null);
  const [uploadingResult, setUploadingResult] = useState(false);

  const [tutors, setTutors] = useState<MyTutor[]>([]);
  const [selectedTutor, setSelectedTutor] = useState('');
  const [submissionTitle, setSubmissionTitle] = useState('');
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);
  const [submittingWork, setSubmittingWork] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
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
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddEvent = async () => {
    if (!title.trim()) return;
    try {
      const created = await addLearningEvent({
        event_type: eventType,
        title: title.trim(),
        description: description.trim() || null,
        event_date: eventDate || null,
      });
      setEvents((prev) => [...prev, created]);
      setTitle('');
      setDescription('');
      setEventDate('');
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Add Failed',
        message: err instanceof Error ? err.message : 'Failed to add',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    }
  };

  const handleDelete = async (id: string) => {
    await deleteLearningEvent(id);
    setEvents((prev) => prev.filter((e) => e.id !== id));
  };

  const handleLogResult = async (event: LearningEvent) => {
    setUploadingResult(true);
    try {
      let resultFileUrl: string | null = null;
      if (resultFile) {
        resultFileUrl = await uploadStudentDocument(resultFile);
      }
      await logEventResult(event.id, resultText, resultFileUrl);
      setEvents((prev) =>
        prev.map((e) =>
          e.id === event.id
            ? { ...e, status: 'completed', result_text: resultText, result_file_url: resultFileUrl }
            : e
        )
      );
      setLoggingFor(null);
      setResultText('');
      setResultFile(null);
      const newStreak = await getLearningStreak();
      setStreak(newStreak);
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

  const upcoming = events
    .filter((e) => e.status === 'upcoming')
    .sort((a, b) => {
      if (!a.event_date) return 1;
      if (!b.event_date) return -1;
      return a.event_date.localeCompare(b.event_date);
    });
  const completed = events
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

  return (
    <div className="animate-slide-up">
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <Target size={26} color="#265336" /> Learning Zone
        </h1>
        <p className="dashboard-page-subtitle">
          Set up your programme and syllabus, track benchmarks and deadlines, and submit work to your tutors and coaches.
        </p>
      </div>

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
            <Flame size={22} />
          </div>
          <div>
            <div className="stat-card-value" style={{ marginBottom: '0.1rem' }}>{loading ? '—' : streak}</div>
            <div className="stat-card-label">Week Streak</div>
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
            Add benchmarks, deadlines, submission dates, and test/exam dates.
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
            <div style={{ gridColumn: 'span 2' }}>
              <label style={labelStyle}>Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Algebra unit test"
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
              <label style={labelStyle}>Notes (optional)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Topics covered, chapters, or preparation reminders..."
                style={inputStyle}
              />
            </div>
            <button type="button" className="btn btn-primary" onClick={handleAddEvent} disabled={!title.trim()}>
              Add to Plan
            </button>
          </div>

          {upcoming.length > 0 && (
            <div style={{ marginTop: '1.35rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {upcoming.map((ev) => (
                <div
                  key={ev.id}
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
                        gap: '0.45rem',
                      }}
                    >
                      {getEventIcon(ev.event_type)} {EVENT_TYPE_LABELS[ev.event_type]} — {ev.title}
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
                      onClick={() => {
                        setLoggingFor(ev.id);
                        setResultText('');
                        setResultFile(null);
                      }}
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
              ))}
            </div>
          )}

          {loggingFor &&
            (() => {
              const ev = events.find((e) => e.id === loggingFor);
              if (!ev) return null;
              return (
                <div
                  style={{
                    marginTop: '1rem',
                    padding: '1rem 1.15rem',
                    background: '#F4F1EA',
                    border: '1px solid #D5D2C8',
                    borderRadius: '10px',
                    maxWidth: '520px',
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: '0.65rem', fontSize: '0.9rem', color: '#151E17' }}>
                    Log result for &ldquo;{ev.title}&rdquo;
                  </div>
                  <div style={{ marginBottom: '0.65rem' }}>
                    <label style={labelStyle}>Score / grade</label>
                    <input
                      type="text"
                      value={resultText}
                      onChange={(e) => setResultText(e.target.value)}
                      placeholder="e.g. 82%"
                      style={inputStyle}
                    />
                  </div>
                  <div style={{ marginBottom: '0.8rem' }}>
                    <label style={labelStyle}>Upload marked paper (optional)</label>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                      onChange={(e) => setResultFile(e.target.files?.[0] ?? null)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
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
            })()}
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
                No results logged yet. Once you complete a test, exam, or deadline, log the result above to track your progress over time.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {completed.map((ev) => (
                  <div
                    key={ev.id}
                    style={{
                      padding: '0.75rem 0.9rem',
                      borderRadius: '10px',
                      background: '#F4F1EA',
                      border: '1px solid #D5D2C8',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '0.88rem',
                        fontWeight: 600,
                        color: '#151E17',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                      }}
                    >
                      {getEventIcon(ev.event_type)} {EVENT_TYPE_LABELS[ev.event_type]} — {ev.title}
                    </div>
                    <div style={{ fontSize: '0.84rem', color: '#265336', marginTop: '0.25rem' }}>
                      {ev.result_text && <strong>{ev.result_text}</strong>}
                      {ev.result_file_url && (
                        <>
                          {' '}
                          &middot;{' '}
                          <a href={ev.result_file_url} target="_blank" rel="noopener noreferrer" style={{ color: '#C03B0E', fontWeight: 600 }}>
                            View file
                          </a>
                        </>
                      )}
                    </div>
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

      {/* Submit Work */}
      <div className="content-panel">
        <div className="content-panel-header" style={{ display: 'block' }}>
          <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Send size={19} color="#265336" /> Submit Work to a Tutor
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
                  placeholder="e.g. Essay draft 2"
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
    </div>
  );
}
