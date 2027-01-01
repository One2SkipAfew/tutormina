import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SharedFile } from '../../types/lms';
import { formatFileSize } from '../../types/lms';
import { buildDownloadName, downloadFile, saveFileAiAnalysis } from '../../lib/sharedDrive';
import { summariseFile, generateInsights } from '../../lib/aiApi';
import {
  downloadExportedDocument,
  EXPORT_FORMAT_META,
  type ExportFormat,
} from '../../lib/documentExport';
import { useToast } from '../../contexts/NotificationContext';
import {
  X,
  Download,
  Sparkles,
  Search,
  FileText,
  Film,
  Edit3,
  Edit2,
  Trash2,
  Book,
  BookOpen,
  Mic,
  Paperclip,
  Loader,
  Play,
  Pause,
  Volume2,
  VolumeX,
  CheckCircle2,
  List,
  Save,
} from 'lucide-react';

export type ResourceViewerTab = 'content' | 'ai' | 'transcript';

interface ResourceViewerModalProps {
  file: SharedFile;
  initialTab?: ResourceViewerTab;
  onClose: () => void;
  onFileUpdated?: (updatedFile: SharedFile) => void;
  onEditMetadata?: (file: SharedFile) => void;
  onDeleteFile?: (fileId: string) => void;
}

const getIconForFileType = (type: string, size = 20) => {
  switch (type) {
    case 'document': return <FileText size={size} />;
    case 'video': return <Film size={size} />;
    case 'past_paper': return <Edit3 size={size} />;
    case 'notes': return <Book size={size} />;
    case 'course_material': return <BookOpen size={size} />;
    case 'recording': return <Mic size={size} />;
    default: return <Paperclip size={size} />;
  }
};

