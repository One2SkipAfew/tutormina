import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Mic, Pause, Play, RefreshCw, Sparkles, Square } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { holdSession } from '../../lib/sessionKeepAlive';
import { uploadRecording } from '../../lib/sessionRecordings';
import { canRecordAudio, downloadFile, formatClock, startAudioCapture } from '../lib/audioRecorder';
import type { AudioCapture, LessonAudio } from '../lib/audioRecorder';
import { useToast } from './ui';

/** Stops a forgotten recording, and keeps the file inside the storage upload limit. */
const MAX_SECONDS = 3 * 60 * 60;

type Phase = 'idle' | 'starting' | 'recording' | 'paused' | 'saving' | 'failed' | 'saved';

/**
 * Records the teacher's microphone and saves it to their own private recordings. Leaving the page
 * stops the recording and saves it, so it never carries on unseen.
 */
export default function LessonRecorder({ title }: { title: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('idle');
  const [consent, setConsent] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const capture = useRef<AudioCapture | null>(null);
  const unsaved = useRef<LessonAudio | null>(null);
  const mounted = useRef(true);

  const save = useCallback(async (audio: LessonAudio) => {
    if (!user) return;
    unsaved.current = audio;
    setPhase('saving');
    const name = `${title.trim() || 'Lesson'} (${new Date().toLocaleDateString('en-ZA')})`;
    try {
      await uploadRecording(audio.file, user.id, { title: name, consentConfirmed: true, durationSeconds: audio.seconds });
      unsaved.current = null;
      setPhase('saved');
      toast.success('Recording saved. Only you can open it.');
    } catch {
      setPhase('failed');
      if (mounted.current) {
        toast.error('The recording could not be uploaded. Try again, or download it to this device.');
      } else {
        // The page is gone, so there is nowhere left to offer a retry.
        downloadFile(audio.file, `${name.replace(/[^\w ()-]+/g, '-')}.${audio.file.name.split('.').pop()}`);
        toast.error('The recording could not be uploaded, so it was downloaded to this device instead.');
      }
    }
  }, [title, user, toast]);

  const stop = useCallback(async () => {
    const active = capture.current;
    if (!active) return;
    capture.current = null;
    await save(await active.stop());
  }, [save]);

  // The title can change while recording, so timers and the unmount handler read the latest stop().
  const stopRef = useRef(stop);
  useEffect(() => { stopRef.current = stop; }, [stop]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void stopRef.current(); };
  }, []);

  const busy = phase === 'recording' || phase === 'paused' || phase === 'saving' || phase === 'failed';
  useEffect(() => {
    if (!busy) return;
    const release = holdSession('schools-lesson-recording');
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { release(); window.removeEventListener('beforeunload', warn); };
  }, [busy]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => {
      const now = capture.current?.seconds() ?? 0;
      setSeconds(now);
      if (now >= MAX_SECONDS) void stopRef.current();
    }, 500);
    return () => clearInterval(timer);
  }, [phase]);

  const start = async () => {
    setPhase('starting');
    try {
      const active = await startAudioCapture(() => {
        toast.info('The microphone stopped, so the recording has ended.');
        void stopRef.current();
      });
      capture.current = active;
      if (!mounted.current) { void stopRef.current(); return; }
      setSeconds(0);
      setPhase('recording');
    } catch (err) {
      setPhase('idle');
      toast.error(err);
    }
  };

  const togglePause = () => {
    if (phase === 'recording') { capture.current?.pause(); setPhase('paused'); } else { capture.current?.resume(); setPhase('recording'); }
  };

  const reset = () => { setConsent(false); setSeconds(0); setPhase('idle'); };

  if (!canRecordAudio()) {
    return <p className="sch-notice"><Mic size={20} /> This browser can’t record audio. Try a recent version of Chrome, Edge or Safari.</p>;
  }

  return (
    <div className={`sch-recorder ${phase === 'recording' ? 'is-recording' : ''}`}>
      {(phase === 'idle' || phase === 'starting') && (
        <>
          <label className="sch-check-inline sch-consent">
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
            <span>Everyone in the class knows I am recording, and the school has permission from the parents or guardians of any learner who may be heard.</span>
          </label>
          <button className="sch-btn sch-btn-primary" onClick={start} disabled={!consent || phase === 'starting'}>
            <Mic size={20} /> {phase === 'starting' ? 'Starting…' : 'Record audio'}
          </button>
        </>
      )}
      {(phase === 'recording' || phase === 'paused') && (
        <>
          <span className="sch-recorder-status" role="status"><span className="sch-recorder-dot" /> {phase === 'paused' ? 'Paused' : 'Recording'}</span>
          <strong className="sch-recorder-time">{formatClock(seconds)}</strong>
          <button className="sch-btn sch-btn-ghost" onClick={togglePause}>{phase === 'paused' ? <><Play size={18} /> Resume</> : <><Pause size={18} /> Pause</>}</button>
          <button className="sch-btn sch-btn-danger" onClick={() => void stop()}><Square size={18} /> Stop and save</button>
        </>
      )}
      {phase === 'saving' && <span role="status">Saving your recording. Please keep this page open…</span>}
      {phase === 'failed' && (
        <>
          <span>The recording is not saved yet.</span>
          <button className="sch-btn sch-btn-primary" onClick={() => unsaved.current && void save(unsaved.current)}><RefreshCw size={18} /> Try again</button>
          <button className="sch-btn sch-btn-ghost" onClick={() => unsaved.current && downloadFile(unsaved.current.file, unsaved.current.file.name)}><Download size={18} /> Download</button>
        </>
      )}
      {phase === 'saved' && (
        <>
          <span>Recording saved ({formatClock(seconds)}).</span>
          <Link to="/app/insights" className="sch-btn sch-btn-primary"><Sparkles size={18} /> Get AI insights</Link>
          <button className="sch-btn sch-btn-ghost" onClick={reset}>Record again</button>
        </>
      )}
    </div>
  );
}
