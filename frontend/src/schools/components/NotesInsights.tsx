import { useCallback, useEffect, useState } from 'react';
import { FileAudio, FileText, Sparkles, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { extractFileText, speechToText } from '../../lib/aiApi';
import { deleteSessionNote, getSessionNotes, saveSessionNote } from '../../lib/aiNotes';
import type { AiSessionNote } from '../../lib/aiNotes';
import {
  deleteRecording, getRecordingUrl, listRecordings, transcribeRecording,
} from '../../lib/sessionRecordings';
import type { SessionRecording } from '../../types/lms';
import { formatDate, generateInsights } from '../lib/api';
import { formatClock } from '../lib/audioRecorder';
import { Badge, Empty, Field, Loading, useToast } from './ui';

const AUDIO_NAME = /\.(mp3|m4a|wav|webm|ogg|aac|flac|mp4)$/i;
const DOCUMENT_TYPES = '.pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp';
/** Limits of the AI service, checked here so nobody waits for an upload that will be refused. */
const MAX_AUDIO_MB = 200;
const MAX_DOCUMENT_MB = 25;
const MAX_CHARS = 200_000;

/** The AI service takes only so much text a minute, so a full lesson goes through in parts. */
const PART_WORDS = 3000;

async function insightsFor(content: string, onPart: (label: string) => void) {
  const words = content.split(/\s+/);
  if (words.length <= PART_WORDS * 1.2) return generateInsights(content);
  const count = Math.ceil(words.length / PART_WORDS);
  const size = Math.ceil(words.length / count);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    onPart(`This is a long one, so it takes a few minutes. Reading part ${i + 1} of ${count}…`);
    const r = await generateInsights(words.slice(i * size, (i + 1) * size).join(' '));
    parts.push(`Part ${i + 1} of ${count}\n${r.summary}\n${r.insights.join('\n')}\nTopics: ${r.key_topics.join(', ')}`);
  }
  onPart('Putting it all together…');
  return generateInsights(`Notes on ${count} consecutive parts of one lesson or document. Treat them as one whole and do not mention the parts.\n\n${parts.join('\n\n')}`);
}

const isAudio = (file: File) => file.type.startsWith('audio/') || AUDIO_NAME.test(file.name);

