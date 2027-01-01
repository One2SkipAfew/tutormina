import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  saveSessionNote,
  updateSessionNote,
  getSessionNotes,
  deleteSessionNote,
  type AiSessionNote,
} from '../../lib/aiNotes';
import {
  summariseText,
  extractKeyTopics,
  generateInsights,
  parsePdf,
  extractFileText,
  extractImageText,
  scrapeUrl,
  speechToText,
  textToSpeech,
  type InsightsResponse,
} from '../../lib/aiApi';
import {
  buildExportFile,
  downloadExportedDocument,
  EXPORT_FORMAT_META,
  type EditableDocumentPayload,
  type ExportFormat,
} from '../../lib/documentExport';
import {
  FileText,
  Image as ImageIcon,
  Globe,
  Mic,
  Volume2,
  Sparkles,
  Search,
  FileJson,
  Lightbulb,
  BookOpen,
  Tag,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  Copy,
  Download,
  Bookmark,
  Edit3,
  Eye,
  RotateCcw,
  Plus,
  X,
  FolderPlus,
  Save,
} from 'lucide-react';
import { useModal, useToast } from '../../contexts/NotificationContext';
import { useAuth } from '../../contexts/AuthContext';
import { uploadFile } from '../../lib/sharedDrive';
import '../../styles/shared-drive.css';
import '../../styles/messaging.css';

type ToolTab = 'text' | 'pdf' | 'image' | 'web' | 'stt' | 'tts';

export interface ImportedAiResourceState {
  importResource?: {
    title: string;
    fileUrl?: string | null;
    mimeType?: string | null;
    downloadName?: string;
    extractedText?: string | null;
    summary?: string | null;
    insights?: string[] | null;
    keyTopics?: string[] | null;
  };
}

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
    description: 'Paste or write any text to edit, summarise, extract key points and export.',
  },
  {
    id: 'pdf',
    label: 'PDF & Doc Parser',
    icon: <FileJson size={20} />,
    iconBg: '#DBE1FF',
    iconColor: '#00174B',
    description: 'Upload a PDF, Word (.docx) or Slide deck to extract, edit and re-save.',
  },
  {
    id: 'image',
    label: 'Image OCR',
    icon: <ImageIcon size={20} />,
    iconBg: '#FFEDE6',
    iconColor: '#6B1A00',
    description: 'Upload a photo or scan to pull out and edit text — handwriting included.',
  },
  {
    id: 'web',
    label: 'Web Scraper',
    icon: <Globe size={20} />,
    iconBg: '#E2EFE6',
    iconColor: '#143520',
    description: 'Paste a URL to pull in an article or study page for editing and analysis.',
  },
  {
    id: 'stt',
    label: 'Speech to Text (SST)',
    icon: <Mic size={20} />,
    iconBg: '#FFDCC3',
    iconColor: '#2F1500',
    description: 'Upload an audio recording to transcribe, edit the transcript, and export.',
  },
  {
    id: 'tts',
    label: 'Text to Speech',
    icon: <Volume2 size={20} />,
    iconBg: '#DCF5DC',
    iconColor: '#0A3810',
    description: 'Turn any written or edited text into natural-sounding spoken audio.',
  },
];

interface AnalysisResult {
  extractedText: string | null;
  originalExtractedText: string | null;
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
  extractedText: null,
  originalExtractedText: null,
  summary: null,
  keyPoints: [],
  insights: [],
  keyTopics: [],
  audioUrl: null,
  sourceLabel: '',
});

const stripFileExt = (filename: string): string => filename.replace(/\.[^/.]+$/, '').trim();

const countWords = (text: string | null | undefined): number => {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
};

function copyText(text: string, onCopied?: () => void) {
  navigator.clipboard
    .writeText(text)
    .then(() => onCopied?.())
    .catch(() => {});
}

// ─── SectionCard ─────────────────────────────────────────────────────────────

function SectionCard({
  icon,
  title,
  accent,
  headerActions,
  children,
  defaultOpen = true,
}: {
  icon: React.ReactNode;
  title: string;
  accent: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ border: '1px solid #D5D2C8', borderRadius: '12px', overflow: 'hidden', marginBottom: '1rem' }}>
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          padding: '0.75rem 1.1rem',
          background: '#F4F1EA',
        }}
      >
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            textAlign: 'left',
            flex: 1,
            padding: 0,
            font: 'inherit',
          }}
        >
          <span style={{ color: accent, display: 'flex' }}>{icon}</span>
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#151E17' }}>{title}</span>
        </button>
        {headerActions && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            {headerActions}
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#454E46', display: 'flex', padding: '0.2rem' }}
        >
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
      {open && <div style={{ padding: '1rem 1.1rem', background: '#FFFFFF', borderTop: '1px solid #D5D2C8' }}>{children}</div>}
    </div>
  );
}

