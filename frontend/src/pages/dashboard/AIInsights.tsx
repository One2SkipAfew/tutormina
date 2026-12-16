import { useState, useEffect, useCallback, useRef } from 'react';
import { saveSessionNote, getSessionNotes, deleteSessionNote, type AiSessionNote } from '../../lib/aiNotes';
import {
  summariseText, extractKeyTopics, generateInsights,
  parsePdf, extractImageText, scrapeUrl, speechToText, textToSpeech,
  type InsightsResponse,
} from '../../lib/aiApi';
import {
  FileText, Image as ImageIcon, Globe, Mic, Volume2, Sparkles,
  Search, FileJson, Lightbulb, BookOpen, Tag, ChevronDown,
  ChevronUp, Loader2, CheckCircle2, Copy, Download, Bookmark,
} from 'lucide-react';
import { useModal } from '../../contexts/NotificationContext';
import { useAuth } from '../../contexts/AuthContext';
import { uploadFile } from '../../lib/sharedDrive';
import '../../styles/shared-drive.css';
import '../../styles/messaging.css';

type ToolTab = 'text' | 'pdf' | 'image' | 'web' | 'stt' | 'tts';

interface ToolDef {
  id: ToolTab;
  label: string;
  icon: React.ReactNode;
  iconBg: string;
  iconColor: string;
  description: string;
}

const TOOLS: ToolDef[] = [
  {
    id: 'text',
    label: 'Text Tools',
    icon: <FileText size={20} />,
    iconBg: '#FFEDE6',
    iconColor: '#6B1A00',
    description: 'Paste any text to get an instant summary, key points and topic analysis.',
  },
  {
    id: 'pdf',
    label: 'PDF Parser',
    icon: <FileJson size={20} />,
    iconBg: '#DBE1FF',
    iconColor: '#00174B',
    description: 'Upload a PDF to extract its full text, ready for AI analysis.',
  },
  {
    id: 'image',
    label: 'Image OCR',
    icon: <ImageIcon size={20} />,
    iconBg: '#FFEDE6',
    iconColor: '#6B1A00',
    description: 'Upload a photo or scan to pull out any text it contains — handwriting included.',
  },
  {
    id: 'web',
    label: 'Web Scraper',
    icon: <Globe size={20} />,
    iconBg: '#E2EFE6',
    iconColor: '#143520',
    description: 'Paste a URL to pull in an article or study page for analysis.',
  },
  {
    id: 'stt',
    label: 'Speech to Text (SST)',
    icon: <Mic size={20} />,
    iconBg: '#FFDCC3',
    iconColor: '#2F1500',
    description: 'Upload an audio recording to get a full written transcript.',
  },
  {
    id: 'tts',
    label: 'Text to Speech',
    icon: <Volume2 size={20} />,
    iconBg: '#DCF5DC',
    iconColor: '#0A3810',
    description: 'Turn any written text into natural-sounding spoken audio.',
  },
];

interface AnalysisResult {
  extractedText: string | null;
  summary: string | null;
  keyPoints: string[];
  insights: string[];
  keyTopics: string[];
  audioUrl: string | null;
  sourceLabel: string;
  wordCount?: number;
  pageCount?: number;
  transcribedVia?: string;
}

const emptyResult = (): AnalysisResult => ({
  extractedText: null, summary: null, keyPoints: [],
  insights: [], keyTopics: [], audioUrl: null, sourceLabel: '',
});

function copyText(text: string) {
  navigator.clipboard.writeText(text).catch(() => { });
}

// ─── SectionCard ─────────────────────────────────────────────────────────────

function SectionCard({
  icon, title, accent, children, defaultOpen = true,
}: {
  icon: React.ReactNode; title: string; accent: string;
  children: React.ReactNode; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ border: '1px solid #D5D2C8', borderRadius: '12px', overflow: 'hidden', marginBottom: '1rem' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.85rem 1.1rem', background: '#F4F1EA', border: 'none', cursor: 'pointer', textAlign: 'left' }}
      >
        <span style={{ color: accent, display: 'flex' }}>{icon}</span>
        <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#151E17', flex: 1 }}>{title}</span>
        <span style={{ color: '#454E46' }}>{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>
      </button>
      {open && <div style={{ padding: '1rem 1.1rem', background: '#FFFFFF', borderTop: '1px solid #D5D2C8' }}>{children}</div>}
    </div>
  );
}

function InsightItem({ text, index }: { text: string; index: number }) {
  const colors = ['#265336', '#C03B0E', '#3E6B4C', '#904D00', '#0053DB', '#1B6D24'];
  const color = colors[index % colors.length];
  return (
    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '0.75rem', borderRadius: '8px', background: '#F4F1EA', border: '1px solid #D5D2C8', marginBottom: '0.5rem' }}>
      <div style={{ minWidth: '24px', height: '24px', borderRadius: '50%', background: color, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 700 }}>
        {index + 1}
      </div>
      <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.6, color: '#151E17' }}>{text}</p>
    </div>
  );
}