/** Insights from the user's own recordings, documents and typed notes. Everything here is private to them. */
export default function NotesInsights({ showRecordings }: { showRecordings: boolean }) {
  const { user } = useAuth();
  const toast = useToast();
  const [notes, setNotes] = useState<AiSessionNote[]>([]);
  const [recordings, setRecordings] = useState<SessionRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);

  const userId = user?.id;
  const load = useCallback(async () => {
    if (!userId) return;
    try {
      // Platform admins can read every note, so keep to the user's own here.
      const [n, r] = await Promise.all([getSessionNotes(), showRecordings ? listRecordings(userId) : []]);
      setNotes(n.filter(x => x.profile_id === userId));
      setRecordings(r);
    } catch (err) { toast.error(err); } finally { setLoading(false); }
  }, [userId, showRecordings, toast]);
  useEffect(() => { void load(); }, [load]);

  /** Analyses the text and keeps the result, so it is still there next time. */
  const analyse = async (name: string, content: string) => {
    setBusy('Finding the main points…');
    const result = await insightsFor(content.slice(0, MAX_CHARS), setBusy);
    const note = await saveSessionNote({ title: name, transcript: content, ...result });
    setNotes(list => [note, ...list]);
    setOpenId(note.id);
    toast.success('Your insights are ready.');
  };

  const run = async (step: string, task: () => Promise<void>) => {
    setBusy(step);
    try { await task(); } catch (err) { toast.error(err); } finally { setBusy(null); }
  };

  const pickFile = (picked: File | null) => {
    setConsent(false);
    if (!picked) return setFile(null);
    const limit = isAudio(picked) ? MAX_AUDIO_MB : MAX_DOCUMENT_MB;
    if (picked.size > limit * 1024 * 1024) return toast.error(`That file is too big. The limit is ${limit} MB.`);
    setFile(picked);
  };

  const fromUpload = () => run(file && isAudio(file) ? 'Turning the recording into text. A full lesson can take a few minutes…' : 'Reading your notes…', async () => {
    let content = text.trim();
    if (file) {
      const read = isAudio(file) ? (await speechToText(file)).transcript : (await extractFileText(file)).text;
      if (!read?.trim()) throw new Error(isAudio(file) ? 'No speech was found in that recording.' : 'No text was found in that file.');
      content = [read.trim(), content].filter(Boolean).join('\n\n');
    }
    const name = title.trim() || file?.name.replace(/\.[^.]+$/, '') || 'My notes';
    // Show what was read, so a failed analysis can be tried again without another upload.
    setFile(null); setTitle(name); setText(content);
    await analyse(name, content);
    setTitle(''); setText(''); setConsent(false);
  });

  const fromRecording = (r: SessionRecording) => run('Turning the recording into text. A full lesson can take a few minutes…', async () => {
    const transcript = r.transcript_text?.trim() || await transcribeRecording(r);
    setRecordings(list => list.map(x => (x.id === r.id ? { ...x, transcript_text: transcript, status: 'ready' } : x)));
    await analyse(r.title || 'Lesson recording', transcript);
  });

  const play = async (r: SessionRecording) => {
    try { setPlaying({ id: r.id, url: await getRecordingUrl(r) }); } catch (err) { toast.error(err); }
  };

  const removeRecording = async (r: SessionRecording) => {
    if (!confirm(`Delete the recording “${r.title}”? This cannot be undone. Insights you already made from it are kept.`)) return;
    try {
      await deleteRecording(r);
      setRecordings(list => list.filter(x => x.id !== r.id));
      toast.success('Recording deleted.');
    } catch (err) { toast.error(err); }
  };

  const removeNote = async (n: AiSessionNote) => {
    if (!confirm(`Delete the insights and text for “${n.title}”? This cannot be undone.`)) return;
    try {
      await deleteSessionNote(n.id);
      setNotes(list => list.filter(x => x.id !== n.id));
      toast.success('Insights deleted.');
    } catch (err) { toast.error(err); }
  };

  const needsConsent = !!file && isAudio(file);
  const ready = (!!file || text.trim().length >= 40) && (!needsConsent || consent);

  return (
    <>
      <section className="sch-card">
        <h2 className="sch-card-title"><Upload size={22} /> Add a recording or notes</h2>
        <label className="sch-dropzone">
          {needsConsent ? <FileAudio size={32} /> : <FileText size={32} />}
          <strong>{file ? file.name : 'Choose a file'}</strong>
          <span>Audio, PDF, Word, PowerPoint, text or a photo of your notes</span>
          <input type="file" hidden accept={`audio/*,.m4a,.mp4,${DOCUMENT_TYPES}`} disabled={!!busy}
            onChange={e => { pickFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </label>
        <Field label={file ? 'Anything to add? (optional)' : 'Or type or paste your notes'}>
          <textarea rows={4} value={text} maxLength={MAX_CHARS} disabled={!!busy} onChange={e => setText(e.target.value)} />
        </Field>
        <Field label="Title (optional)"><input value={title} disabled={!!busy} onChange={e => setTitle(e.target.value)} placeholder="e.g. Photosynthesis revision" /></Field>
        {needsConsent && (
          <label className="sch-check-inline sch-consent">
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
            <span>Everyone heard in this recording agreed to it, including a parent or guardian for anyone under 18.</span>
          </label>
        )}
        <p className="sch-muted">Your text and audio are sent to our AI providers to be processed. Results are saved to your own account, where your school can’t see them. Audio you upload here is not kept. Leave out learners’ names and private details where you can.</p>
        <button className="sch-btn sch-btn-primary" onClick={fromUpload} disabled={!ready || !!busy}><Sparkles size={20} /> Get AI insights</button>
        {busy && <Loading label={busy} />}
      </section>

      {loading ? <Loading /> : (
        <>
          {showRecordings && (
            <section className="sch-card">
              <h2 className="sch-card-title"><FileAudio size={22} /> My lesson recordings</h2>
              {recordings.length === 0 ? <p className="sch-muted">Lessons you record in Live Classes appear here.</p> : (
                <ul className="sch-list">
                  {recordings.map(r => (
                    <li key={r.id} className="sch-recording">
                      <div className="sch-recording-main">
                        <strong>{r.title}</strong>
                        <span className="sch-muted">{formatDate(r.created_at, true)}{r.duration_seconds ? ` · ${formatClock(r.duration_seconds)}` : ''}</span>
                      </div>
                      <div className="sch-row-actions">
                        {playing?.id !== r.id && <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => void play(r)}>Listen</button>}
                        <button className="sch-btn sch-btn-primary sch-btn-sm" disabled={!!busy} onClick={() => void fromRecording(r)}><Sparkles size={16} /> Get insights</button>
                        <button className="sch-icon-btn" aria-label={`Delete ${r.title}`} disabled={!!busy} onClick={() => void removeRecording(r)}><Trash2 size={18} /></button>
                      </div>
                      {playing?.id === r.id && <audio controls autoPlay src={playing.url} />}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="sch-card">
            <h2 className="sch-card-title"><Sparkles size={22} /> My insights</h2>
            {notes.length === 0 ? <Empty title="No insights yet" text="Add a recording or notes above to get started." /> : notes.map(n => (
              <details key={n.id} className="sch-insight" open={openId === n.id}>
                <summary><strong>{n.title}</strong><span className="sch-muted">{formatDate(n.created_at, true)}</span></summary>
                {n.summary && <p className="sch-insight-text">{n.summary}</p>}
                {!!n.insights?.length && <ul className="sch-ai-list">{n.insights.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                {!!n.key_topics?.length && <div className="sch-chips">{n.key_topics.map(t => <Badge key={t}>{t}</Badge>)}</div>}
                {n.transcript && <details className="sch-insight-source"><summary>Full text</summary><p className="sch-insight-text">{n.transcript}</p></details>}
                <div className="sch-row-between">
                  <small className="sch-muted">AI can make mistakes. Check anything important.</small>
                  <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => void removeNote(n)}><Trash2 size={16} /> Delete</button>
                </div>
              </details>
            ))}
          </section>
        </>
      )}
    </>
  );
}