function TopicTag({ label, onRemove }: { label: string; onRemove?: () => void }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        padding: '0.28rem 0.72rem',
        borderRadius: '999px',
        background: '#E2EFE6',
        color: '#143520',
        fontSize: '0.76rem',
        fontWeight: 600,
        margin: '0.2rem',
        border: '1px solid #C3DEC9',
      }}
    >
      {label}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove topic ${label}`}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: '#143520',
            padding: 0,
            display: 'inline-flex',
            opacity: 0.75,
          }}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}

function LoadingSpinner({ label }: { label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem', padding: '2.25rem', color: '#265336' }}>
      <Loader2 size={36} style={{ animation: 'spin 1s linear infinite' }} />
      <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{label}</p>
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

// ─── Editable Analysis & Document Workspace Panel ────────────────────────────

interface AnalysisResultsPanelProps {
  result: AnalysisResult;
  onUpdateResult: (updater: (prev: AnalysisResult) => AnalysisResult) => void;
  analysing: boolean;
  onAnalyse: () => void;
  onSpeakText: (text: string) => void;
  speakingText: boolean;
  noteTitle: string;
  setNoteTitle: (t: string) => void;
  editingNoteId: string | null;
  onClearEditingNote: () => void;
  onSaveNote: (asNew?: boolean) => void;
  savingNote: boolean;
  onExportFormat: (format: ExportFormat, includeAiSections: boolean) => void;
  exportingFormat: ExportFormat | null;
  isProfessional: boolean;
  onSaveToResources: (format: ExportFormat, includeAiSections: boolean) => void;
  savingToResources: boolean;
  onCopied: (label: string) => void;
}

function AnalysisResultsPanel({
  result,
  onUpdateResult,
  analysing,
  onAnalyse,
  onSpeakText,
  speakingText,
  noteTitle,
  setNoteTitle,
  editingNoteId,
  onClearEditingNote,
  onSaveNote,
  savingNote,
  onExportFormat,
  exportingFormat,
  isProfessional,
  onSaveToResources,
  savingToResources,
  onCopied,
}: AnalysisResultsPanelProps) {
  const [contentMode, setContentMode] = useState<'edit' | 'preview'>('edit');
  const [editingSummary, setEditingSummary] = useState(false);
  const [editingKeyPoints, setEditingKeyPoints] = useState(false);
  const [editingInsights, setEditingInsights] = useState(false);
  const [newTopic, setNewTopic] = useState('');
  const [exportScope, setExportScope] = useState<'full' | 'content_only'>('full');
  const [resourceSaveFormat, setResourceSaveFormat] = useState<ExportFormat>('docx');

  const hasInsights = !!(
    result.summary ||
    result.insights.length ||
    result.keyPoints.length ||
    result.keyTopics.length
  );
  const hasContent = !!(result.extractedText !== null || result.audioUrl);
  if (!hasContent && !hasInsights) return null;

  const currentWordCount =
    result.extractedText !== null ? countWords(result.extractedText) : result.wordCount;
  const isModified =
    result.extractedText !== null &&
    result.originalExtractedText !== null &&
    result.extractedText !== result.originalExtractedText;

  const includeAiInExport = hasInsights ? exportScope === 'full' : false;

  const smallActionBtnStyle: React.CSSProperties = {
    background: '#FFFFFF',
    border: '1px solid #D5D2C8',
    borderRadius: '7px',
    padding: '0.26rem 0.6rem',
    cursor: 'pointer',
    color: '#265336',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem',
    fontSize: '0.76rem',
    fontWeight: 600,
  };

  return (
    <div style={{ borderRadius: '14px', overflow: 'hidden', border: '1px solid #D5D2C8', marginBottom: '1.5rem', background: '#FFFFFF' }}>
      {/* Header */}
      <div
        style={{
          background: '#1F3F28',
          padding: '1rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          rowGap: '0.5rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '8px',
              background: '#E75526',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Edit3 size={17} color="white" />
          </div>
          <div>
            <div style={{ color: 'white', fontWeight: 700, fontSize: '0.96rem', fontFamily: 'var(--font-display)' }}>
              AI Editor &amp; Analysis Workspace
            </div>
            {result.sourceLabel && (
              <div style={{ color: '#B9C9BD', fontSize: '0.75rem' }}>
                {result.sourceLabel}
                {isModified ? ' • Edited' : ' • Full edit rights enabled'}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {currentWordCount != null && (
            <span
              style={{
                background: '#202D24',
                color: '#F2F6F3',
                padding: '0.2rem 0.65rem',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
              }}
            >
              {currentWordCount.toLocaleString()} words
            </span>
          )}
          {result.pageCount != null && (
            <span
              style={{
                background: '#202D24',
                color: '#F2F6F3',
                padding: '0.2rem 0.65rem',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
              }}
            >
              {result.pageCount} pages
            </span>
          )}
          {isModified && (
            <span
              style={{
                background: '#E75526',
                color: '#FFFFFF',
                padding: '0.2rem 0.65rem',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 700,
              }}
            >
              Edited
            </span>
          )}
        </div>
      </div>

      <div style={{ padding: '1.25rem', background: '#FAF8F3' }}>
        {result.audioUrl && (
          <div
            style={{
              marginBottom: '1rem',
              padding: '0.85rem 1rem',
              background: '#FFFFFF',
              borderRadius: '10px',
              border: '1px solid #D5D2C8',
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#265336', marginBottom: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Volume2 size={15} /> Generated Spoken Audio
            </div>
            <audio controls src={result.audioUrl} style={{ width: '100%' }} />
          </div>
        )}

        {/* Editable Extracted / Parsed / Scanned / Transcribed Document */}
        {result.extractedText !== null && (
          <SectionCard
            icon={<Edit3 size={18} />}
            title="Parsed / Extracted Content (Editable)"
            accent="#265336"
            defaultOpen={true}
            headerActions={
              <>
                <div
                  style={{
                    display: 'inline-flex',
                    background: '#EBE8DF',
                    borderRadius: '7px',
                    padding: '2px',
                    border: '1px solid #D5D2C8',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setContentMode('edit')}
                    style={{
                      border: 'none',
                      borderRadius: '5px',
                      padding: '0.22rem 0.55rem',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: contentMode === 'edit' ? '#265336' : 'transparent',
                      color: contentMode === 'edit' ? '#FFFFFF' : '#454E46',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                    }}
                  >
                    <Edit3 size={12} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setContentMode('preview')}
                    style={{
                      border: 'none',
                      borderRadius: '5px',
                      padding: '0.22rem 0.55rem',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: contentMode === 'preview' ? '#265336' : 'transparent',
                      color: contentMode === 'preview' ? '#FFFFFF' : '#454E46',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                    }}
                  >
                    <Eye size={12} /> Read
                  </button>
                </div>

                {isModified && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateResult((prev) => ({
                        ...prev,
                        extractedText: prev.originalExtractedText,
                      }))
                    }
                    style={smallActionBtnStyle}
                    title="Restore original extracted text"
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => copyText(result.extractedText ?? '', () => onCopied('Content'))}
                  style={smallActionBtnStyle}
                >
                  <Copy size={12} /> Copy
                </button>
              </>
            }
          >
            {contentMode === 'edit' ? (
              <div>
                <textarea
                  value={result.extractedText}
                  onChange={(e) =>
                    onUpdateResult((prev) => ({
                      ...prev,
                      extractedText: e.target.value,
                    }))
                  }
                  placeholder="Edit your parsed PDF, OCR scan, speech transcript, or notes directly here…"
                  rows={12}
                  style={{
                    width: '100%',
                    padding: '0.9rem 1rem',
                    borderRadius: '8px',
                    border: '1.5px solid #265336',
                    background: '#FFFFFF',
                    color: '#151E17',
                    fontFamily: 'inherit',
                    fontSize: '0.88rem',
                    lineHeight: 1.7,
                    resize: 'vertical',
                    minHeight: '230px',
                  }}
                />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.6rem',
                    marginTop: '0.65rem',
                  }}
                >
                  <span style={{ fontSize: '0.76rem', color: '#454E46' }}>
                    You have full edit rights — revise any text before running AI analysis or saving as Word, PDF, or JPEG.
                  </span>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => onSpeakText(result.extractedText ?? '')}
                      disabled={speakingText || !(result.extractedText ?? '').trim()}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Volume2 size={14} /> {speakingText ? 'Generating audio…' : 'Listen (TTS)'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={onAnalyse}
                      disabled={analysing || !(result.extractedText ?? '').trim()}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Sparkles size={14} />{' '}
                      {analysing ? 'Analysing…' : hasInsights ? 'Re-analyse Edited Text' : 'Analyse with AI'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                style={{
                  background: '#F4F1EA',
                  border: '1px solid #D5D2C8',
                  borderRadius: '8px',
                  padding: '0.95rem 1.05rem',
                  whiteSpace: 'pre-wrap',
                  fontSize: '0.87rem',
                  lineHeight: 1.72,
                  color: '#151E17',
                  maxHeight: '420px',
                  overflowY: 'auto',
                }}
              >
                {result.extractedText || '(Empty document)'}
              </div>
            )}
          </SectionCard>
        )}

        {analysing && <LoadingSpinner label="Generating AI summary, insights & key topics…" />}

        {/* Editable AI Insights Sections */}
        {hasInsights && !analysing && (
          <>
            {/* Summary (Editable) */}
            {(result.summary !== null || editingSummary) && (
              <SectionCard
                icon={<BookOpen size={18} />}
                title="Summary"
                accent="#265336"
                headerActions={
                  <>
                    <button
                      type="button"
                      onClick={() => setEditingSummary((v) => !v)}
                      style={smallActionBtnStyle}
                    >
                      <Edit3 size={12} /> {editingSummary ? 'Done' : 'Edit'}
                    </button>
                    {result.summary && (
                      <button
                        type="button"
                        onClick={() => copyText(result.summary!, () => onCopied('Summary'))}
                        style={smallActionBtnStyle}
                      >
                        <Copy size={12} /> Copy
                      </button>
                    )}
                  </>
                }
              >
                {editingSummary ? (
                  <textarea
                    value={result.summary ?? ''}
                    onChange={(e) =>
                      onUpdateResult((prev) => ({ ...prev, summary: e.target.value }))
                    }
                    rows={5}
                    placeholder="Edit AI summary…"
                    style={{
                      width: '100%',
                      padding: '0.75rem 0.85rem',
                      borderRadius: '8px',
                      border: '1.5px solid #265336',
                      background: '#FFFFFF',
                      color: '#151E17',
                      fontFamily: 'inherit',
                      fontSize: '0.88rem',
                      lineHeight: 1.65,
                      resize: 'vertical',
                    }}
                  />
                ) : (
                  <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.75, color: '#151E17', whiteSpace: 'pre-wrap' }}>
                    {result.summary}
                  </p>
                )}
              </SectionCard>
            )}

            {/* Key Points (Editable) */}
            {result.keyPoints.length > 0 && (
              <SectionCard
                icon={<CheckCircle2 size={18} />}
                title="Key Points"
                accent="#1B6D24"
                headerActions={
                  <button
                    type="button"
                    onClick={() => setEditingKeyPoints((v) => !v)}
                    style={smallActionBtnStyle}
                  >
                    <Edit3 size={12} /> {editingKeyPoints ? 'Done' : 'Edit'}
                  </button>
                }
              >
                {editingKeyPoints ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {result.keyPoints.map((pt, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <input
                          type="text"
                          value={pt}
                          onChange={(e) =>
                            onUpdateResult((prev) => ({
                              ...prev,
                              keyPoints: prev.keyPoints.map((item, i) => (i === idx ? e.target.value : item)),
                            }))
                          }
                          style={{
                            flex: 1,
                            padding: '0.5rem 0.75rem',
                            borderRadius: '8px',
                            border: '1px solid #D5D2C8',
                            fontSize: '0.86rem',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateResult((prev) => ({
                              ...prev,
                              keyPoints: prev.keyPoints.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label="Remove key point"
                          style={{ background: 'none', border: 'none', color: '#93000A', cursor: 'pointer', padding: '0.25rem' }}
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateResult((prev) => ({
                          ...prev,
                          keyPoints: [...prev.keyPoints, ''],
                        }))
                      }
                      style={{ ...smallActionBtnStyle, alignSelf: 'flex-start', marginTop: '0.25rem' }}
                    >
                      <Plus size={13} /> Add Key Point
                    </button>
                  </div>
                ) : (
                  result.keyPoints.map((p, i) => (
                    <div key={i} style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', marginBottom: '0.45rem' }}>
                      <CheckCircle2 size={15} style={{ color: '#265336', marginTop: '3px', flexShrink: 0 }} />
                      <span style={{ fontSize: '0.87rem', lineHeight: 1.55, color: '#151E17' }}>{p}</span>
                    </div>
                  ))
                )}
              </SectionCard>
            )}

            {/* AI Insights (Editable) */}
            {result.insights.length > 0 && (
              <SectionCard
                icon={<Lightbulb size={18} />}
                title="AI Insights"
                accent="#C03B0E"
                headerActions={
                  <button
                    type="button"
                    onClick={() => setEditingInsights((v) => !v)}
                    style={smallActionBtnStyle}
                  >
                    <Edit3 size={12} /> {editingInsights ? 'Done' : 'Edit'}
                  </button>
                }
              >
                {editingInsights ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {result.insights.map((ins, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
                        <span
                          style={{
                            minWidth: 24,
                            height: 24,
                            borderRadius: '50%',
                            background: '#265336',
                            color: '#FFFFFF',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginTop: '0.4rem',
                          }}
                        >
                          {idx + 1}
                        </span>
                        <textarea
                          rows={2}
                          value={ins}
                          onChange={(e) =>
                            onUpdateResult((prev) => ({
                              ...prev,
                              insights: prev.insights.map((item, i) => (i === idx ? e.target.value : item)),
                            }))
                          }
                          style={{
                            flex: 1,
                            padding: '0.5rem 0.75rem',
                            borderRadius: '8px',
                            border: '1px solid #D5D2C8',
                            fontSize: '0.86rem',
                            fontFamily: 'inherit',
                            resize: 'vertical',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateResult((prev) => ({
                              ...prev,
                              insights: prev.insights.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label="Remove insight"
                          style={{ background: 'none', border: 'none', color: '#93000A', cursor: 'pointer', padding: '0.35rem' }}
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateResult((prev) => ({
                          ...prev,
                          insights: [...prev.insights, ''],
                        }))
                      }
                      style={{ ...smallActionBtnStyle, alignSelf: 'flex-start', marginTop: '0.25rem' }}
                    >
                      <Plus size={13} /> Add Insight
                    </button>
                  </div>
                ) : (
                  result.insights.map((ins, index) => {
                    const colors = ['#265336', '#C03B0E', '#3E6B4C', '#904D00', '#0053DB', '#1B6D24'];
                    const color = colors[index % colors.length];
                    return (
                      <div
                        key={index}
                        style={{
                          display: 'flex',
                          gap: '0.75rem',
                          alignItems: 'flex-start',
                          padding: '0.75rem',
                          borderRadius: '8px',
                          background: '#F4F1EA',
                          border: '1px solid #D5D2C8',
                          marginBottom: '0.5rem',
                        }}
                      >
                        <div
                          style={{
                            minWidth: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            background: color,
                            color: 'white',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                          }}
                        >
                          {index + 1}
                        </div>
                        <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.6, color: '#151E17' }}>{ins}</p>
                      </div>
                    );
                  })
                )}
              </SectionCard>
            )}

            {/* Key Topics (Editable tags) */}
            <SectionCard icon={<Tag size={18} />} title="Key Topics" accent="#265336" defaultOpen={true}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.5rem' }}>
                {result.keyTopics.map((t, i) => (
                  <TopicTag
                    key={`${t}-${i}`}
                    label={t}
                    onRemove={() =>
                      onUpdateResult((prev) => ({
                        ...prev,
                        keyTopics: prev.keyTopics.filter((_, idx) => idx !== i),
                      }))
                    }
                  />
                ))}
              </div>
              <div style={{ display: 'flex', gap: '0.45rem', maxWidth: '340px' }}>
                <input
                  type="text"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newTopic.trim()) {
                      e.preventDefault();
                      const val = newTopic.trim();
                      onUpdateResult((prev) => ({
                        ...prev,
                        keyTopics: prev.keyTopics.includes(val) ? prev.keyTopics : [...prev.keyTopics, val],
                      }));
                      setNewTopic('');
                    }
                  }}
                  placeholder="Add topic tag…"
                  style={{
                    flex: 1,
                    padding: '0.38rem 0.65rem',
                    borderRadius: '7px',
                    border: '1px solid #D5D2C8',
                    fontSize: '0.8rem',
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newTopic.trim()) return;
                    const val = newTopic.trim();
                    onUpdateResult((prev) => ({
                      ...prev,
                      keyTopics: prev.keyTopics.includes(val) ? prev.keyTopics : [...prev.keyTopics, val],
                    }));
                    setNewTopic('');
                  }}
                  style={smallActionBtnStyle}
                >
                  <Plus size={12} /> Add
                </button>
              </div>
            </SectionCard>
          </>
        )}

        {/* Save & Multi-Format Export Panel (Word .docx, PDF .pdf, JPEG .jpg + Platform Save) */}
        {(hasInsights || result.extractedText !== null) && (
          <div
            style={{
              marginTop: '1.1rem',
              padding: '1.1rem 1.2rem',
              background: '#E2EFE6',
              border: '1px solid #C3DEC9',
              borderRadius: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#143520', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Download size={16} /> Save &amp; Export Edited Document
              </div>
              {editingNoteId && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#6B1A00', background: '#FFEDE6', padding: '0.18rem 0.55rem', borderRadius: '999px' }}>
                    Editing Saved Note
                  </span>
                  <button
                    type="button"
                    onClick={onClearEditingNote}
                    style={{ background: 'none', border: 'none', color: '#143520', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Detach
                  </button>
                </div>
              )}
            </div>

            {/* Document Title + Export Scope */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#1F3F28', marginBottom: '0.3rem' }}>
                  Document / File Title
                </label>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Enter file title…"
                  style={{
                    width: '100%',
                    padding: '0.52rem 0.8rem',
                    borderRadius: '8px',
                    border: '1px solid #B5CBB9',
                    fontSize: '0.86rem',
                    background: '#FFFFFF',
                    color: '#151E17',
                  }}
                />
              </div>

              {hasInsights && result.extractedText !== null && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#1F3F28', marginBottom: '0.3rem' }}>
                    What to include in saved file
                  </label>
                  <select
                    value={exportScope}
                    onChange={(e) => setExportScope(e.target.value as 'full' | 'content_only')}
                    style={{
                      width: '100%',
                      padding: '0.52rem 0.8rem',
                      borderRadius: '8px',
                      border: '1px solid #B5CBB9',
                      fontSize: '0.85rem',
                      background: '#FFFFFF',
                      color: '#151E17',
                    }}
                  >
                    <option value="full">Edited Content + AI Summary &amp; Insights</option>
                    <option value="content_only">Edited Document / Transcript Only</option>
                  </select>
                </div>
              )}
            </div>

            {/* Format Download Buttons: Word (.docx), PDF (.pdf), JPEG (.jpg) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1F3F28', marginRight: '0.2rem' }}>
                Download file as:
              </span>
              {(['docx', 'pdf', 'jpeg'] as ExportFormat[]).map((fmt) => {
                const meta = EXPORT_FORMAT_META[fmt];
                const busy = exportingFormat === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onExportFormat(fmt, includeAiInExport)}
                    disabled={Boolean(exportingFormat)}
                    style={{
                      background: '#FFFFFF',
                      borderColor: '#265336',
                      color: '#143520',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.38rem',
                    }}
                  >
                    <Download size={14} /> {busy ? `Preparing ${meta.shortLabel}…` : `Save as ${meta.label}`}
                  </button>
                );
              })}
            </div>

            {/* Save inside Platform: Session Notes + My Resources (for Coaches/Tutors) */}
            <div
              style={{
                borderTop: '1px solid #C3DEC9',
                paddingTop: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onSaveNote(false)}
                  disabled={savingNote || !noteTitle.trim()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}
                >
                  <Save size={14} />
                  {savingNote
                    ? 'Saving…'
                    : editingNoteId
                      ? 'Update Session Note'
                      : 'Save to Session Notes'}
                </button>
                {editingNoteId && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onSaveNote(true)}
                    disabled={savingNote || !noteTitle.trim()}
                    style={{ background: '#FFFFFF' }}
                  >
                    Save as New Note
                  </button>
                )}
              </div>

              {isProfessional && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <select
                    aria-label="My Resources save format"
                    value={resourceSaveFormat}
                    onChange={(e) => setResourceSaveFormat(e.target.value as ExportFormat)}
                    style={{
                      padding: '0.4rem 0.65rem',
                      borderRadius: '8px',
                      border: '1px solid #B5CBB9',
                      background: '#FFFFFF',
                      fontSize: '0.8rem',
                      color: '#151E17',
                      fontWeight: 600,
                    }}
                  >
                    <option value="docx">Word (.docx)</option>
                    <option value="pdf">PDF (.pdf)</option>
                    <option value="jpeg">JPEG (.jpg)</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onSaveToResources(resourceSaveFormat, includeAiInExport)}
                    disabled={savingToResources || !noteTitle.trim()}
                    style={{
                      background: '#FFFFFF',
                      borderColor: '#265336',
                      color: '#143520',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.38rem',
                    }}
                  >
                    <FolderPlus size={14} />
                    {savingToResources ? 'Saving to Resources…' : 'Save to My Resources'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── File drop zone ───────────────────────────────────────────────────────────

function FileDropZone({
  accept,
  label,
  icon,
  onChange,
  file,
}: {
  accept: string;
  label: string;
  icon: React.ReactNode;
  onChange: (f: File | null) => void;
  file: File | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files[0];
        if (f) onChange(f);
      }}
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
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        style={{ display: 'none' }}
        onChange={(e) => onChange(e.target.files?.[0] || null)}
      />
      <div style={{ color: '#265336', marginBottom: '0.5rem', display: 'flex', justifyContent: 'center' }}>{icon}</div>
      {file ? (
        <>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#151E17', marginBottom: '0.25rem' }}>{file.name}</div>
          <div style={{ fontSize: '0.78rem', color: '#454E46' }}>
            {(file.size / 1024).toFixed(1)} KB · Click to change
          </div>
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
  const location = useLocation();
  const navigate = useNavigate();
  const importedResource = (location.state as ImportedAiResourceState | null)?.importResource;

  const isProfessional = profile?.role === 'tutor' || profile?.role === 'coach';

  const [activeTab, setActiveTab] = useState<ToolTab>('text');
  const [textInput, setTextInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [result, setResult] = useState<AnalysisResult>(() => {
    if (importedResource) {
      const initialText = importedResource.extractedText ?? null;
      return {
        ...emptyResult(),
        extractedText: initialText,
        originalExtractedText: initialText,
        summary: importedResource.summary ?? null,
        insights: importedResource.insights ?? [],
        keyTopics: importedResource.keyTopics ?? [],
        sourceLabel: `Resource: ${importedResource.title}`,
      };
    }
    return emptyResult();
  });

  const [loading, setLoading] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [speakingText, setSpeakingText] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [savingToResources, setSavingToResources] = useState(false);

  const [savedNotes, setSavedNotes] = useState<AiSessionNote[]>([]);
  const [noteTitle, setNoteTitle] = useState(() => importedResource?.title ?? '');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [expandedNote, setExpandedNote] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultsAnchorRef = useRef<HTMLDivElement>(null);
  const importedHandledRef = useRef(false);
  const { showModal } = useModal();
  const { showToast } = useToast();

  const loadNotes = useCallback(() => {
    getSessionNotes().then(setSavedNotes).catch(() => {});
  }, []);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 120)}px`;
  }, [textInput]);

  const handleError = useCallback(
    (err: unknown, context: string) =>
      showModal({
        type: 'error',
        title: `${context} Failed`,
        message: err instanceof Error ? err.message : `Failed to ${context.toLowerCase()}`,
        buttons: [{ label: 'Dismiss', variant: 'primary', onClick: 'dismiss' }],
      }),
    [showModal]
  );

  // If navigated here from My Resources or SharedDrive ("Open & Edit in AI Insights"), extract its
  // full editable text automatically when not already attached.
  useEffect(() => {
    if (!importedResource || importedHandledRef.current) return;
    importedHandledRef.current = true;

    const { fileUrl, title, downloadName, mimeType, extractedText } = importedResource;
    // Clear navigation state so refreshing doesn't re-trigger
    navigate(location.pathname, { replace: true, state: null });

    if (extractedText || !fileUrl) {
      setTimeout(() => resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(fileUrl);
        if (!res.ok) throw new Error('Could not download resource file for parsing.');
        const blob = await res.blob();
        const fileObj = new File(
          [blob],
          downloadName || title || 'resource',
          { type: mimeType || blob.type || 'application/octet-stream' }
        );
        const parsed = await extractFileText(fileObj);
        if (!cancelled) {
          setResult((prev) => ({
            ...prev,
            extractedText: parsed.text,
            originalExtractedText: parsed.text,
            wordCount: parsed.word_count,
            sourceLabel: `Resource: ${title}`,
          }));
          setTimeout(() => resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
        }
      } catch (err) {
        if (!cancelled) handleError(err, 'Resource Extraction');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [importedResource, location.pathname, navigate, handleError]);

  const clearResults = () => {
    setResult(emptyResult());
    setEditingNoteId(null);
  };

  const handleTabChange = (tab: ToolTab) => {
    setActiveTab(tab);
    clearResults();
    setSelectedFile(null);
    setTextInput('');
    setUrlInput('');
    setNoteTitle('');
  };

  const handleAnalyse = async () => {
    const textToAnalyse = result.extractedText ?? textInput;
    if (!textToAnalyse?.trim()) return;
    setAnalysing(true);
    try {
      const [sum, data]: [Awaited<ReturnType<typeof summariseText>>, InsightsResponse] = await Promise.all([
        summariseText(textToAnalyse),
        generateInsights(textToAnalyse),
      ]);
      setResult((prev) => ({
        ...prev,
        extractedText: prev.extractedText ?? textToAnalyse,
        originalExtractedText: prev.originalExtractedText ?? textToAnalyse,
        summary: data.summary || sum.summary || null,
        keyPoints: sum.key_points || [],
        insights: data.insights || [],
        keyTopics: data.key_topics || [],
      }));
    } catch (err) {
      handleError(err, 'Analysis');
    } finally {
      setAnalysing(false);
    }
  };

  const handleSummariseText = async () => {
    if (!textInput.trim()) return;
    setLoading(true);
    clearResults();
    try {
      const [sum, ins] = await Promise.all([summariseText(textInput), generateInsights(textInput)]);
      setResult({
        ...emptyResult(),
        extractedText: textInput,
        originalExtractedText: textInput,
        summary: ins.summary || sum.summary,
        keyPoints: sum.key_points || [],
        insights: ins.insights || [],
        keyTopics: ins.key_topics || [],
        sourceLabel: 'Text input — summarised',
      });
      if (!noteTitle.trim()) setNoteTitle('AI Text Analysis');
    } catch (err) {
      handleError(err, 'Summarisation');
    } finally {
      setLoading(false);
    }
  };

  const handleExtractTopicsText = async () => {
    if (!textInput.trim()) return;
    setLoading(true);
    clearResults();
    try {
      const [top, ins] = await Promise.all([extractKeyTopics(textInput), generateInsights(textInput)]);
      setResult({
        ...emptyResult(),
        extractedText: textInput,
        originalExtractedText: textInput,
        summary: ins.summary || null,
        insights: ins.insights || [],
        keyTopics: [...new Set([...top.key_topics, ...ins.key_topics])],
        sourceLabel: 'Text input — topic extraction',
      });
      if (!noteTitle.trim()) setNoteTitle('AI Topic Analysis');
    } catch (err) {
      handleError(err, 'Topic extraction');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenTextInEditor = () => {
    if (!textInput.trim()) return;
    setResult({
      ...emptyResult(),
      extractedText: textInput,
      originalExtractedText: textInput,
      sourceLabel: 'Text editor draft',
    });
    if (!noteTitle.trim()) setNoteTitle('Edited Document');
  };

  const handleParseDocument = async () => {
    if (!selectedFile) return;
    setLoading(true);
    clearResults();
    try {
      const isPdfFile =
        selectedFile.name.toLowerCase().endsWith('.pdf') || selectedFile.type.toLowerCase().includes('pdf');
      if (isPdfFile) {
        const res = await parsePdf(selectedFile);
        setResult({
          ...emptyResult(),
          extractedText: res.text,
          originalExtractedText: res.text,
          wordCount: res.word_count,
          pageCount: res.page_count,
          sourceLabel: `PDF: ${selectedFile.name}`,
        });
      } else {
        const res = await extractFileText(selectedFile);
        setResult({
          ...emptyResult(),
          extractedText: res.text,
          originalExtractedText: res.text,
          wordCount: res.word_count,
          sourceLabel: `Document: ${selectedFile.name}`,
        });
      }
      setNoteTitle(stripFileExt(selectedFile.name));
    } catch (err) {
      handleError(err, 'Document Parsing');
    } finally {
      setLoading(false);
    }
  };

  const handleExtractImage = async () => {
    if (!selectedFile) return;
    setLoading(true);
    clearResults();
    try {
      const res = await extractImageText(selectedFile);
      setResult({
        ...emptyResult(),
        extractedText: res.extracted_text,
        originalExtractedText: res.extracted_text,
        sourceLabel: `Image OCR: ${selectedFile.name}`,
      });
      setNoteTitle(stripFileExt(selectedFile.name));
    } catch (err) {
      handleError(err, 'Image OCR');
    } finally {
      setLoading(false);
    }
  };

  const handleScrapeUrl = async () => {
    if (!urlInput.trim()) return;
    setLoading(true);
    clearResults();
    try {
      const res = await scrapeUrl(urlInput, false);
      setResult({
        ...emptyResult(),
        extractedText: res.text,
        originalExtractedText: res.text,
        wordCount: res.word_count,
        sourceLabel: `Web: ${res.title || urlInput}`,
      });
      setNoteTitle((res.title || 'Web Article').trim());
    } catch (err) {
      handleError(err, 'Web Scraping');
    } finally {
      setLoading(false);
    }
  };

  const handleSpeechToText = async () => {
    if (!selectedFile) return;
    setLoading(true);
    clearResults();
    try {
      const res = await speechToText(selectedFile);
      setResult({
        ...emptyResult(),
        extractedText: res.transcript,
        originalExtractedText: res.transcript,
        transcribedVia: res.method,
        wordCount: countWords(res.transcript),
        sourceLabel: `Audio SST: ${selectedFile.name}`,
      });
      setNoteTitle(`${stripFileExt(selectedFile.name)} — Transcript`);
    } catch (err) {
      handleError(err, 'Transcription');
    } finally {
      setLoading(false);
    }
  };

  const handleTextToSpeech = async (overrideText?: string) => {
    const targetText = (overrideText ?? textInput).trim();
    if (!targetText) return;
    const isFromWorkspace = overrideText !== undefined;
    if (isFromWorkspace) setSpeakingText(true);
    else {
      setLoading(true);
      clearResults();
    }
    try {
      const url = await textToSpeech(targetText);
      if (isFromWorkspace) {
        setResult((prev) => ({ ...prev, audioUrl: url }));
      } else {
        setResult({
          ...emptyResult(),
          extractedText: targetText,
          originalExtractedText: targetText,
          audioUrl: url,
          sourceLabel: 'Text-to-speech audio & script',
        });
        if (!noteTitle.trim()) setNoteTitle('Spoken Audio Script');
      }
    } catch (err) {
      handleError(err, 'Audio generation');
    } finally {
      if (isFromWorkspace) setSpeakingText(false);
      else setLoading(false);
    }
  };

  const buildPayloadFromWorkspace = (includeAiSections: boolean, fallbackTitle?: string): EditableDocumentPayload => ({
    title: noteTitle.trim() || fallbackTitle || stripFileExt(selectedFile?.name || '') || 'TutorMina AI Document',
    sourceLabel: result.sourceLabel || undefined,
    summary: result.summary,
    keyPoints: result.keyPoints,
    insights: result.insights,
    keyTopics: result.keyTopics,
    content: result.extractedText ?? (textInput || null),
    includeAiSections,
  });

  const handleExportFormat = async (format: ExportFormat, includeAiSections: boolean) => {
    setExportingFormat(format);
    try {
      const payload = buildPayloadFromWorkspace(includeAiSections);
      await downloadExportedDocument(payload, format);
      showToast('success', `Saved "${payload.title}" as ${EXPORT_FORMAT_META[format].label}.`);
    } catch (err) {
      handleError(err, `Exporting ${EXPORT_FORMAT_META[format].shortLabel}`);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportSavedNote = async (note: AiSessionNote, format: ExportFormat) => {
    try {
      await downloadExportedDocument(
        {
          title: note.title,
          sourceLabel: 'Saved AI Session Note',
          summary: note.summary,
          insights: note.insights ?? [],
          keyTopics: note.key_topics ?? [],
          content: note.transcript,
          includeAiSections: true,
        },
        format
      );
      showToast('success', `Saved "${note.title}" as ${EXPORT_FORMAT_META[format].label}.`);
    } catch (err) {
      handleError(err, `Exporting ${EXPORT_FORMAT_META[format].shortLabel}`);
    }
  };

  const handleSaveToResources = async (format: ExportFormat, includeAiSections: boolean) => {
    if (!noteTitle.trim()) return;
    setSavingToResources(true);
    try {
      const payload = buildPayloadFromWorkspace(includeAiSections);
      const file = await buildExportFile(payload, format);
      await uploadFile(file, {
        title: noteTitle.trim(),
        description: result.summary
          ? result.summary.slice(0, 240)
          : `Edited AI Insights export (${EXPORT_FORMAT_META[format].label})`,
        file_type: format === 'jpeg' ? 'other' : 'document',
        visibility: 'private',
      });
      showToast(
        'success',
        `Saved "${noteTitle.trim()}${EXPORT_FORMAT_META[format].ext}" to My Resources as a Draft.`
      );
    } catch (err) {
      handleError(err, 'Saving to My Resources');
    } finally {
      setSavingToResources(false);
    }
  };

  const handleSaveNote = async (forceNew = false) => {
    if (!noteTitle.trim()) return;
    setSavingNote(true);
    try {
      const cleanTitle = noteTitle.trim();
      const transcriptBody = result.extractedText ?? (textInput || '');
      const cleanInsights = result.insights.map((i) => i.trim()).filter(Boolean);
      const cleanTopics = result.keyTopics.map((t) => t.trim()).filter(Boolean);

      if (editingNoteId && !forceNew) {
        await updateSessionNote(editingNoteId, {
          title: cleanTitle,
          transcript: transcriptBody,
          summary: result.summary ?? null,
          insights: cleanInsights,
          key_topics: cleanTopics,
        });
        loadNotes();
        showToast('success', `Updated session note "${cleanTitle}".`);
      } else {
        const created = await saveSessionNote({
          title: cleanTitle,
          transcript: transcriptBody,
          summary: result.summary ?? undefined,
          insights: cleanInsights,
          key_topics: cleanTopics,
        });
        setEditingNoteId(created.id);
        loadNotes();
        showToast(
          'success',
          `Saved "${cleanTitle}" to your Session Notes (available in Learning Zone & SharedDrive).`
        );
      }
    } catch (err) {
      handleError(err, 'Saving note');
    } finally {
      setSavingNote(false);
    }
  };

  const handleLoadSavedNoteIntoEditor = (note: AiSessionNote) => {
    setNoteTitle(note.title);
    setEditingNoteId(note.id);
    setResult({
      ...emptyResult(),
      extractedText: note.transcript ?? '',
      originalExtractedText: note.transcript ?? '',
      summary: note.summary ?? null,
      insights: note.insights ?? [],
      keyTopics: note.key_topics ?? [],
      sourceLabel: `Saved Note: ${note.title}`,
      wordCount: countWords(note.transcript),
    });
    setTimeout(() => {
      resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await deleteSessionNote(id);
      setSavedNotes((prev) => prev.filter((n) => n.id !== id));
      if (editingNoteId === id) setEditingNoteId(null);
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
          Parse PDFs &amp; Word docs, scan handwriting with OCR, or transcribe audio via SST — edit everything freely and save in Word, PDF, or JPEG format.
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
              Powered by TutorMina AI — Parse, Edit &amp; Export
            </div>
            <div style={{ fontSize: '0.84rem', color: '#B9C9BD', lineHeight: 1.5, marginBottom: '0.9rem' }}>
              Parse PDFs &amp; Office documents, extract handwritten notes with OCR, scrape web articles, transcribe audio via SST, edit every section, and export to Word (.docx), PDF (.pdf), or JPEG (.jpg).
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              {['Editable Output', 'Word (.docx)', 'PDF (.pdf)', 'JPEG (.jpg)', 'Summary & Insights'].map((l) => (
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
      <div role="tablist" aria-label="AI tools" className="ai-tools-grid" style={{ marginBottom: '1.25rem' }}>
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
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Paste or type any text here — articles, notes, transcripts, essays…"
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
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={handleOpenTextInEditor}
                  disabled={loading || !textInput.trim()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem', padding: '0.6rem 1.15rem' }}
                >
                  <Edit3 size={15} /> Edit &amp; Export (Word / PDF / JPEG)
                </button>
              </div>
            </>
          )}
          {activeTab === 'pdf' && (
            <>
              <FileDropZone
                accept=".pdf,.docx,.pptx,.txt,.md,.csv"
                label="Drop a PDF, Word (.docx), PowerPoint (.pptx), or text file here"
                icon={<FileJson size={34} />}
                onChange={setSelectedFile}
                file={selectedFile}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleParseDocument}
                disabled={loading || !selectedFile}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <FileJson size={15} /> {loading ? 'Parsing…' : 'Parse & Open in Editor'}
              </button>
            </>
          )}
          {activeTab === 'image' && (
            <>
              <FileDropZone
                accept="image/*"
                label="Drop an image or page scan (JPG, PNG, WEBP…)"
                icon={<ImageIcon size={34} />}
                onChange={setSelectedFile}
                file={selectedFile}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleExtractImage}
                disabled={loading || !selectedFile}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <ImageIcon size={15} /> {loading ? 'Scanning…' : 'Scan & Edit Text (OCR)'}
              </button>
            </>
          )}
          {activeTab === 'web' && (
            <>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.45rem', color: '#151E17' }}>
                Website URL
              </label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/article"
                style={{
                  width: '100%',
                  padding: '0.8rem 0.95rem',
                  borderRadius: '10px',
                  border: '1px solid #D5D2C8',
                  background: '#F4F1EA',
                  color: '#151E17',
                  fontSize: '0.88rem',
                  marginBottom: '0.9rem',
                }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleScrapeUrl}
                disabled={loading || !urlInput.trim()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <Globe size={15} /> {loading ? 'Scraping…' : 'Scrape & Edit Content'}
              </button>
            </>
          )}
          {activeTab === 'stt' && (
            <>
              <FileDropZone
                accept="audio/*"
                label="Drop an audio file (MP3, WAV, M4A, WEBM…)"
                icon={<Mic size={34} />}
                onChange={setSelectedFile}
                file={selectedFile}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleSpeechToText}
                disabled={loading || !selectedFile}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <Mic size={15} /> {loading ? 'Transcribing…' : 'Transcribe & Edit (SST)'}
              </button>
            </>
          )}
          {activeTab === 'tts' && (
            <>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.45rem', color: '#151E17' }}>
                Text to convert to speech
              </label>
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Enter the text you want to hear (you can also edit and export the script below)…"
                rows={5}
                style={{
                  width: '100%',
                  padding: '0.85rem 1rem',
                  borderRadius: '10px',
                  border: '1px solid #D5D2C8',
                  background: '#F4F1EA',
                  color: '#151E17',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                  fontSize: '0.88rem',
                }}
              />
              <div style={{ marginTop: '0.9rem' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleTextToSpeech()}
                  disabled={loading || !textInput.trim()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
                >
                  <Volume2 size={15} /> {loading ? 'Generating…' : 'Generate Audio'}
                </button>
              </div>
            </>
          )}
          {loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '1rem', color: '#265336' }}>
              <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
              <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Processing with TutorMina AI…</span>
            </div>
          )}
        </div>
      </div>

      {/* Results & Editor Workspace */}
      <div ref={resultsAnchorRef}>
        <AnalysisResultsPanel
          result={result}
          onUpdateResult={setResult}
          analysing={analysing}
          onAnalyse={handleAnalyse}
          onSpeakText={(txt) => handleTextToSpeech(txt)}
          speakingText={speakingText}
          noteTitle={noteTitle}
          setNoteTitle={setNoteTitle}
          editingNoteId={editingNoteId}
          onClearEditingNote={() => setEditingNoteId(null)}
          onSaveNote={handleSaveNote}
          savingNote={savingNote}
          onExportFormat={handleExportFormat}
          exportingFormat={exportingFormat}
          isProfessional={isProfessional}
          onSaveToResources={handleSaveToResources}
          savingToResources={savingToResources}
          onCopied={(label) => showToast('success', `${label} copied to clipboard.`)}
        />
      </div>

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
                <div
                  key={note.id}
                  style={{ border: '1px solid #D5D2C8', borderRadius: '10px', overflow: 'hidden', background: '#F4F1EA' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.8rem 1rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setExpandedNote(isOpen ? null : note.id)}
                      style={{
                        flex: 1,
                        minWidth: '160px',
                        background: 'none',
                        border: 'none',
                        textAlign: 'left',
                        cursor: 'pointer',
                        padding: 0,
                        font: 'inherit',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: '0.9rem', color: '#151E17' }}>{note.title}</div>
                      <div style={{ fontSize: '0.75rem', color: '#717971', fontFamily: 'var(--font-mono)' }}>
                        {new Date(note.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                      </div>
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleLoadSavedNoteIntoEditor(note)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', background: '#FFFFFF' }}
                    >
                      <Edit3 size={13} /> Edit &amp; Export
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
                        <p style={{ fontSize: '0.85rem', lineHeight: 1.7, color: '#151E17', marginTop: '0.75rem' }}>
                          {note.summary}
                        </p>
                      )}
                      {note.key_topics && note.key_topics.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.5rem' }}>
                          {note.key_topics.map((t, i) => (
                            <TopicTag key={i} label={t} />
                          ))}
                        </div>
                      )}
                      {note.transcript && (
                        <div
                          style={{
                            background: '#F4F1EA',
                            border: '1px solid #D5D2C8',
                            borderRadius: '8px',
                            padding: '0.75rem',
                            whiteSpace: 'pre-wrap',
                            fontSize: '0.8rem',
                            lineHeight: 1.65,
                            color: '#151E17',
                            maxHeight: '240px',
                            overflowY: 'auto',
                            marginTop: '0.75rem',
                          }}
                        >
                          {note.transcript}
                        </div>
                      )}
                      <div style={{ marginTop: '0.8rem', display: 'flex', justifyContent: 'flex-end', gap: '0.45rem', flexWrap: 'wrap' }}>
                        {(['docx', 'pdf', 'jpeg'] as ExportFormat[]).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                            onClick={() => handleExportSavedNote(note, fmt)}
                          >
                            <Download size={13} /> {EXPORT_FORMAT_META[fmt].label}
                          </button>
                        ))}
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