function KeyPointItem({ text }: { text: string }) {
  return (
    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', marginBottom: '0.45rem' }}>
      <CheckCircle2 size={15} style={{ color: '#265336', marginTop: '2px', flexShrink: 0 }} />
      <span style={{ fontSize: '0.87rem', lineHeight: 1.55, color: '#151E17' }}>{text}</span>
    </div>
  );
}

function TopicTag({ label }: { label: string }) {
  return (
    <span style={{ display: 'inline-block', padding: '0.3rem 0.75rem', borderRadius: '999px', background: '#E2EFE6', color: '#143520', fontSize: '0.76rem', fontWeight: 600, margin: '0.2rem', border: '1px solid #C3DEC9' }}>
      {label}
    </span>
  );
}

function LoadingSpinner({ label }: { label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem', padding: '2.5rem', color: '#265336' }}>
      <Loader2 size={36} style={{ animation: 'spin 1s linear infinite' }} />
      <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{label}</p>
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

// ─── Analysis Results Panel ───────────────────────────────────────────────────

function AnalysisResultsPanel({
  result, analysing, onAnalyse,
  noteTitle, setNoteTitle, onSaveNote, savingNote,
}: {
  result: AnalysisResult; analysing: boolean; onAnalyse: () => void;
  noteTitle: string; setNoteTitle: (t: string) => void;
  onSaveNote: () => void; savingNote: boolean;
}) {
  const hasInsights = !!(result.summary || result.insights.length || result.keyPoints.length);
  const hasContent = !!(result.extractedText || result.audioUrl);
  if (!hasContent && !hasInsights) return null;

  return (
    <div style={{ borderRadius: '14px', overflow: 'hidden', border: '1px solid #D5D2C8', marginBottom: '1.5rem', background: '#FFFFFF' }}>
      {/* Header */}
      <div style={{ background: '#1F3F28', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#E75526', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Sparkles size={17} color="white" />
          </div>
          <div>
            <div style={{ color: 'white', fontWeight: 700, fontSize: '0.95rem', fontFamily: 'var(--font-display)' }}>AI Analysis Results</div>
            {result.sourceLabel && <div style={{ color: '#B9C9BD', fontSize: '0.75rem' }}>{result.sourceLabel}</div>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {result.wordCount != null && <span style={{ background: '#202D24', color: '#F2F6F3', padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>{result.wordCount.toLocaleString()} words</span>}
          {result.pageCount != null && <span style={{ background: '#202D24', color: '#F2F6F3', padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>{result.pageCount} pages</span>}
        </div>
      </div>

      <div style={{ padding: '1.25rem', background: '#FAF8F3' }}>
        {result.audioUrl && <div style={{ marginBottom: '1rem' }}><audio controls src={result.audioUrl} style={{ width: '100%' }} /></div>}

        {/* Analyse CTA */}
        {result.extractedText && !hasInsights && !analysing && (
          <div style={{ background: '#E2EFE6', border: '1px dashed #3E6B4C', borderRadius: '12px', padding: '1.75rem', textAlign: 'center', marginBottom: '1rem' }}>
            <Sparkles size={26} style={{ color: '#265336', marginBottom: '0.5rem' }} />
            <p style={{ margin: '0 0 0.4rem', color: '#143520', fontWeight: 700, fontSize: '1rem' }}>Content extracted successfully!</p>
            <p style={{ margin: '0 0 1.25rem', color: '#1F3F28', fontSize: '0.85rem' }}>
              Click below to get an AI-generated summary, numbered insights and key topic analysis.
            </p>
            <button type="button" className="btn btn-primary" onClick={onAnalyse} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <Sparkles size={16} /> Analyse with AI
            </button>
          </div>
        )}

        {analysing && <LoadingSpinner label="Generating insights…" />}

        {/* Insights */}
        {hasInsights && !analysing && (
          <>
            {result.summary && (
              <SectionCard icon={<BookOpen size={18} />} title="Summary" accent="#265336">
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
                  <button type="button" onClick={() => copyText(result.summary!)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#265336', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: 600 }}>
                    <Copy size={13} /> Copy
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.75, color: '#151E17' }}>{result.summary}</p>
              </SectionCard>
            )}
            {result.keyPoints.length > 0 && (
              <SectionCard icon={<CheckCircle2 size={18} />} title="Key Points" accent="#1B6D24">
                {result.keyPoints.map((p, i) => <KeyPointItem key={i} text={p} />)}
              </SectionCard>
            )}
            {result.insights.length > 0 && (
              <SectionCard icon={<Lightbulb size={18} />} title="AI Insights" accent="#C03B0E">
                {result.insights.map((ins, i) => <InsightItem key={i} text={ins} index={i} />)}
              </SectionCard>
            )}
            {result.keyTopics.length > 0 && (
              <SectionCard icon={<Tag size={18} />} title="Key Topics" accent="#265336" defaultOpen={false}>
                <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                  {result.keyTopics.map((t, i) => <TopicTag key={i} label={t} />)}
                </div>
              </SectionCard>
            )}
          </>
        )}

        {/* Extracted content */}
        {result.extractedText && (
          <SectionCard icon={<FileText size={18} />} title="Extracted Content" accent="#454E46" defaultOpen={!hasInsights}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
              <span style={{ fontSize: '0.75rem', color: '#717971', fontFamily: 'var(--font-mono)' }}>{result.extractedText.split(/\s+/).length.toLocaleString()} words</span>
              <div style={{ display: 'flex', gap: '0.65rem' }}>
                <button type="button" onClick={() => copyText(result.extractedText!)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#454E46', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: 600 }}>
                  <Copy size={13} /> Copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([result.extractedText!], { type: 'text/plain' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = 'extracted-content.txt';
                    a.click();
                  }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#454E46', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: 600 }}
                >
                  <Download size={13} /> Download
                </button>
              </div>
            </div>
            <div style={{ background: '#F4F1EA', border: '1px solid #D5D2C8', borderRadius: '8px', padding: '0.85rem', whiteSpace: 'pre-wrap', fontSize: '0.84rem', lineHeight: 1.7, color: '#151E17', maxHeight: '320px', overflowY: 'auto' }}>
              {result.extractedText}
            </div>
          </SectionCard>
        )}

        {/* Save note */}
        {(hasInsights || result.extractedText) && (
          <div style={{ display: 'flex', gap: '0.6rem', marginTop: '1rem', padding: '0.85rem', background: '#E2EFE6', border: '1px solid #C3DEC9', borderRadius: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#143520', whiteSpace: 'nowrap' }}>Save results</span>
            <input
              type="text"
              value={noteTitle}
              onChange={e => setNoteTitle(e.target.value)}
              placeholder="Give this note a title…"
              style={{ flex: 1, minWidth: '180px', padding: '0.45rem 0.75rem', borderRadius: '8px', border: '1px solid #D5D2C8', fontSize: '0.85rem', background: '#FFFFFF', color: '#151E17' }}
            />
            <button type="button" className="btn btn-primary btn-sm" onClick={onSaveNote} disabled={savingNote || !noteTitle.trim()}>
              {savingNote ? 'Saving…' : 'Save as session note'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── File drop zone ───────────────────────────────────────────────────────────

function FileDropZone({ accept, label, icon, onChange, file }: {
  accept: string; label: string; icon: React.ReactNode;
  onChange: (f: File | null) => void; file: File | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) onChange(f); }}
      style={{
        border: `2px dashed ${dragging ? '#265336' : '#D5D2C8'}`,
        borderRadius: '12px',
        padding: '2rem',
        textAlign: 'center',
        cursor: 'pointer',
        background: dragging ? '#E2EFE6' : '#F4F1EA',
        transition: 'all 0.2s',
        marginBottom: '1rem',
      }}
    >
      <input ref={inputRef} type="file" accept={accept} style={{ display: 'none' }} onChange={e => onChange(e.target.files?.[0] || null)} />
      <div style={{ color: '#265336', marginBottom: '0.5rem', display: 'flex', justifyContent: 'center' }}>{icon}</div>
      {file ? (
        <>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#151E17', marginBottom: '0.25rem' }}>{file.name}</div>
          <div style={{ fontSize: '0.78rem', color: '#454E46' }}>{(file.size / 1024).toFixed(1)} KB · Click to change</div>
        </>
      ) : (
        <>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#151E17', marginBottom: '0.25rem' }}>{label}</div>
          <div style={{ fontSize: '0.78rem', color: '#717971' }}>Drag &amp; drop or click to browse</div>
        </>
      )}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function AIInsights() {
  const { profile } = useAuth();
  const [activeTab, setActiveTab] = useState<ToolTab>('text');
  const [textInput, setTextInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [result, setResult] = useState<AnalysisResult>(emptyResult());
  const [loading, setLoading] = useState(false);
  const [analysing, setAnalysing] = useState(false);

  const [savedNotes, setSavedNotes] = useState<AiSessionNote[]>([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [expandedNote, setExpandedNote] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { showModal } = useModal();

  const loadNotes = useCallback(() => {
    getSessionNotes().then(setSavedNotes).catch(() => { });
  }, []);

  useEffect(() => { loadNotes(); }, [loadNotes]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 120)}px`;
  }, [textInput]);

  const clearResults = () => setResult(emptyResult());
  const handleTabChange = (tab: ToolTab) => {
    setActiveTab(tab); clearResults(); setSelectedFile(null); setTextInput(''); setUrlInput('');
  };

  const handleError = (err: unknown, context: string) =>
    showModal({ type: 'error', title: `${context} Failed`, message: err instanceof Error ? err.message : `Failed to ${context.toLowerCase()}`, buttons: [{ label: 'Dismiss', variant: 'primary', onClick: 'dismiss' }] });

  const handleAnalyse = async () => {
    const textToAnalyse = result.extractedText || textInput;
    if (!textToAnalyse?.trim()) return;
    setAnalysing(true);
    try {
      const data: InsightsResponse = await generateInsights(textToAnalyse);
      setResult(prev => ({ ...prev, summary: data.summary || null, insights: data.insights || [], keyTopics: data.key_topics || [], keyPoints: [] }));
    } catch (err) { handleError(err, 'Analysis'); }
    finally { setAnalysing(false); }
  };

  const handleSummariseText = async () => {
    if (!textInput.trim()) return;
    setLoading(true); clearResults();
    try {
      const [sum, ins] = await Promise.all([summariseText(textInput), generateInsights(textInput)]);
      setResult({ ...emptyResult(), extractedText: textInput, summary: ins.summary || sum.summary, keyPoints: sum.key_points || [], insights: ins.insights || [], keyTopics: ins.key_topics || [], sourceLabel: 'Text input — summarised' });
    } catch (err) { handleError(err, 'Summarisation'); }
    finally { setLoading(false); }
  };

  const handleExtractTopicsText = async () => {
    if (!textInput.trim()) return;
    setLoading(true); clearResults();
    try {
      const [top, ins] = await Promise.all([extractKeyTopics(textInput), generateInsights(textInput)]);
      setResult({ ...emptyResult(), extractedText: textInput, summary: ins.summary || null, insights: ins.insights || [], keyTopics: [...new Set([...top.key_topics, ...ins.key_topics])], sourceLabel: 'Text input — topic extraction' });
    } catch (err) { handleError(err, 'Topic extraction'); }
    finally { setLoading(false); }
  };

  const handleParsePdf = async () => {
    if (!selectedFile) return;
    setLoading(true); clearResults();
    try {
      const res = await parsePdf(selectedFile);
      setResult({ ...emptyResult(), extractedText: res.text, wordCount: res.word_count, pageCount: res.page_count, sourceLabel: `PDF: ${selectedFile.name}` });
    } catch (err) { handleError(err, 'PDF Parsing'); }
    finally { setLoading(false); }
  };

  const handleExtractImage = async () => {
    if (!selectedFile) return;
    setLoading(true); clearResults();
    try {
      const res = await extractImageText(selectedFile);
      setResult({ ...emptyResult(), extractedText: res.extracted_text, sourceLabel: `Image OCR: ${selectedFile.name}` });
    } catch (err) { handleError(err, 'Image OCR'); }
    finally { setLoading(false); }
  };

  const handleScrapeUrl = async () => {
    if (!urlInput.trim()) return;
    setLoading(true); clearResults();
    try {
      const res = await scrapeUrl(urlInput, false);
      setResult({ ...emptyResult(), extractedText: res.text, wordCount: res.word_count, sourceLabel: `Web: ${res.title || urlInput}` });
    } catch (err) { handleError(err, 'Web Scraping'); }
    finally { setLoading(false); }
  };

  const handleSpeechToText = async () => {
    if (!selectedFile) return;
    setLoading(true); clearResults();
    try {
      const res = await speechToText(selectedFile);
      setResult({ ...emptyResult(), extractedText: res.transcript, transcribedVia: res.method, wordCount: res.transcript.split(/\s+/).length, sourceLabel: `Audio: ${selectedFile.name}` });
    } catch (err) { handleError(err, 'Transcription'); }
    finally { setLoading(false); }
  };

  const handleTextToSpeech = async () => {
    if (!textInput.trim()) return;
    setLoading(true); clearResults();
    try {
      const url = await textToSpeech(textInput);
      setResult({ ...emptyResult(), audioUrl: url, sourceLabel: 'Text-to-speech audio' });
    } catch (err) { handleError(err, 'Audio generation'); }
    finally { setLoading(false); }
  };

  const handleSaveNote = async () => {
    if (!noteTitle.trim()) return;
    setSavingNote(true);
    try {
      await saveSessionNote({ title: noteTitle.trim(), transcript: result.extractedText || textInput || '', summary: result.summary ?? undefined, key_topics: result.keyTopics });

      const isProfessional = profile?.role === 'tutor' || profile?.role === 'coach';

      if (isProfessional) {
        const content = `${result.summary ? `Summary:\n${result.summary}\n\n` : ''}${result.keyTopics.length ? `Key Topics:\n${result.keyTopics.join(', ')}\n\n` : ''}Content:\n${result.extractedText || textInput || ''}`;
        const fileBlob = new Blob([content], { type: 'text/plain' });
        const file = new File([fileBlob], `${noteTitle.trim()}.txt`, { type: 'text/plain' });

        await uploadFile(file, {
          title: noteTitle.trim(),
          description: 'AI Generated Session Note',
          file_type: 'notes',
          visibility: 'private'
        });
      }

      setNoteTitle('');
      loadNotes();

      const destinationMsg = isProfessional
        ? "Check your 'My Resources' section for the notes."
        : "Check your Learning Zone for access to the saved material.";

      showModal({ type: 'success', title: 'Note Saved', message: destinationMsg, buttons: [{ label: 'Dismiss', variant: 'primary', onClick: 'dismiss' }] });
    } catch (err) {
      handleError(err, 'Saving note');
    }
    finally { setSavingNote(false); }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await deleteSessionNote(id);
      setSavedNotes(prev => prev.filter(n => n.id !== id));
    } catch (err) {
      handleError(err, 'Deleting note');
    }
  };

  const activeTool = TOOLS.find((t) => t.id === activeTab)!;

  return (
    <div className="animate-slide-up">
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Sparkles size={24} color="#C03B0E" /> AI Insights
        </h1>
        <p className="dashboard-page-subtitle">
          Extract content from any source with OCR &amp; Speech-to-Text, then let TutorMina AI break it down into summaries, insights, and topic analysis.
        </p>
      </div>

      {/* Dark Forest Pine Hero Banner */}
      <div
        style={{
          background: '#1F3F28',
          borderRadius: '14px',
          padding: '1.45rem 1.6rem',
          marginBottom: '1.5rem',
          border: '1px solid #2B3B30',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1.1rem', flexWrap: 'wrap' }}>
          <div
            style={{
              width: 48,
              height: 48,
              background: '#E75526',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Sparkles size={24} color="#FFFFFF" />
          </div>
          <div style={{ flex: 1, minWidth: '220px' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.05rem', color: '#FFFFFF', marginBottom: '0.25rem' }}>
              Powered by TutorMina AI
            </div>
            <div style={{ fontSize: '0.84rem', color: '#B9C9BD', lineHeight: 1.5, marginBottom: '0.9rem' }}>
              Parse PDFs, extract handwritten notes with OCR, scrape web articles, and transcribe audio via SST.
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              {['Summary', 'Key Points', 'AI Insights', 'Topics'].map((l) => (
                <span
                  key={l}
                  style={{
                    background: '#162019',
                    color: '#F2F6F3',
                    border: '1px solid #2B3B30',
                    padding: '0.28rem 0.78rem',
                    borderRadius: '999px',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                  }}
                >
                  {l}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 3x2 Tool Grid */}
      <div
        role="tablist"
        aria-label="AI tools"
        className="ai-tools-grid"
        style={{ marginBottom: '1.25rem' }}
      >
        {TOOLS.map((tool) => {
          const active = activeTab === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleTabChange(tool.id)}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                borderRadius: '12px',
                border: active ? '1.5px solid #C03B0E' : '1px solid #D5D2C8',
                background: active ? '#FFEDE6' : '#FFFFFF',
                transition: 'all 0.15s ease',
                padding: '1.1rem 1.2rem',
                font: 'inherit',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '9px',
                    background: active ? '#C03B0E' : tool.iconBg,
                    color: active ? '#FFFFFF' : tool.iconColor,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {tool.icon}
                </div>
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontWeight: 700,
                    fontSize: '0.94rem',
                    color: active ? '#6B1A00' : '#151E17',
                  }}
                >
                  {tool.label}
                </div>
              </div>
              <div style={{ fontSize: '0.8rem', color: active ? '#6B1A00' : '#454E46', lineHeight: 1.5, opacity: active ? 0.9 : 1 }}>
                {tool.description}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected-tool workspace panel */}
      <div className="content-panel" style={{ marginBottom: '1.5rem', overflow: 'hidden' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.95rem 1.25rem',
            background: '#FFEDE6',
            borderBottom: '1px solid #D5D2C8',
          }}
        >
          <span style={{ color: '#6B1A00', display: 'flex' }}>{activeTool.icon}</span>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '0.94rem', color: '#6B1A00' }}>
              {activeTool.label}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#454E46' }}>{activeTool.description}</div>
          </div>
        </div>
        <div className="content-panel-body">
          {activeTab === 'text' && (
            <>
              <textarea
                ref={textareaRef}
                value={textInput}
                onChange={e => setTextInput(e.target.value)}
                placeholder="Paste any text here — articles, notes, transcripts, essays…"
                style={{
                  width: '100%',
                  padding: '0.9rem 1rem',
                  borderRadius: '10px',
                  border: '1px solid #D5D2C8',
                  background: '#F4F1EA',
                  color: '#151E17',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                  fontSize: '0.88rem',
                  lineHeight: 1.6,
                  minHeight: '120px',
                }}
              />
              <div style={{ display: 'flex', gap: '0.65rem', marginTop: '0.95rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSummariseText}
                  disabled={loading || !textInput.trim()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem', padding: '0.6rem 1.25rem' }}
                >
                  <Sparkles size={15} /> {loading ? 'Analysing…' : 'Summarise & Analyse'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={handleExtractTopicsText}
                  disabled={loading || !textInput.trim()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem', padding: '0.6rem 1.15rem' }}
                >
                  <Search size={15} /> Extract Topics
                </button>
              </div>
            </>
          )}
          {activeTab === 'pdf' && (
            <>
              <FileDropZone accept=".pdf" label="Drop a PDF here" icon={<FileJson size={34} />} onChange={setSelectedFile} file={selectedFile} />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleParsePdf} disabled={loading || !selectedFile} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <FileJson size={15} /> {loading ? 'Parsing…' : 'Parse PDF'}
              </button>
            </>
          )}
          {activeTab === 'image' && (
            <>
              <FileDropZone accept="image/*" label="Drop an image (JPG, PNG, WEBP…)" icon={<ImageIcon size={34} />} onChange={setSelectedFile} file={selectedFile} />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleExtractImage} disabled={loading || !selectedFile} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <ImageIcon size={15} /> {loading ? 'Extracting…' : 'Extract Text (OCR)'}
              </button>
            </>
          )}
          {activeTab === 'web' && (
            <>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.45rem', color: '#151E17' }}>Website URL</label>
              <input
                type="url"
                value={urlInput}
                onChange={e => setUrlInput(e.target.value)}
                placeholder="https://example.com/article"
                style={{ width: '100%', padding: '0.8rem 0.95rem', borderRadius: '10px', border: '1px solid #D5D2C8', background: '#F4F1EA', color: '#151E17', fontSize: '0.88rem', marginBottom: '0.9rem' }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleScrapeUrl} disabled={loading || !urlInput.trim()} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Globe size={15} /> {loading ? 'Scraping…' : 'Scrape Website'}
              </button>
            </>
          )}
          {activeTab === 'stt' && (
            <>
              <FileDropZone accept="audio/*" label="Drop an audio file (MP3, WAV, M4A…)" icon={<Mic size={34} />} onChange={setSelectedFile} file={selectedFile} />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleSpeechToText} disabled={loading || !selectedFile} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Mic size={15} /> {loading ? 'Transcribing…' : 'Transcribe Audio'}
              </button>
            </>
          )}
          {activeTab === 'tts' && (
            <>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.45rem', color: '#151E17' }}>Text to convert to speech</label>
              <textarea
                value={textInput}
                onChange={e => setTextInput(e.target.value)}
                placeholder="Enter the text you want to hear…"
                rows={5}
                style={{ width: '100%', padding: '0.85rem 1rem', borderRadius: '10px', border: '1px solid #D5D2C8', background: '#F4F1EA', color: '#151E17', fontFamily: 'inherit', resize: 'vertical', fontSize: '0.88rem' }}
              />
              <div style={{ marginTop: '0.9rem' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleTextToSpeech} disabled={loading || !textInput.trim()} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Volume2 size={15} /> {loading ? 'Generating…' : 'Generate Audio'}
                </button>
              </div>
            </>
          )}
          {loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '1rem', color: '#265336' }}>
              <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
              <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Processing…</span>
            </div>
          )}
        </div>
      </div>

      {/* Results */}
      <AnalysisResultsPanel
        result={result} analysing={analysing} onAnalyse={handleAnalyse}
        noteTitle={noteTitle} setNoteTitle={setNoteTitle}
        onSaveNote={handleSaveNote} savingNote={savingNote}
      />

      {/* Saved sessions */}
      {savedNotes.length > 0 && (
        <div className="content-panel">
          <div className="content-panel-header">
            <h3 className="content-panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Bookmark size={17} color="#265336" /> Saved Sessions ({savedNotes.length})
            </h3>
          </div>
          <div className="content-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {savedNotes.map((note) => {
              const isOpen = expandedNote === note.id;
              return (
                <div key={note.id} style={{ border: '1px solid #D5D2C8', borderRadius: '10px', overflow: 'hidden', background: '#F4F1EA' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.8rem 1rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setExpandedNote(isOpen ? null : note.id)}
                      style={{ flex: 1, minWidth: '160px', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', padding: 0, font: 'inherit' }}
                    >
                      <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#151E17' }}>{note.title}</div>
                      <div style={{ fontSize: '0.75rem', color: '#717971', fontFamily: 'var(--font-mono)' }}>
                        {new Date(note.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                      </div>
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setExpandedNote(isOpen ? null : note.id)}
                      aria-expanded={isOpen}
                    >
                      {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ color: '#93000A', borderColor: '#FFDAD6' }}
                      onClick={() => handleDeleteNote(note.id)}
                    >
                      Delete
                    </button>
                  </div>
                  {isOpen && (
                    <div style={{ padding: '0 1rem 1rem', borderTop: '1px solid #D5D2C8', background: '#FFFFFF' }}>
                      {note.summary && (
                        <p style={{ fontSize: '0.85rem', lineHeight: 1.7, color: '#151E17', marginTop: '0.75rem' }}>{note.summary}</p>
                      )}
                      {note.key_topics && note.key_topics.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.5rem' }}>
                          {note.key_topics.map((t, i) => <TopicTag key={i} label={t} />)}
                        </div>
                      )}
                      {note.transcript && (
                        <div style={{ background: '#F4F1EA', border: '1px solid #D5D2C8', borderRadius: '8px', padding: '0.75rem', whiteSpace: 'pre-wrap', fontSize: '0.8rem', lineHeight: 1.65, color: '#151E17', maxHeight: '240px', overflowY: 'auto', marginTop: '0.75rem' }}>
                          {note.transcript}
                        </div>
                      )}
                      <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                          onClick={() => {
                            const content = `${note.summary ? `Summary:\n${note.summary}\n\n` : ''}${note.key_topics && note.key_topics.length ? `Key Topics:\n${note.key_topics.join(', ')}\n\n` : ''}Transcript:\n${note.transcript || ''}`;
                            const blob = new Blob([content], { type: 'text/plain' });
                            const a = document.createElement('a');
                            a.href = URL.createObjectURL(blob);
                            a.download = `${note.title}.txt`;
                            a.click();
                          }}
                        >
                          <Download size={14} /> Download Note
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