export default function ResourceViewerModal({
  file,
  initialTab = 'content',
  onClose,
  onFileUpdated,
  onEditMetadata,
  onDeleteFile,
}: ResourceViewerModalProps) {
  const navigate = useNavigate();
  const [currentFile, setCurrentFile] = useState<SharedFile>(file);
  const [activeTab, setActiveTab] = useState<ResourceViewerTab>(initialTab);
  const [summarising, setSummarising] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState(file.ai_summary ?? '');
  const [savingSummaryEdit, setSavingSummaryEdit] = useState(false);
  const [extractedFullText, setExtractedFullText] = useState<string | null>(null);
  const { showToast } = useToast();
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);

  // Native Audio Visualizer Player State
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Session notes surfaced in SharedDrive / My Resources are adapted into this shape with _aiNote attached.
  const aiNoteTranscript = (currentFile as SharedFile & { _aiNote?: { transcript?: string | null } })._aiNote?.transcript;

  const fileUrl = currentFile.file_url || '';
  const pathForExt = currentFile.storage_path || fileUrl.split('?')[0] || currentFile.title;
  const ext = (pathForExt.includes('.') ? pathForExt.split('.').pop() || '' : '').toLowerCase();
  const mimeType = (currentFile.mime_type || '').toLowerCase();

  const isPdf = ext === 'pdf' || mimeType.includes('pdf');
  const isAudio =
    ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) ||
    mimeType.startsWith('audio/') ||
    currentFile.file_type === 'recording';
  const isVideo =
    ['mp4', 'webm', 'mov', 'mkv', 'ogv'].includes(ext) ||
    mimeType.startsWith('video/') ||
    currentFile.file_type === 'video';
  const isImage =
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext) ||
    mimeType.startsWith('image/');
  const isText =
    ['txt', 'md', 'json', 'csv', 'log', 'xml'].includes(ext) ||
    mimeType.startsWith('text/');

  // Load text file content if text/markdown
  useEffect(() => {
    if (isText && fileUrl && !textContent) {
      let cancelled = false;
      setLoadingText(true);
      fetch(fileUrl)
        .then((res) => res.text())
        .then((text) => {
          if (!cancelled) setTextContent(text);
        })
        .catch((err) => console.error('Failed to load text content:', err))
        .finally(() => {
          if (!cancelled) setLoadingText(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [isText, fileUrl, textContent]);

  // Audio player listeners
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime);
    const onLoadedMetadata = () => setDuration(audio.duration);
    const onEnded = () => setIsPlaying(false);

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
    };
  }, [isAudio]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play();
      setIsPlaying(true);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const toggleMute = () => {
    if (!audioRef.current) return;
    audioRef.current.muted = !isMuted;
    setIsMuted(!isMuted);
  };

  const handleSpeedChange = (speed: number) => {
    if (!audioRef.current) return;
    audioRef.current.playbackRate = speed;
    setPlaybackRate(speed);
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const AI_MAX_BYTES = 25 * 1024 * 1024;
  const tooLargeForAi = () => {
    if (isVideo || (currentFile.file_size_bytes ?? 0) > AI_MAX_BYTES) {
      showToast(
        'info',
        'AI summaries work on documents (PDF, Word, Slides, Text), images, and audio recordings up to 25 MB.'
      );
      return true;
    }
    return false;
  };

  const fetchResourceAsFile = async (): Promise<File> => {
    if (!fileUrl) throw new Error('This resource does not have a downloadable file URL.');
    const res = await fetch(fileUrl);
    if (!res.ok) throw new Error(`Could not fetch file (${res.status}).`);
    const blob = await res.blob();
    const filenameWithExt = buildDownloadName(currentFile);
    return new File([blob], filenameWithExt, {
      type: currentFile.mime_type || blob.type || 'application/octet-stream',
    });
  };

  // AI Summarise
  const handleSummarise = async () => {
    if (summarising || tooLargeForAi()) return;
    setSummarising(true);
    try {
      let aiSummary = '';
      let aiInsights: string[] = [];
      let aiTopics: string[] = [];

      if (!fileUrl && aiNoteTranscript) {
        const res = await generateInsights(aiNoteTranscript);
        aiSummary = res.summary;
        aiInsights = res.insights;
        aiTopics = res.key_topics;
      } else {
        const blobFile = await fetchResourceAsFile();
        const aiResult = await summariseFile(blobFile);
        aiSummary = aiResult.summary;
        aiInsights = aiResult.insights;
        aiTopics = aiResult.key_topics;
        if (aiResult.extracted_text) {
          setExtractedFullText(aiResult.extracted_text);
        }
      }

      const updated = currentFile.storage_path
        ? await saveFileAiAnalysis(currentFile, {
            ai_summary: aiSummary,
            ai_insights: aiInsights,
            ai_key_topics: aiTopics,
          })
        : {
            ...currentFile,
            ai_summary: aiSummary,
            ai_insights: aiInsights,
            ai_key_topics: aiTopics,
          };

      setCurrentFile(updated);
      setSummaryDraft(updated.ai_summary ?? '');
      if (onFileUpdated) onFileUpdated(updated);
      setActiveTab('ai');
      showToast('success', 'AI summary and insights generated.');
    } catch (err) {
      console.error('Failed to summarise file:', err);
      showToast(
        'error',
        err instanceof Error ? err.message : 'Could not generate AI summary. Please check that the AI service is running.'
      );
    } finally {
      setSummarising(false);
    }
  };

  // AI Extract Insights
  const handleExtractInsights = async () => {
    if (extracting || tooLargeForAi()) return;
    setExtracting(true);
    try {
      let textToAnalyze =
        extractedFullText || textContent || aiNoteTranscript || '';

      if (!textToAnalyze.trim() && fileUrl) {
        const blobFile = await fetchResourceAsFile();
        const aiResult = await summariseFile(blobFile);
        if (aiResult.extracted_text) {
          setExtractedFullText(aiResult.extracted_text);
        }
        const updated = currentFile.storage_path
          ? await saveFileAiAnalysis(currentFile, {
              ai_summary: currentFile.ai_summary || aiResult.summary,
              ai_insights: aiResult.insights,
              ai_key_topics: aiResult.key_topics,
            })
          : {
              ...currentFile,
              ai_summary: currentFile.ai_summary || aiResult.summary,
              ai_insights: aiResult.insights,
              ai_key_topics: aiResult.key_topics,
            };

        setCurrentFile(updated);
        setSummaryDraft(updated.ai_summary ?? '');
        if (onFileUpdated) onFileUpdated(updated);
        setActiveTab('ai');
        showToast('success', 'Educational insights & key topics extracted.');
        return;
      }

      if (!textToAnalyze.trim()) {
        textToAnalyze = currentFile.description || currentFile.title;
      }

      const insightsRes = await generateInsights(textToAnalyze);
      const updated = currentFile.storage_path
        ? await saveFileAiAnalysis(currentFile, {
            ai_insights: insightsRes.insights,
            ai_key_topics: insightsRes.key_topics,
            ai_summary: currentFile.ai_summary || insightsRes.summary,
          })
        : {
            ...currentFile,
            ai_insights: insightsRes.insights,
            ai_key_topics: insightsRes.key_topics,
            ai_summary: currentFile.ai_summary || insightsRes.summary,
          };

      setCurrentFile(updated);
      setSummaryDraft(updated.ai_summary ?? '');
      if (onFileUpdated) onFileUpdated(updated);
      setActiveTab('ai');
      showToast('success', 'Educational insights & key topics extracted.');
    } catch (err) {
      console.error('Failed to extract insights:', err);
      showToast(
        'error',
        err instanceof Error ? err.message : 'Could not extract AI insights.'
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveEditedSummary = async () => {
    setSavingSummaryEdit(true);
    try {
      const updated = currentFile.storage_path
        ? await saveFileAiAnalysis(currentFile, {
            ai_summary: summaryDraft.trim(),
            ai_insights: currentFile.ai_insights,
            ai_key_topics: currentFile.ai_key_topics,
          })
        : {
            ...currentFile,
            ai_summary: summaryDraft.trim(),
          };
      setCurrentFile(updated);
      setEditingSummary(false);
      if (onFileUpdated) onFileUpdated(updated);
      showToast('success', 'Saved edited AI summary.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not save summary edits.');
    } finally {
      setSavingSummaryEdit(false);
    }
  };

  const handleOpenInAiInsightsEditor = () => {
    if (isVideo) {
      showToast('info', 'Video files cannot be opened in the text editor.');
      return;
    }
    onClose();
    navigate('/dashboard/ai-insights', {
      state: {
        importResource: {
          title: currentFile.title,
          fileUrl: currentFile.file_url,
          mimeType: currentFile.mime_type,
          downloadName: currentFile.storage_path ? buildDownloadName(currentFile) : currentFile.title,
          extractedText: extractedFullText ?? textContent ?? aiNoteTranscript ?? null,
          summary: currentFile.ai_summary,
          insights: currentFile.ai_insights,
          keyTopics: currentFile.ai_key_topics,
        },
      },
    });
  };

  const handleExportAiDocument = async (format: ExportFormat) => {
    try {
      await downloadExportedDocument(
        {
          title: currentFile.title,
          sourceLabel: `Resource AI Analysis (${currentFile.file_type.replace('_', ' ')})`,
          summary: editingSummary ? summaryDraft : currentFile.ai_summary,
          insights: currentFile.ai_insights ?? [],
          keyTopics: currentFile.ai_key_topics ?? [],
          content: extractedFullText ?? textContent ?? aiNoteTranscript ?? null,
          includeAiSections: true,
        },
        format
      );
      showToast('success', `Saved "${currentFile.title}" as ${EXPORT_FORMAT_META[format].label}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleDownload = () => {
    try {
      if (currentFile.file_url || currentFile.storage_path) {
        downloadFile(currentFile);
      } else {
        void handleExportAiDocument('docx');
      }
    } catch (err) {
      console.error('Download failed:', err);
      showToast('error', 'Could not start the download. Please try again.');
    }
  };

  return (
    <div className="rv-overlay" onClick={onClose}>
      <div className="rv-panel" onClick={(e) => e.stopPropagation()}>
        {/* Header Toolbar */}
        <div className="rv-header">
          <div className="rv-title-block">
            <div className="rv-file-icon">
              {getIconForFileType(currentFile.file_type, 20)}
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 className="rv-title">{currentFile.title}</h3>
              <div className="rv-meta">
                {(currentFile.file_size_bytes ?? 0) > 0 && (
                  <>
                    <span>{formatFileSize(currentFile.file_size_bytes)}</span>
                    <span>•</span>
                  </>
                )}
                <span className="rv-meta-uploader">Uploaded by {currentFile.uploader_name || 'TutorMina'}</span>
                <span className="rv-meta-uploader">•</span>
                <span style={{ textTransform: 'capitalize' }}>{currentFile.file_type.replace('_', ' ')}</span>
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="rv-actions">
            <button
              type="button"
              onClick={handleDownload}
              className="rv-btn rv-btn-download"
            >
              <Download size={16} /> Download
            </button>

            {!isVideo && (
              <>
                <button
                  type="button"
                  onClick={handleSummarise}
                  disabled={summarising}
                  className="rv-btn rv-btn-ai"
                >
                  {summarising ? <Loader size={14} className="spin" /> : <Sparkles size={14} />}
                  {summarising ? (
                    'Summarising…'
                  ) : (
                    <>
                      <span className="rv-btn-long">Summarise with AI</span>
                      <span className="rv-btn-short">Summarise</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleExtractInsights}
                  disabled={extracting}
                  className="rv-btn rv-btn-insights"
                >
                  {extracting ? <Loader size={14} className="spin" /> : <Search size={14} />}
                  {extracting ? (
                    'Extracting…'
                  ) : (
                    <>
                      <span className="rv-btn-long">Extract Insights</span>
                      <span className="rv-btn-short">Insights</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenInAiInsightsEditor}
                  className="rv-btn rv-btn-download"
                  title="Parse, edit text, and export as Word, PDF, or JPEG in AI Insights"
                >
                  <Edit3 size={14} />
                  <span className="rv-btn-long">Edit &amp; Export in AI</span>
                  <span className="rv-btn-short">Edit in AI</span>
                </button>
              </>
            )}

            {onEditMetadata && (
              <button
                type="button"
                onClick={() => onEditMetadata(currentFile)}
                className="rv-btn rv-btn-download"
                title="Edit title, folder, or visibility"
              >
                <Edit2 size={14} />
                <span className="rv-btn-long">Details</span>
              </button>
            )}

            {onDeleteFile && (
              <button
                type="button"
                onClick={() => onDeleteFile(currentFile.id)}
                className="rv-btn rv-btn-download"
                style={{ color: '#93000A', borderColor: '#FFDAD6' }}
                title="Delete resource"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>

          <button type="button" onClick={onClose} className="rv-close" aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {/* View Tabs */}
        <div className="rv-tabs">
          <button
            onClick={() => setActiveTab('content')}
            style={{
              padding: '0.65rem 1rem',
              border: 'none',
              borderBottom: activeTab === 'content' ? '2px solid #265336' : '2px solid transparent',
              background: 'none',
              fontWeight: activeTab === 'content' ? 700 : 500,
              color: activeTab === 'content' ? '#265336' : '#64748b',
              cursor: 'pointer',
              fontSize: '0.87rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <FileText size={16} /> Content View
          </button>

          {!isVideo && (
            <button
              onClick={() => setActiveTab('ai')}
              style={{
                padding: '0.65rem 1rem',
                border: 'none',
                borderBottom: activeTab === 'ai' ? '2px solid #C03B0E' : '2px solid transparent',
                background: 'none',
                fontWeight: activeTab === 'ai' ? 700 : 500,
                color: activeTab === 'ai' ? '#C03B0E' : '#64748b',
                cursor: 'pointer',
                fontSize: '0.87rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <Sparkles size={16} /> AI Summary &amp; Insights
              {currentFile.ai_summary && (
                <span
                  style={{
                    fontSize: '0.68rem',
                    background: '#FFEDE6',
                    color: '#6B1A00',
                    padding: '1px 7px',
                    borderRadius: '10px',
                    fontWeight: 700,
                  }}
                >
                  Ready
                </span>
              )}
            </button>
          )}

          {aiNoteTranscript && (
            <button
              onClick={() => setActiveTab('transcript')}
              style={{
                padding: '0.65rem 1rem',
                border: 'none',
                borderBottom: activeTab === 'transcript' ? '2px solid #265336' : '2px solid transparent',
                background: 'none',
                fontWeight: activeTab === 'transcript' ? 700 : 500,
                color: activeTab === 'transcript' ? '#265336' : '#64748b',
                cursor: 'pointer',
                fontSize: '0.87rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <List size={16} /> Full Transcript
            </button>
          )}
        </div>

        {/* Content Area */}
        <div className="rv-content">
          {activeTab === 'content' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
              {/* PDF Viewer */}
              {isPdf && fileUrl && (
                <>
                  <div className="rv-pdf-frame">
                    <iframe
                      src={fileUrl}
                      title={currentFile.title}
                      style={{ width: '100%', height: '100%', minHeight: '520px', border: 'none' }}
                    />
                  </div>
                  <a className="rv-open-full" href={fileUrl} target="_blank" rel="noopener noreferrer">
                    Open full PDF to read every page
                  </a>
                </>
              )}

              {/* Native Audio Player with Visualizer */}
              {isAudio && fileUrl && (
                <div
                  style={{
                    background: 'linear-gradient(135deg, #1F3F28 0%, #14281A 100%)',
                    borderRadius: '16px',
                    padding: '2.5rem 2rem',
                    color: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '1.5rem',
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.25)',
                    margin: 'auto 0',
                  }}
                >
                  <audio ref={audioRef} src={fileUrl} preload="metadata" />

                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div
                      style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '50%',
                        background: '#E75526',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Mic size={28} color="#ffffff" />
                    </div>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>{currentFile.title}</h4>
                      <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: '#B9C9BD' }}>
                        Audio Recording • {formatFileSize(currentFile.file_size_bytes)}
                      </p>
                    </div>
                  </div>

                  {/* Animated Visual Waveform Bars */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', height: '48px', padding: '0 1rem' }}>
                    {Array.from({ length: 36 }).map((_, i) => {
                      const baseHeight = ((Math.sin(i * 0.4) + 1) / 2) * 32 + 8;
                      return (
                        <div
                          key={i}
                          style={{
                            width: '4px',
                            height: `${baseHeight}px`,
                            borderRadius: '4px',
                            background: isPlaying ? '#E75526' : 'rgba(255, 255, 255, 0.22)',
                            transition: 'height 0.15s ease',
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Scrubber & Time */}
                  <div style={{ width: '100%', maxWidth: '540px' }}>
                    <input
                      type="range"
                      min={0}
                      max={duration || 100}
                      value={currentTime}
                      onChange={handleSeek}
                      style={{
                        width: '100%',
                        cursor: 'pointer',
                        accentColor: '#E75526',
                        height: '6px',
                        borderRadius: '3px',
                      }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#B9C9BD', marginTop: '0.3rem' }}>
                      <span>{formatTime(currentTime)}</span>
                      <span>{formatTime(duration)}</span>
                    </div>
                  </div>

                  {/* Controls */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
                    <button
                      onClick={toggleMute}
                      style={{
                        border: 'none',
                        background: 'rgba(255, 255, 255, 0.12)',
                        color: '#ffffff',
                        padding: '0.6rem',
                        borderRadius: '50%',
                        cursor: 'pointer',
                      }}
                    >
                      {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                    </button>

                    <button
                      onClick={togglePlay}
                      style={{
                        border: 'none',
                        background: '#E75526',
                        color: '#ffffff',
                        width: '52px',
                        height: '52px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      {isPlaying ? <Pause size={24} /> : <Play size={24} style={{ marginLeft: '2px' }} />}
                    </button>

                    <div style={{ display: 'flex', gap: '0.3rem' }}>
                      {[1, 1.25, 1.5, 2].map((speed) => (
                        <button
                          key={speed}
                          onClick={() => handleSpeedChange(speed)}
                          style={{
                            border: 'none',
                            background: playbackRate === speed ? '#E75526' : 'rgba(255, 255, 255, 0.12)',
                            color: '#ffffff',
                            padding: '0.3rem 0.55rem',
                            borderRadius: '6px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {speed}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Video Player */}
              {isVideo && fileUrl && (
                <div style={{ borderRadius: '12px', overflow: 'hidden', background: '#000000', margin: 'auto 0' }}>
                  <video
                    controls
                    playsInline
                    preload="metadata"
                    src={fileUrl}
                    style={{ width: '100%', maxHeight: '540px', display: 'block' }}
                  />
                </div>
              )}

              {/* Image Preview */}
              {isImage && fileUrl && (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#ffffff',
                    borderRadius: '12px',
                    border: '1px solid #D5D2C8',
                    padding: '1rem',
                  }}
                >
                  <img
                    src={fileUrl}
                    alt={currentFile.title}
                    style={{ maxWidth: '100%', maxHeight: '520px', objectFit: 'contain', borderRadius: '8px' }}
                  />
                </div>
              )}

              {/* Text / Markdown / Virtual Note Content */}
              {(isText || (!fileUrl && aiNoteTranscript)) && (
                <div
                  style={{
                    flex: 1,
                    background: '#ffffff',
                    borderRadius: '12px',
                    border: '1px solid #D5D2C8',
                    padding: '1.5rem',
                    overflowY: 'auto',
                  }}
                >
                  {loadingText ? (
                    <div style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                      <Loader size={20} className="spin" /> Loading text content...
                    </div>
                  ) : (
                    <pre
                      style={{
                        margin: 0,
                        fontFamily: 'inherit',
                        fontSize: '0.9rem',
                        whiteSpace: 'pre-wrap',
                        lineHeight: '1.65',
                        color: '#151E17',
                      }}
                    >
                      {textContent || aiNoteTranscript || currentFile.ai_summary || 'No content loaded.'}
                    </pre>
                  )}
                </div>
              )}

              {/* Fallback for Word / PowerPoint / Excel / other formats */}
              {!isPdf && !isAudio && !isVideo && !isImage && !isText && Boolean(fileUrl) && (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#ffffff',
                    borderRadius: '12px',
                    border: '1px solid #D5D2C8',
                    padding: '3rem 2rem',
                    textAlign: 'center',
                    gap: '1rem',
                  }}
                >
                  <div
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '16px',
                      background: '#E2EFE6',
                      color: '#265336',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {getIconForFileType(currentFile.file_type, 32)}
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#151E17' }}>{currentFile.title}</h4>
                    <p style={{ margin: '0.35rem 0 0', color: '#454E46', fontSize: '0.86rem', maxWidth: '420px' }}>
                      Download this document directly, summarise it with TutorMina AI, or parse &amp; edit its contents in AI Insights to save as Word, PDF, or JPEG.
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.35rem' }}>
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="btn btn-primary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
                    >
                      <Download size={16} /> Download File
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenInAiInsightsEditor}
                      className="btn btn-outline"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
                    >
                      <Edit3 size={16} /> Parse &amp; Edit in AI Insights
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* AI Tab */}
          {activeTab === 'ai' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Summary Card (with Inline Edit Rights) */}
              <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #D5D2C8', padding: '1.35rem' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    marginBottom: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#C03B0E' }}>
                    <Sparkles size={18} />
                    <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#151E17' }}>AI Summary</h4>
                  </div>
                  {currentFile.ai_summary && (
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      {editingSummary ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={handleSaveEditedSummary}
                            disabled={savingSummaryEdit}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                          >
                            <Save size={13} /> {savingSummaryEdit ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => {
                              setSummaryDraft(currentFile.ai_summary ?? '');
                              setEditingSummary(false);
                            }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setSummaryDraft(currentFile.ai_summary ?? '');
                            setEditingSummary(true);
                          }}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                        >
                          <Edit3 size={13} /> Edit Summary
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {editingSummary ? (
                  <textarea
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    rows={6}
                    style={{
                      width: '100%',
                      padding: '0.8rem',
                      borderRadius: '8px',
                      border: '1.5px solid #265336',
                      fontFamily: 'inherit',
                      fontSize: '0.9rem',
                      lineHeight: 1.65,
                      color: '#151E17',
                      resize: 'vertical',
                    }}
                  />
                ) : currentFile.ai_summary ? (
                  <div style={{ fontSize: '0.92rem', color: '#151E17', lineHeight: '1.68', whiteSpace: 'pre-wrap' }}>
                    {currentFile.ai_summary}
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '1.5rem', color: '#454E46' }}>
                    <p style={{ margin: '0 0 1rem 0', fontSize: '0.9rem' }}>No AI summary generated for this resource yet.</p>
                    <button
                      type="button"
                      onClick={handleSummarise}
                      disabled={summarising}
                      className="btn btn-primary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem' }}
                    >
                      <Sparkles size={15} /> {summarising ? 'Generating AI Summary…' : 'Generate AI Summary Now'}
                    </button>
                  </div>
                )}
              </div>

              {/* Key Topics & Insights Card */}
              <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #D5D2C8', padding: '1.35rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', color: '#265336' }}>
                  <Search size={18} />
                  <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#151E17' }}>
                    Key Topics &amp; Educational Insights
                  </h4>
                </div>

                {currentFile.ai_key_topics && currentFile.ai_key_topics.length > 0 && (
                  <div style={{ marginBottom: '1rem' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#454E46', marginBottom: '0.4rem' }}>
                      Extracted Topics:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                      {currentFile.ai_key_topics.map((topic, i) => (
                        <span
                          key={i}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '16px',
                            background: '#E2EFE6',
                            color: '#143520',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            border: '1px solid #C3DEC9',
                          }}
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {currentFile.ai_insights && currentFile.ai_insights.length > 0 ? (
                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#454E46', marginBottom: '0.4rem' }}>
                      Actionable Insights:
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      {currentFile.ai_insights.map((insight, i) => (
                        <div
                          key={i}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '0.55rem',
                            fontSize: '0.88rem',
                            color: '#151E17',
                            padding: '0.45rem 0.65rem',
                            background: '#FAF8F3',
                            borderRadius: '8px',
                            border: '1px solid #EBE8DF',
                          }}
                        >
                          <CheckCircle2 size={16} color="#265336" style={{ flexShrink: 0, marginTop: '2px' }} />
                          <span>{insight}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  !currentFile.ai_key_topics?.length && (
                    <div style={{ textAlign: 'center', padding: '1rem', color: '#454E46' }}>
                      <p style={{ margin: '0 0 1rem 0', fontSize: '0.85rem' }}>No insights extracted yet.</p>
                      <button
                        type="button"
                        onClick={handleExtractInsights}
                        disabled={extracting}
                        className="btn btn-outline"
                        style={{ fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                      >
                        <Search size={14} /> {extracting ? 'Extracting…' : 'Extract Insights & Key Topics'}
                      </button>
                    </div>
                  )
                )}
              </div>

              {/* Export & Full AI Editor Bar */}
              <div
                style={{
                  background: '#E2EFE6',
                  border: '1px solid #C3DEC9',
                  borderRadius: '12px',
                  padding: '1rem 1.2rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {currentFile.ai_summary && (
                    <>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#143520', marginRight: '0.2rem' }}>
                        Export AI notes:
                      </span>
                      {(['docx', 'pdf', 'jpeg'] as ExportFormat[]).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => handleExportAiDocument(fmt)}
                          style={{ background: '#FFFFFF', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                        >
                          <Download size={13} /> {EXPORT_FORMAT_META[fmt].shortLabel}
                        </button>
                      ))}
                    </>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleOpenInAiInsightsEditor}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                >
                  <Edit3 size={14} /> Parse, Edit Full Text &amp; Save (Word / PDF / JPEG)
                </button>
              </div>
            </div>
          )}

          {/* Full Transcript Tab */}
          {activeTab === 'transcript' && (
            <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #D5D2C8', padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#151E17' }}>Full Session Transcript</h4>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={handleOpenInAiInsightsEditor}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <Edit3 size={13} /> Edit &amp; Export in AI Insights
                </button>
              </div>
              <div style={{ fontSize: '0.9rem', color: '#151E17', lineHeight: '1.7', whiteSpace: 'pre-wrap' }}>
                {aiNoteTranscript || 'No transcript text available.'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
