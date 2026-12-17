import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Download, FileSpreadsheet, FileText, Highlighter, Image as ImageIcon, Mic,
  Plus, Save, Share2, Sparkles, Table, Trash2, Upload, Volume2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { extractImageText, speechToText, textToSpeech } from '../../lib/aiApi';
import { useSchool } from '../context/SchoolContext';
import {
  cohortsForView, exportTeachersRoomExcel, fullName, generateInsights,
  loadCohortStudents, must, parseTeachersRoomFile, supabase, uploadSchoolFile,
} from '../lib/api';
import type {
  Cohort, HighlightAnnotation, SpreadsheetSheetData, StagingMaterial, Student,
} from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

const HIGHLIGHT_COLORS = [
  { name: 'Yellow', hex: '#fef08a' },
  { name: 'Green', hex: '#bbf7d0' },
  { name: 'Blue', hex: '#bfdbfe' },
  { name: 'Coral', hex: '#fecdd3' },
];

function makeBlankSheet(name = 'Sheet 1'): SpreadsheetSheetData {
  return {
    name,
    rows: Array.from({ length: 6 }, () => Array.from({ length: 5 }, () => '')),
    highlightedRows: [],
  };
}

export default function TeachersRoom() {
  const { user } = useAuth();
  const { school, view, cohorts, assignments, isLeader } = useSchool();
  const toast = useToast();
  const [params] = useSearchParams();
  const textRef = useRef<HTMLTextAreaElement>(null);

  const roomName = view === 'coach' ? 'Coach’s Room' : 'Teacher’s Room';
  const myCohorts = useMemo(
    () => (isLeader ? cohorts : cohortsForView(view, assignments, cohorts, user?.id)),
    [isLeader, view, assignments, cohorts, user?.id],
  );

  const [drafts, setDrafts] = useState<StagingMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Active editor state
  const [title, setTitle] = useState('Untitled Study Material');
  const [sourceKind, setSourceKind] = useState<StagingMaterial['source_kind']>('text');
  const [originalFileName, setOriginalFileName] = useState<string | null>(null);
  const [cohortId, setCohortId] = useState<string>(params.get('cohort') ?? myCohorts[0]?.id ?? '');
  const [contentText, setContentText] = useState('');
  const [teacherNotes, setTeacherNotes] = useState('');
  const [highlights, setHighlights] = useState<HighlightAnnotation[]>([]);
  const [highlightQuote, setHighlightQuote] = useState('');
  const [highlightNote, setHighlightNote] = useState('');
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].hex);

  // Excel spreadsheet state
  const [sheets, setSheets] = useState<SpreadsheetSheetData[] | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);

  // AI Insights & TTS state
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiInsights, setAiInsights] = useState<string[]>([]);
  const [aiTopics, setAiTopics] = useState<string[]>([]);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [busyTool, setBusyTool] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);

  const loadDrafts = useCallback(async () => {
    if (!school || !user) return;
    setLoading(true);
    const data = (must(
      await supabase
        .from('sch_staging_materials')
        .select('*')
        .eq('school_id', school.id)
        .eq('owner_id', user.id)
        .order('updated_at', { ascending: false }),
    ) ?? []) as StagingMaterial[];
    setDrafts(data);
    setLoading(false);
  }, [school, user]);

  useEffect(() => { loadDrafts(); }, [loadDrafts]);

  const openDraft = (d: StagingMaterial) => {
    setActiveId(d.id);
    setTitle(d.title);
    setSourceKind(d.source_kind);
    setOriginalFileName(d.original_file_name);
    setCohortId(d.cohort_id ?? myCohorts[0]?.id ?? '');
    setContentText(d.content_text ?? '');
    setTeacherNotes(d.teacher_notes ?? '');
    setHighlights(d.highlights ?? []);
    setSheets(d.spreadsheet_data?.sheets ?? null);
    setActiveSheetIdx(0);
    setAiSummary(d.ai_summary);
    setAiInsights(d.ai_insights ?? []);
    setAiTopics(d.ai_topics ?? []);
    setTtsAudioUrl(null);
  };

  const startNewNote = () => {
    setActiveId(null);
    setTitle('New Study Material');
    setSourceKind('text');
    setOriginalFileName(null);
    setContentText('');
    setTeacherNotes('');
    setHighlights([]);
    setSheets(null);
    setAiSummary(null);
    setAiInsights([]);
    setAiTopics([]);
    setTtsAudioUrl(null);
  };

  const startNewSpreadsheet = () => {
    startNewNote();
    setTitle('New Class Spreadsheet');
    setSourceKind('excel');
    setSheets([makeBlankSheet('Sheet 1')]);
    setActiveSheetIdx(0);
  };

  // --- File Ingestion Handlers ---
  const handleDocumentOrExcelUpload = async (file: File | null) => {
    if (!file) return;
    setBusyTool('Parsing document…');
    try {
      const parsed = await parseTeachersRoomFile(file);
      setActiveId(null);
      setTitle(file.name.replace(/\.[^/.]+$/, ''));
      setOriginalFileName(file.name);
      setSourceKind(parsed.kind === 'word' ? 'word' : parsed.kind === 'excel' ? 'excel' : parsed.kind === 'pdf' ? 'pdf' : 'text');
      setContentText(parsed.text);
      setSheets(parsed.sheets ?? null);
      setActiveSheetIdx(0);
      setHighlights([]);
      toast.success(`Loaded ${file.name} into ${roomName}.`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyTool(null);
    }
  };

  const handleImageOcr = async (file: File | null) => {
    if (!file) return;
    setBusyTool('Running AI Vision OCR…');
    try {
      const res = await extractImageText(file);
      setActiveId(null);
      setTitle(`OCR Scan — ${file.name.replace(/\.[^/.]+$/, '')}`);
      setOriginalFileName(file.name);
      setSourceKind('image_ocr');
      setSheets(null);
      setContentText(res.extracted_text);
      toast.success('Text extracted from image via OCR.');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyTool(null);
    }
  };

  const handleAudioStt = async (file: File | null) => {
    if (!file) return;
    setBusyTool('Transcribing audio (SST)…');
    try {
      const res = await speechToText(file);
      setActiveId(null);
      setTitle(`Transcript — ${file.name.replace(/\.[^/.]+$/, '')}`);
      setOriginalFileName(file.name);
      setSourceKind('audio_stt');
      setSheets(null);
      setContentText(res.transcript);
      toast.success('Audio transcribed to editable text.');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyTool(null);
    }
  };

  // --- AI Insights & TTS ---
  const textForAi = useMemo(() => {
    if (sourceKind === 'excel' && sheets) {
      return sheets
        .map(sh => `${sh.name}:\n` + sh.rows.filter(r => r.some(Boolean)).map(r => r.join(' | ')).join('\n'))
        .join('\n\n');
    }
    return contentText;
  }, [sourceKind, sheets, contentText]);

  const runAiInsights = async () => {
    if (!textForAi.trim()) return toast.error('Add or upload some study material first.');
    setBusyTool('Generating AI insights…');
    try {
      const res = await generateInsights(textForAi);
      setAiSummary(res.summary);
      setAiInsights(res.insights ?? []);
      setAiTopics(res.key_topics ?? []);
      toast.success('AI insights ready.');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyTool(null);
    }
  };

  const runTextToSpeech = async () => {
    const speakSource = (contentText || aiSummary || '').trim();
    if (!speakSource) return toast.error('Enter or extract text first to generate speech audio.');
    setBusyTool('Generating audio (TTS)…');
    try {
      const url = await textToSpeech(speakSource.slice(0, 6000));
      setTtsAudioUrl(url);
      toast.success('Audio generated.');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyTool(null);
    }
  };

  // --- Highlighting ---
  const captureSelectedTextForHighlight = () => {
    const el = textRef.current;
    if (!el) return;
    const sel = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    if (sel) setHighlightQuote(sel);
  };

  const addHighlight = () => {
    if (!highlightQuote.trim()) {
      return toast.info('Select a phrase in your document (or type it below) to highlight it.');
    }
    setHighlights(prev => [
      ...prev,
      {
        id: crypto.randomUUID(),
        quote: highlightQuote.trim(),
        color: highlightColor,
        note: highlightNote.trim() || undefined,
      },
    ]);
    setHighlightQuote('');
    setHighlightNote('');
  };

  // --- Spreadsheet Grid Operations ---
  const currentSheet = sheets?.[activeSheetIdx] ?? null;

  const updateCell = (rIdx: number, cIdx: number, val: string) => {
    setSheets(prev => prev ? prev.map((sh, idx) => idx !== activeSheetIdx ? sh : {
      ...sh,
      rows: sh.rows.map((r, ri) => ri !== rIdx ? r : r.map((c, ci) => ci === cIdx ? val : c)),
    }) : prev);
  };

  const addSheetRow = () => {
    setSheets(prev => prev ? prev.map((sh, idx) => idx !== activeSheetIdx ? sh : {
      ...sh,
      rows: [...sh.rows, Array.from({ length: sh.rows[0]?.length || 5 }, () => '')],
    }) : prev);
  };

  const addSheetCol = () => {
    setSheets(prev => prev ? prev.map((sh, idx) => idx !== activeSheetIdx ? sh : {
      ...sh,
      rows: sh.rows.map(r => [...r, '']),
    }) : prev);
  };

  const toggleRowHighlight = (rIdx: number) => {
    setSheets(prev => prev ? prev.map((sh, idx) => {
      if (idx !== activeSheetIdx) return sh;
      const set = new Set(sh.highlightedRows ?? []);
      if (set.has(rIdx)) set.delete(rIdx); else set.add(rIdx);
      return { ...sh, highlightedRows: [...set] };
    }) : prev);
  };

  const downloadExcel = async () => {
    if (!school || !sheets) return;
    setBusyTool('Exporting .xlsx…');
    try {
      const res = await exportTeachersRoomExcel({
        school_id: school.id,
        title,
        sheets,
        teacher_notes: teacherNotes,
        save_to_storage: false,
      });
      const bytes = Uint8Array.from(atob(res.base64), c => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.file_name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyTool(null);
    }
  };

  // --- Save Draft in Staging ---
  const saveDraft = async (): Promise<string | null> => {
    if (!school || !user) return null;
    if (!title.trim()) {
      toast.error('Give your material a title.');
      return null;
    }
    setSaving(true);
    try {
      const payload = {
        school_id: school.id,
        owner_id: user.id,
        cohort_id: cohortId || null,
        title: title.trim(),
        source_kind: sourceKind,
        original_file_name: originalFileName,
        content_text: contentText,
        highlights,
        teacher_notes: teacherNotes,
        spreadsheet_data: sheets ? { sheets } : null,
        ai_summary: aiSummary,
        ai_insights: aiInsights,
        ai_topics: aiTopics,
        updated_at: new Date().toISOString(),
      };
      let savedId = activeId;
      if (activeId) {
        must(await supabase.from('sch_staging_materials').update(payload).eq('id', activeId));
      } else {
        const rows = must(await supabase.from('sch_staging_materials').insert(payload).select('id')) as { id: string }[];
        savedId = rows[0]?.id ?? null;
        setActiveId(savedId);
      }
      await loadDrafts();
      toast.success(`Saved draft in ${roomName}.`);
      return savedId;
    } catch (err) {
      toast.error(err);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const deleteDraft = async (id: string) => {
    if (!confirm('Delete this staged draft?')) return;
    try {
      must(await supabase.from('sch_staging_materials').delete().eq('id', id));
      if (activeId === id) startNewNote();
      await loadDrafts();
      toast.success('Draft deleted.');
    } catch (err) { toast.error(err); }
  };

  return (
    <div className="sch-page">
      <PageHeader
        icon={<Sparkles size={28} />}
        title={roomName}
        subtitle="Stage, scan, and edit study materials freely (PDF, Word, Excel spreadsheets, Image OCR, Speech-to-Text, TTS & AI Insights) before publishing to Resources."
        actions={
          <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
            <button className="sch-btn sch-btn-ghost" onClick={startNewNote}><Plus size={18} /> New document</button>
            <button className="sch-btn sch-btn-ghost" onClick={startNewSpreadsheet}><Table size={18} /> New spreadsheet</button>
            <button className="sch-btn sch-btn-ghost" onClick={saveDraft} disabled={saving}><Save size={18} /> {saving ? 'Saving…' : 'Save draft'}</button>
            <button className="sch-btn sch-btn-primary" onClick={() => setSharingOpen(true)}><Share2 size={18} /> Save &amp; share with students</button>
          </div>
        }
      />

      {/* Multi-Engine Ingestion Bar */}
      <section className="sch-card" style={{ padding: '.85rem 1rem' }}>
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <strong style={{ marginRight: '.35rem', fontSize: '.92rem' }}>Import &amp; AI Engines:</strong>
          <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
            <FileText size={16} /> PDF / Word (.docx) / Text
            <input type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={e => handleDocumentOrExcelUpload(e.target.files?.[0] ?? null)} />
          </label>
          <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
            <FileSpreadsheet size={16} /> Excel (.xlsx / .csv)
            <input type="file" accept=".xlsx,.csv,.tsv" hidden onChange={e => handleDocumentOrExcelUpload(e.target.files?.[0] ?? null)} />
          </label>
          <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
            <ImageIcon size={16} /> Image Scan (OCR)
            <input type="file" accept="image/*" hidden onChange={e => handleImageOcr(e.target.files?.[0] ?? null)} />
          </label>
          <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ cursor: 'pointer' }}>
            <Mic size={16} /> Speech to Text (SST)
            <input type="file" accept="audio/*,video/*" hidden onChange={e => handleAudioStt(e.target.files?.[0] ?? null)} />
          </label>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={runTextToSpeech}>
            <Volume2 size={16} /> Text to Speech (TTS)
          </button>
          <button type="button" className="sch-btn sch-btn-primary sch-btn-sm" onClick={runAiInsights}>
            <Sparkles size={16} /> Run AI Insights
          </button>
          {busyTool && <Badge tone="role">{busyTool}</Badge>}
        </div>
      </section>

      <div className="sch-home-columns">
        {/* Main Staging Editor */}
        <section className="sch-card">
          <div className="sch-grid-2">
            <Field label="Material Title">
              <input value={title} onChange={e => setTitle(e.target.value)} />
            </Field>
            <Field label="Target Class / Extra-Mural">
              <select value={cohortId} onChange={e => setCohortId(e.target.value)}>
                <option value="">— Select class —</option>
                {myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>

          {ttsAudioUrl && (
            <div className="sch-inset" style={{ marginBottom: '.85rem' }}>
              <strong style={{ display: 'block', marginBottom: '.35rem' }}><Volume2 size={16} /> Spoken Audio Preview (TTS)</strong>
              <audio controls src={ttsAudioUrl} style={{ width: '100%' }} />
            </div>
          )}

          {sourceKind === 'excel' && sheets && currentSheet ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem', marginBottom: '.65rem' }}>
                <div className="sch-tabs">
                  {sheets.map((sh, idx) => (
                    <button key={idx} type="button" className={idx === activeSheetIdx ? 'active' : ''} onClick={() => setActiveSheetIdx(idx)}>
                      {sh.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSheets(prev => [...(prev ?? []), makeBlankSheet(`Sheet ${(prev?.length ?? 0) + 1}`)]);
                      setActiveSheetIdx(sheets.length);
                    }}
                  >
                    + Sheet
                  </button>
                </div>
                <div style={{ display: 'flex', gap: '.4rem', flexWrap: 'wrap' }}>
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={addSheetRow}>+ Row</button>
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={addSheetCol}>+ Column</button>
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={downloadExcel}>
                    <Download size={15} /> Export .xlsx
                  </button>
                </div>
              </div>

              <div className="sch-excel-wrap">
                <table className="sch-excel-table">
                  <thead>
                    <tr>
                      <th style={{ width: '58px' }}>Row</th>
                      {(currentSheet.rows[0] ?? []).map((_, ci) => (
                        <th key={ci}>{String.fromCharCode(65 + (ci % 26))}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {currentSheet.rows.map((row, ri) => {
                      const isHi = (currentSheet.highlightedRows ?? []).includes(ri);
                      return (
                        <tr key={ri} style={isHi ? { backgroundColor: '#fef9c3' } : undefined}>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              title="Highlight row"
                              className="sch-icon-btn"
                              style={{ minWidth: '28px', minHeight: '28px' }}
                              onClick={() => toggleRowHighlight(ri)}
                            >
                              {ri + 1} {isHi ? '★' : ''}
                            </button>
                          </td>
                          {row.map((cell, ci) => (
                            <td key={ci}>
                              <input
                                value={cell}
                                onChange={e => updateCell(ri, ci, e.target.value)}
                                style={isHi ? { backgroundColor: '#fef9c3', fontWeight: 600 } : undefined}
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <>
              <Field
                label="Editable Material Content"
                hint="Select any passage in the box below and click “Highlight section” to call attention to key concepts."
              >
                <textarea
                  ref={textRef}
                  rows={14}
                  value={contentText}
                  onSelect={captureSelectedTextForHighlight}
                  onChange={e => setContentText(e.target.value)}
                  placeholder="Upload a PDF, Word doc, image scan, or audio file above — or write your study material directly here…"
                />
              </Field>

              {/* Section Highlighter */}
              <div className="sch-inset">
                <strong style={{ display: 'flex', alignItems: 'center', gap: '.4rem', marginBottom: '.5rem' }}>
                  <Highlighter size={17} /> Highlight Sections &amp; Study Callouts ({highlights.length})
                </strong>
                <div className="sch-grid-2">
                  <input
                    placeholder="Selected excerpt or key passage to highlight…"
                    value={highlightQuote}
                    onChange={e => setHighlightQuote(e.target.value)}
                  />
                  <input
                    placeholder="Teacher explanation / margin note (optional)…"
                    value={highlightNote}
                    onChange={e => setHighlightNote(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', marginTop: '.5rem', flexWrap: 'wrap' }}>
                  {HIGHLIGHT_COLORS.map(c => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setHighlightColor(c.hex)}
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        background: c.hex,
                        border: highlightColor === c.hex ? '2px solid #1f2933' : '1px solid #cbd5e1',
                        cursor: 'pointer',
                      }}
                      title={c.name}
                    />
                  ))}
                  <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={addHighlight}>
                    <Highlighter size={15} /> Add highlight
                  </button>
                </div>

                {highlights.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '.45rem', marginTop: '.75rem' }}>
                    {highlights.map(h => (
                      <div key={h.id} style={{ background: h.color, padding: '.55rem .75rem', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', gap: '.5rem', alignItems: 'flex-start' }}>
                        <div>
                          <strong>“{h.quote}”</strong>
                          {h.note && <div style={{ fontSize: '.86rem', marginTop: '.2rem' }}>Note: {h.note}</div>}
                        </div>
                        <button type="button" className="sch-icon-btn" onClick={() => setHighlights(prev => prev.filter(x => x.id !== h.id))}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          <div style={{ marginTop: '.85rem' }}>
            <Field label="Teacher Notes &amp; Study Instructions (included when shared with students)">
              <textarea
                rows={3}
                value={teacherNotes}
                onChange={e => setTeacherNotes(e.target.value)}
                placeholder="Add summary notes, exam tips, or instructions for your class…"
              />
            </Field>
          </div>
        </section>

        {/* Right Column: AI Insights + Saved Staging Drafts */}
        <div>
          <section className="sch-card" style={{ marginBottom: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.5rem' }}>
              <h2 className="sch-card-title" style={{ margin: 0 }}><Sparkles size={20} /> AI Insights</h2>
              <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={runAiInsights}>Analyse</button>
            </div>
            {!aiSummary && aiInsights.length === 0 ? (
              <p className="sch-muted">Click “Run AI Insights” to generate a summary, key topics, and teaching takeaways from your staged material.</p>
            ) : (
              <>
                {aiTopics.length > 0 && (
                  <div className="sch-chips" style={{ marginBottom: '.65rem' }}>
                    {aiTopics.map(t => <Badge key={t} tone="role">{t}</Badge>)}
                  </div>
                )}
                {aiSummary && (
                  <div className="sch-inset" style={{ marginTop: 0, marginBottom: '.65rem' }}>
                    <strong>Summary</strong>
                    <p style={{ margin: '.35rem 0 .5rem', fontSize: '.9rem' }}>{aiSummary}</p>
                    <button
                      type="button"
                      className="sch-btn sch-btn-ghost sch-btn-sm"
                      onClick={() => {
                        setTeacherNotes(prev => (prev ? `${prev}\n\nAI Summary:\n${aiSummary}` : `AI Summary:\n${aiSummary}`));
                        toast.success('AI summary added to Teacher Notes.');
                      }}
                    >
                      + Insert into Teacher Notes
                    </button>
                  </div>
                )}
                {aiInsights.map((ins, i) => (
                  <p key={i} style={{ fontSize: '.88rem', margin: '.35rem 0', paddingLeft: '.5rem', borderLeft: '3px solid var(--sch-accent)' }}>
                    {ins}
                  </p>
                ))}
              </>
            )}
          </section>

          <section className="sch-card">
            <h2 className="sch-card-title">Staged Drafts ({drafts.length})</h2>
            <p className="sch-muted" style={{ marginTop: '-.35rem', fontSize: '.85rem' }}>
              Private to you until shared with students.
            </p>
            {loading ? <Loading /> : drafts.length === 0 ? (
              <Empty title="No drafts saved yet" />
            ) : (
              <ul className="sch-list">
                {drafts.map(d => (
                  <li key={d.id} className="sch-list-row">
                    <button
                      type="button"
                      style={{ background: 'none', border: 0, textAlign: 'left', flex: 1, cursor: 'pointer', padding: 0 }}
                      onClick={() => openDraft(d)}
                    >
                      <strong style={{ color: d.id === activeId ? 'var(--sch-accent)' : undefined }}>{d.title}</strong>
                      <small className="sch-muted" style={{ display: 'block' }}>
                        {d.source_kind.toUpperCase()}{d.shared_resource_id ? ' · Shared ✓' : ' · Draft'}
                      </small>
                    </button>
                    <button type="button" className="sch-icon-btn sch-danger" onClick={() => deleteDraft(d.id)}>
                      <Trash2 size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {sharingOpen && school && user && (
        <ShareFromTeachersRoomModal
          schoolId={school.id}
          userId={user.id}
          cohorts={myCohorts}
          defaultCohortId={cohortId}
          title={title}
          sourceKind={sourceKind}
          contentText={contentText}
          highlights={highlights}
          teacherNotes={teacherNotes}
          sheets={sheets}
          onClose={() => setSharingOpen(false)}
          onShared={async (resourceId) => {
            setSharingOpen(false);
            const draftId = await saveDraft();
            if (draftId) {
              await supabase.from('sch_staging_materials').update({ shared_resource_id: resourceId }).eq('id', draftId);
              await loadDrafts();
            }
          }}
        />
      )}
    </div>
  );
}

function ShareFromTeachersRoomModal({
  schoolId,
  userId,
  cohorts,
  defaultCohortId,
  title,
  sourceKind,
  contentText,
  highlights,
  teacherNotes,
  sheets,
  onClose,
  onShared,
}: {
  schoolId: string;
  userId: string;
  cohorts: Cohort[];
  defaultCohortId: string;
  title: string;
  sourceKind: StagingMaterial['source_kind'];
  contentText: string;
  highlights: HighlightAnnotation[];
  teacherNotes: string;
  sheets: SpreadsheetSheetData[] | null;
  onClose: () => void;
  onShared: (resourceId: string) => void;
}) {
  const toast = useToast();
  const [targetCohortId, setTargetCohortId] = useState(defaultCohortId || cohorts[0]?.id || '');
  const [category, setCategory] = useState(sourceKind === 'excel' ? 'spreadsheet' : 'study_material');
  const [shareWholeClass, setShareWholeClass] = useState(true);
  const [students, setStudents] = useState<Student[]>([]);
  const [pickedStudents, setPickedStudents] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!targetCohortId) return;
    loadCohortStudents(targetCohortId).then(list => {
      setStudents(list);
      setPickedStudents(new Set(list.map(s => s.id)));
    });
  }, [targetCohortId]);

  const publish = async () => {
    if (!targetCohortId) return toast.error('Choose which class or extra-mural to share with.');
    if (!shareWholeClass && pickedStudents.size === 0) return toast.error('Choose at least one student.');
    setBusy(true);
    try {
      let filePath: string | null = null;
      let fileName: string | null = null;
      let bodySummary = teacherNotes.trim();

      if (sourceKind === 'excel' && sheets) {
        const exported = await exportTeachersRoomExcel({
          school_id: schoolId,
          title,
          sheets,
          teacher_notes: teacherNotes,
          save_to_storage: true,
        });
        filePath = exported.file_path;
        fileName = exported.file_name;
      } else {
        // Package edited study material + highlights + teacher notes as a clean downloadable Markdown/Text study pack
        const sections: string[] = [`# ${title}`];
        if (teacherNotes.trim()) {
          sections.push(`## Teacher Notes\n${teacherNotes.trim()}`);
        }
        if (highlights.length > 0) {
          sections.push(
            '## Highlighted Key Sections\n' +
              highlights.map(h => `- **"${h.quote}"**${h.note ? ` — _${h.note}_` : ''}`).join('\n'),
          );
        }
        if (contentText.trim()) {
          sections.push(`## Study Material\n${contentText.trim()}`);
        }
        const docText = sections.join('\n\n');
        const safeBase = title.trim().replace(/[^\w.-]+/g, '_') || 'study_material';
        const fileObj = new File([docText], `${safeBase}.md`, { type: 'text/markdown;charset=utf-8' });
        filePath = await uploadSchoolFile(schoolId, fileObj);
        fileName = fileObj.name;
        if (!bodySummary && highlights.length > 0) {
          bodySummary = `Includes ${highlights.length} highlighted key section(s).`;
        }
      }

      const inserted = must(await supabase.from('sch_resources').insert({
        school_id: schoolId,
        title: title.trim() || 'Study Material',
        body: bodySummary || null,
        category,
        file_path: filePath,
        file_name: fileName,
        audience: 'cohort',
        audience_cohort_id: targetCohortId,
        uploaded_by: userId,
      }).select('id')) as { id: string }[];

      const resourceId = inserted[0]?.id;
      if (resourceId && !shareWholeClass) {
        must(await supabase.from('sch_resource_shares').insert(
          [...pickedStudents].map(student_id => ({ resource_id: resourceId, student_id })),
        ));
      }

      toast.success('Published to Resources! Students can now access it.');
      onShared(resourceId);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Publish to Class Resources"
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={publish} disabled={busy}>
            <Upload size={18} /> {busy ? 'Publishing…' : 'Publish to Resources'}
          </button>
        </>
      )}
    >
      <div className="sch-grid-2">
        <Field label="Class / Extra-Mural">
          <select value={targetCohortId} onChange={e => setTargetCohortId(e.target.value)}>
            <option value="">— Select —</option>
            {cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Resource Category">
          <select value={category} onChange={e => setCategory(e.target.value)}>
            <option value="study_material">Study Material</option>
            <option value="notes">Notes</option>
            <option value="past_paper">Past Paper</option>
            <option value="spreadsheet">Spreadsheet</option>
          </select>
        </Field>
      </div>

      <div className="sch-inset">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>Who in this class can access it?</strong>
          <label className="sch-check-inline">
            <input type="checkbox" checked={shareWholeClass} onChange={e => setShareWholeClass(e.target.checked)} />
            <span>Entire class ({students.length})</span>
          </label>
        </div>
        {!shareWholeClass && (
          <div className="sch-pick-list" style={{ marginTop: '.5rem' }}>
            {students.map(s => (
              <label key={s.id} className={`sch-pick ${pickedStudents.has(s.id) ? 'active' : ''}`}>
                <input
                  type="checkbox"
                  checked={pickedStudents.has(s.id)}
                  onChange={() => setPickedStudents(prev => {
                    const next = new Set(prev);
                    if (next.has(s.id)) next.delete(s.id); else next.add(s.id);
                    return next;
                  })}
                />
                {fullName(s)}
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
