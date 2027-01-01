import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarPlus, Mic, Square, Trash2, Video } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { buildRoomUrl } from '../../lib/videoRooms';
import { holdSession } from '../../lib/sessionKeepAlive';
import { cohortsForView, formatDate, joinLiveClass, must, supabase } from '../lib/api';
import type { LiveClass } from '../lib/types';
import LessonRecorder from '../components/LessonRecorder';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

/** Local calendar date. toISOString() would give yesterday just after midnight in South Africa. */
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function isJoinable(l: LiveClass) {
  const start = new Date(l.starts_at).getTime();
  return l.status === 'live' || (Date.now() > start - 15 * 60_000 && Date.now() < start + l.duration_minutes * 60_000 + 30 * 60_000);
}

export default function Live() {
  const { school, view, assignments, cohorts, isLeader } = useSchool();
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [classes, setClasses] = useState<LiveClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [scheduling, setScheduling] = useState(params.get('add') === '1');
  const [recording, setRecording] = useState(false);
  const [lessonTitle, setLessonTitle] = useState('');
  const canHost = view !== 'parent';
  const myCohorts = view === 'leader' ? cohorts : cohortsForView(view, assignments, cohorts, user?.id);

  const load = useCallback(async () => {
    if (!school) return;
    const since = new Date(Date.now() - 6 * 3600_000).toISOString();
    setClasses(must(await supabase.from('sch_live_classes').select('*').eq('school_id', school.id).gte('starts_at', since).order('starts_at')) as LiveClass[]);
    setLoading(false);
  }, [school]);
  useEffect(() => { load(); }, [load]);

  const now = new Date();
  const soon = new Date(now.getTime() + 10 * 60_000);
  const [form, setForm] = useState({
    title: '', description: '', cohort_id: params.get('cohort') ?? myCohorts[0]?.id ?? '',
    date: localDate(soon), time: soon.toTimeString().slice(0, 5), duration: 45,
  });

  const schedule = async (startNow: boolean) => {
    if (!school || !user) return;
    if (!form.title.trim()) return toast.error('Give the class a title.');
    if (!form.cohort_id && !isLeader) return toast.error('You need a class or team before you can host a live class.');
    try {
      const starts = startNow ? new Date() : new Date(`${form.date}T${form.time}`);
      const row = must(await supabase.from('sch_live_classes').insert({
        school_id: school.id, cohort_id: form.cohort_id || null, title: form.title.trim(), description: form.description.trim() || null,
        starts_at: starts.toISOString(), duration_minutes: form.duration, host_id: user.id,
      }).select().single()) as LiveClass;
      setScheduling(false);
      setParams({});
      toast.success(startNow ? 'Opening your class…' : 'Live class scheduled. Learners and parents in that class can see it.');
      if (startNow) navigate(`/app/live/${row.id}`);
      else load();
    } catch (err) { toast.error(err); }
  };

  const remove = async (l: LiveClass) => {
    if (!confirm(`Cancel “${l.title}”?`)) return;
    try { must(await supabase.from('sch_live_classes').delete().eq('id', l.id)); toast.success('Class cancelled.'); load(); } catch (err) { toast.error(err); }
  };

  return (
    <div className="sch-page">
      <PageHeader icon={<Video size={28} />} title={view === 'parent' ? 'Online Classes' : 'Live Classes'}
        subtitle={view === 'parent' ? 'Join online lessons from here.' : 'Host lessons, revision sessions, team talks and assemblies on video, and record the audio.'}
        actions={canHost && <>
          {!recording && <button className="sch-btn sch-btn-ghost" onClick={() => setRecording(true)}><Mic size={20} /> Record a lesson</button>}
          <button className="sch-btn sch-btn-primary" onClick={() => setScheduling(true)}><CalendarPlus size={20} /> New live class</button>
        </>} />

      {recording && (
        <section className="sch-card">
          <h2 className="sch-card-title"><Mic size={22} /> Record a lesson in your classroom</h2>
          <p className="sch-muted">Uses this device’s microphone. The recording is private to you, and it stops and saves if you leave this page.</p>
          <Field label="Lesson title"><input value={lessonTitle} onChange={e => setLessonTitle(e.target.value)} placeholder="e.g. Grade 4A fractions" /></Field>
          <LessonRecorder title={lessonTitle} />
        </section>
      )}

      {loading ? <Loading /> : classes.length === 0 ? <Empty icon={<Video size={36} />} title="No live classes scheduled" /> : (
        <div className="sch-card-grid">
          {classes.map(l => {
            const joinable = isJoinable(l) && l.status !== 'ended';
            return (
              <div key={l.id} className="sch-card sch-live-card">
                <div className="sch-row-between">
                  <Badge tone={l.status === 'live' ? 'low' : l.status === 'ended' ? 'neutral' : 'good'}>{l.status === 'live' ? '● Live now' : l.status === 'ended' ? 'Ended' : 'Scheduled'}</Badge>
                  {(l.host_id === user?.id || isLeader) && l.status !== 'live' && <button className="sch-icon-btn" aria-label="Cancel class" onClick={() => remove(l)}><Trash2 size={18} /></button>}
                </div>
                <h3>{l.title}</h3>
                <p className="sch-muted">{formatDate(l.starts_at, true)} · {l.duration_minutes} min · {cohorts.find(c => c.id === l.cohort_id)?.name ?? 'Whole school'}</p>
                {l.description && <p>{l.description}</p>}
                {joinable ? <Link to={`/app/live/${l.id}`} className="sch-btn sch-btn-primary sch-btn-block sch-btn-lg"><Video size={20} /> {l.host_id === user?.id ? 'Start / open class' : 'Join class'}</Link>
                  : l.status !== 'ended' && <p className="sch-muted">The join button appears 15 minutes before the start.</p>}
              </div>
            );
          })}
        </div>
      )}

      {scheduling && (
        <Modal title="New live class" onClose={() => { setScheduling(false); setParams({}); }}
          footer={<>
            <button className="sch-btn sch-btn-ghost" onClick={() => schedule(false)}>Schedule for later</button>
            <button className="sch-btn sch-btn-primary" onClick={() => schedule(true)}><Video size={20} /> Start now</button>
          </>}>
          <Field label="Title"><input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Grade 4A Maths revision" /></Field>
          <Field label="Who is it for?">
            <select value={form.cohort_id} onChange={e => setForm(f => ({ ...f, cohort_id: e.target.value }))}>
              {isLeader && <option value="">Whole school (assembly)</option>}
              {myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <div className="sch-grid-2">
            <Field label="Date"><input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} /></Field>
            <Field label="Time"><input type="time" value={form.time} onChange={e => setForm(f => ({ ...f, time: e.target.value }))} /></Field>
          </div>
          <Field label="Length"><select value={form.duration} onChange={e => setForm(f => ({ ...f, duration: Number(e.target.value) }))}>{[30, 45, 60, 90].map(m => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
          <Field label="What will you cover? (optional)"><textarea rows={2} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></Field>
        </Modal>
      )}
    </div>
  );
}

export function LiveRoom() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [live, setLive] = useState<LiveClass | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Suspend automatic inactivity logout while inside a live video class.
  useEffect(() => holdSession('schools-live-video-class'), []);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        setLive(must(await supabase.from('sch_live_classes').select('*').eq('id', id).single()) as LiveClass);
        const { room_url, token } = await joinLiveClass(id);
        setSrc(buildRoomUrl(room_url, token));
      } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    })();
  }, [id]);

  const end = async () => {
    if (!live || !confirm('End the class for everyone?')) return;
    try {
      must(await supabase.from('sch_live_classes').update({ status: 'ended' }).eq('id', live.id));
      toast.success('Class ended.');
      history.back();
    } catch (err) { toast.error(err); }
  };

  return (
    <div className="sch-page sch-live-room">
      <div className="sch-row-between">
        <Link to="/app/live" className="sch-back"><ArrowLeft size={20} /> Leave</Link>
        {live?.host_id === user?.id && <button className="sch-btn sch-btn-danger sch-btn-sm" onClick={end}><Square size={16} /> End class</button>}
      </div>
      <h1 className="sch-live-title">{live?.title}</h1>
      {live && live.host_id === user?.id && src && (
        <>
          <LessonRecorder title={live.title} />
          <p className="sch-muted sch-recorder-note">Records your microphone only. It stops and saves when you leave or end the class.</p>
        </>
      )}
      {error ? <Empty icon={<Video size={36} />} title="Couldn’t open the video" text={error} />
        : !src ? <Loading label="Connecting to the class…" />
        : <iframe className="sch-live-frame" src={src} title={live?.title ?? 'Live class'} allow="camera; microphone; fullscreen; speaker; display-capture; autoplay" />}
    </div>
  );
}
