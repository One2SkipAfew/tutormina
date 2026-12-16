/* eslint-disable react-refresh/only-export-components */
import { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Film,
  CheckSquare,
  BookOpen,
  StickyNote,
  Mic,
  Image as ImageIcon,
  Table2,
  Archive,
  Network,
  Play,
  FolderOpen,
} from 'lucide-react';
import type { FileType, Folder, SharedFile } from '../../types/lms';
import { formatDuration, formatFileSize } from '../../types/lms';

export type VisualKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'worksheet'
  | 'notes'
  | 'slides'
  | 'spreadsheet'
  | 'archive'
  | 'docx';

export type BadgeTone = 'forest' | 'terracotta' | 'charcoal' | 'pine' | 'glass';

export interface FileVisualDescriptor {
  kind: VisualKind;
  ext: string;
  badgeLabel: string;
  badgeTone: BadgeTone;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif', 'bmp']);
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac']);
const SLIDE_EXTS = new Set(['ppt', 'pptx']);
const SHEET_EXTS = new Set(['xls', 'xlsx', 'csv']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z']);
const DOC_EXTS = new Set(['doc', 'docx', 'rtf', 'txt', 'epub', 'odt']);

export function extractFileExtension(input: {
  storage_path?: string | null;
  file_url?: string | null;
  title?: string | null;
}): string {
  const candidates = [input.storage_path, input.file_url, input.title];
  for (const raw of candidates) {
    if (!raw) continue;
    const clean = raw.split('?')[0].split('#')[0];
    const lastSegment = clean.split('/').pop() || clean;
    const dotIdx = lastSegment.lastIndexOf('.');
    if (dotIdx > 0 && dotIdx < lastSegment.length - 1) {
      const ext = lastSegment.slice(dotIdx + 1).toLowerCase();
      if (/^[a-z0-9]{2,5}$/.test(ext)) return ext;
    }
  }
  return '';
}

export function isImageFile(file: {
  mime_type?: string | null;
  file_url?: string | null;
  storage_path?: string | null;
  title?: string | null;
}): boolean {
  const mime = (file.mime_type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const ext = extractFileExtension(file);
  return IMAGE_EXTS.has(ext);
}

export function describeFileVisual(file: {
  file_type: FileType | string;
  mime_type?: string | null;
  file_url?: string | null;
  storage_path?: string | null;
  title?: string | null;
  _aiNote?: unknown;
}): FileVisualDescriptor {
  const mime = (file.mime_type || '').toLowerCase();
  const ext = extractFileExtension(file);
  const titleLower = (file.title || '').toLowerCase();

  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) {
    return {
      kind: 'image',
      ext,
      badgeLabel: ext ? ext.toUpperCase() : 'IMAGE',
      badgeTone: 'glass',
      Icon: ImageIcon,
    };
  }

  if (mime.startsWith('video/') || VIDEO_EXTS.has(ext) || file.file_type === 'video') {
    return {
      kind: 'video',
      ext,
      badgeLabel: VIDEO_EXTS.has(ext) ? ext.toUpperCase() : 'VIDEO',
      badgeTone: 'glass',
      Icon: Film,
    };
  }

  if (mime.startsWith('audio/') || AUDIO_EXTS.has(ext) || file.file_type === 'recording') {
    return {
      kind: 'audio',
      ext,
      badgeLabel: AUDIO_EXTS.has(ext) ? ext.toUpperCase() : 'AUDIO',
      badgeTone: 'terracotta',
      Icon: Mic,
    };
  }

  if (SHEET_EXTS.has(ext)) {
    return {
      kind: 'spreadsheet',
      ext,
      badgeLabel: ext.toUpperCase(),
      badgeTone: 'forest',
      Icon: Table2,
    };
  }

  if (ARCHIVE_EXTS.has(ext)) {
    return {
      kind: 'archive',
      ext,
      badgeLabel: ext.toUpperCase(),
      badgeTone: 'charcoal',
      Icon: Archive,
    };
  }

  if (file.file_type === 'past_paper' || /\b(worksheet|past\s*paper|exam|test|quiz|memo)\b/.test(titleLower)) {
    return {
      kind: 'worksheet',
      ext,
      badgeLabel: file.file_type === 'past_paper' ? (ext === 'pdf' ? 'PAST PAPER' : 'WORKSHEET') : 'WORKSHEET',
      badgeTone: 'terracotta',
      Icon: CheckSquare,
    };
  }

  if (file.file_type === 'notes' || ext === 'md' || Boolean(file._aiNote)) {
    return {
      kind: 'notes',
      ext,
      badgeLabel: file._aiNote ? 'AI NOTES' : 'NOTES',
      badgeTone: file._aiNote ? 'terracotta' : 'forest',
      Icon: StickyNote,
    };
  }

  if (SLIDE_EXTS.has(ext) || (file.file_type === 'course_material' && ext !== 'pdf' && !DOC_EXTS.has(ext))) {
    return {
      kind: 'slides',
      ext,
      badgeLabel: SLIDE_EXTS.has(ext) ? ext.toUpperCase() : 'GUIDE',
      badgeTone: 'charcoal',
      Icon: Network,
    };
  }

  if (ext === 'pdf' || mime.includes('pdf')) {
    return {
      kind: 'pdf',
      ext: 'pdf',
      badgeLabel: file.file_type === 'course_material' ? 'COURSE PDF' : 'PDF',
      badgeTone: 'forest',
      Icon: FileText,
    };
  }

  return {
    kind: 'docx',
    ext,
    badgeLabel: DOC_EXTS.has(ext) ? ext.toUpperCase() : file.file_type === 'course_material' ? 'COURSE' : 'DOC',
    badgeTone: 'pine',
    Icon: file.file_type === 'course_material' ? BookOpen : FileText,
  };
}

/**
 * Renders the visual preview stage for a SharedFile (grid thumbnail or compact list icon).
 * - Actual images render a real `<img>` thumbnail with smooth cover framing & automatic fallback.
 * - Videos render a first-frame `<video>` preview with a frosted Play medallion and duration pill.
 * - Documents, PDFs, Past Papers, Notes, Course Guides, Audio, Spreadsheets, and Archives
 *   render bespoke miniature tactile page/waveform illustrations inspired by the TutorMina redesign.
 */
export function FileThumbnailStage({
  file,
  previewUrlOverride,
  compact = false,
}: {
  file: Pick<SharedFile, 'file_type' | 'mime_type' | 'file_url' | 'storage_path' | 'title' | 'duration_seconds'> & {
    _aiNote?: unknown;
  };
  previewUrlOverride?: string | null;
  compact?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const srcUrl = previewUrlOverride ?? file.file_url ?? null;
  const mediaFailed = Boolean(srcUrl && failedUrl === srcUrl);

  const visual = describeFileVisual(file);
  const { kind, badgeLabel, badgeTone, Icon } = visual;

  if (compact) {
    if (kind === 'image' && srcUrl && !mediaFailed) {
      return (
        <div className="tm-list-thumb tm-list-thumb-media">
          <img src={srcUrl} alt={file.title} loading="lazy" onError={() => setFailedUrl(srcUrl)} />
        </div>
      );
    }
    return (
      <div className={`tm-list-thumb tm-list-thumb-${kind}`}>
        <Icon size={18} strokeWidth={2} />
      </div>
    );
  }

  const hasLiveImage = kind === 'image' && Boolean(srcUrl) && !mediaFailed;
  const hasLiveVideo = kind === 'video' && Boolean(srcUrl) && !mediaFailed;

  return (
    <div className={`tm-file-stage tm-stage-${kind} ${hasLiveImage || hasLiveVideo ? 'tm-stage-has-media' : ''}`}>
      {/* Top Row: Format Pill + Clean Vector Icon */}
      <div className="tm-stage-top">
        <span className={`tm-format-pill tm-pill-${badgeTone}`}>{badgeLabel}</span>
        <span className={`tm-stage-type-icon ${hasLiveImage || hasLiveVideo ? 'on-media' : ''}`}>
          <Icon size={15} strokeWidth={2.1} />
        </span>
      </div>

      {/* Real Image Preview */}
      {hasLiveImage && srcUrl && (
        <div className="tm-stage-media-wrap">
          <img
            src={srcUrl}
            alt={file.title}
            loading="lazy"
            className="tm-stage-image"
            onError={() => setFailedUrl(srcUrl)}
          />
          <div className="tm-stage-media-scrim" />
        </div>
      )}

      {/* Image Fallback Illustration (if offline or no URL) */}
      {kind === 'image' && !hasLiveImage && (
        <div className="tm-mini-sheet tm-mini-photo-frame" aria-hidden="true">
          <div className="tm-photo-sun" />
          <svg viewBox="0 0 120 56" className="tm-photo-mountains" preserveAspectRatio="none">
            <path d="M0 56 L34 20 L62 46 L86 26 L120 56 Z" fill="#3E6B4C" opacity="0.85" />
            <path d="M44 56 L82 18 L120 56 Z" fill="#265336" />
          </svg>
        </div>
      )}

      {/* Video Preview (live frame if available + cinema slate & play medallion) */}
      {kind === 'video' && (
        <>
          {hasLiveVideo && srcUrl && (
            <div className="tm-stage-media-wrap">
              <video
                src={srcUrl.startsWith('blob:') ? srcUrl : `${srcUrl}#t=0.5`}
                preload="metadata"
                muted
                playsInline
                className="tm-stage-video"
                onError={() => setFailedUrl(srcUrl)}
              />
              <div className="tm-stage-media-scrim tm-stage-video-scrim" />
            </div>
          )}
          <div className="tm-video-center" aria-hidden="true">
            <div className="tm-play-medallion">
              <Play size={17} fill="currentColor" style={{ marginLeft: '2px' }} />
            </div>
          </div>
          {file.duration_seconds ? (
            <span className="tm-duration-pill">{formatDuration(file.duration_seconds)}</span>
          ) : null}
        </>
      )}

      {/* Audio / Voice Recording Waveform */}
      {kind === 'audio' && (
        <div className="tm-audio-stage-viz" aria-hidden="true">
          <div className="tm-audio-bars">
            {[28, 52, 74, 42, 90, 64, 36, 84, 96, 58, 44, 78, 62, 46, 30].map((h, idx) => (
              <span
                key={idx}
                className={`tm-audio-bar ${idx % 4 === 1 ? 'accent' : ''}`}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          {file.duration_seconds ? (
            <span className="tm-duration-pill">{formatDuration(file.duration_seconds)}</span>
          ) : null}
        </div>
      )}

      {/* PDF Miniature Document Page */}
      {kind === 'pdf' && (
        <div className="tm-mini-sheet" aria-hidden="true">
          <div className="tm-mini-bar tm-bar-green" style={{ width: '74%' }} />
          <div className="tm-mini-line" style={{ width: '100%' }} />
          <div className="tm-mini-line" style={{ width: '84%' }} />
          <div className="tm-mini-two-blocks">
            <span className="tm-mini-block tm-block-sage" />
            <span className="tm-mini-block tm-block-parchment" />
          </div>
        </div>
      )}

      {/* Past Paper / Worksheet Miniature */}
      {kind === 'worksheet' && (
        <div className="tm-mini-sheet" aria-hidden="true">
          <div className="tm-mini-bar tm-bar-orange" style={{ width: '66%' }} />
          <div className="tm-mini-check-row">
            <span className="tm-mini-checkbox checked" />
            <span className="tm-mini-line" style={{ width: '100%' }} />
          </div>
          <div className="tm-mini-check-row">
            <span className="tm-mini-checkbox checked" />
            <span className="tm-mini-line" style={{ width: '82%' }} />
          </div>
          <div className="tm-mini-check-row">
            <span className="tm-mini-checkbox" />
            <span className="tm-mini-line" style={{ width: '74%' }} />
          </div>
        </div>
      )}

      {/* Course Material / Slide Deck / Guide Miniature */}
      {kind === 'slides' && (
        <div className="tm-mini-sheet tm-mini-guide" aria-hidden="true">
          <div className="tm-mini-nodes">
            <span className="tm-node tm-node-green" />
            <span className="tm-node tm-node-orange" />
            <span className="tm-node tm-node-ring" />
          </div>
          <div className="tm-mini-guide-lines">
            <div className="tm-mini-bar tm-bar-muted" style={{ width: '80%' }} />
            <div className="tm-mini-line" style={{ width: '100%' }} />
            <div className="tm-mini-line" style={{ width: '76%' }} />
            <div className="tm-mini-line" style={{ width: '88%' }} />
          </div>
        </div>
      )}

      {/* Notes / Study Notebook Miniature */}
      {kind === 'notes' && (
        <div className="tm-mini-sheet tm-mini-notebook" aria-hidden="true">
          <div className="tm-notebook-rings">
            <span /><span /><span /><span /><span />
          </div>
          <div className="tm-notebook-inner">
            <div className="tm-mini-bar tm-bar-green" style={{ width: '62%' }} />
            <div className="tm-mini-line" style={{ width: '96%' }} />
            <div className="tm-mini-line" style={{ width: '82%' }} />
            <div className="tm-mini-highlight-pill" />
          </div>
        </div>
      )}

      {/* Word / Rich Document Miniature */}
      {kind === 'docx' && (
        <div className="tm-mini-sheet" aria-hidden="true">
          <div className="tm-mini-bar tm-bar-pine" style={{ width: '60%' }} />
          <div className="tm-mini-line" style={{ width: '100%' }} />
          <div className="tm-mini-line" style={{ width: '90%' }} />
          <div className="tm-mini-chart">
            <span style={{ height: '48%', background: '#E2EFE6' }} />
            <span style={{ height: '82%', background: '#3E6B4C' }} />
            <span style={{ height: '64%', background: '#E75526' }} />
            <span style={{ height: '100%', background: '#1F3F28' }} />
          </div>
        </div>
      )}

      {/* Spreadsheet Miniature */}
      {kind === 'spreadsheet' && (
        <div className="tm-mini-sheet tm-mini-grid-sheet" aria-hidden="true">
          <div className="tm-sheet-row tm-sheet-head">
            <span /><span /><span />
          </div>
          <div className="tm-sheet-row">
            <span /><span /><span />
          </div>
          <div className="tm-sheet-row">
            <span /><span /><span />
          </div>
        </div>
      )}

      {/* Archive / ZIP Miniature */}
      {kind === 'archive' && (
        <div className="tm-mini-sheet tm-mini-archive" aria-hidden="true">
          <div className="tm-zip-track">
            <span /><span /><span /><span />
          </div>
          <div className="tm-zip-lines">
            <div className="tm-mini-bar tm-bar-pine" style={{ width: '70%' }} />
            <div className="tm-mini-line" style={{ width: '92%' }} />
            <div className="tm-mini-line" style={{ width: '75%' }} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Tactile Tabbed Folder Card matching the TutorMina redesign (`resources.html`),
 * supporting both Grid silhouette and List row layouts, item counts, drag-and-drop, and action menus.
 */
export function TactileFolderCard({
  folder,
  listView = false,
  subtitle,
  draggable = false,
  isDragging = false,
  isDropTarget = false,
  dropBadgeText,
  actions,
  dragGrip,
  testId,
  onClick,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  folder: Folder;
  listView?: boolean;
  subtitle?: string | null;
  draggable?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropBadgeText?: string;
  actions?: React.ReactNode;
  dragGrip?: React.ReactNode;
  testId?: string;
  onClick?: () => void;
  onDragStart?: React.DragEventHandler<HTMLDivElement>;
  onDragEnd?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDragLeave?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
}) {
  const totalItems = (folder.file_count ?? 0) + (folder.subfolder_count ?? 0);
  const countLabel = `${totalItems} ${totalItems === 1 ? 'item' : 'items'}`;
  const secondaryLine = folder.description || subtitle || null;

  if (listView) {
    return (
      <div
        draggable={draggable}
        data-testid={testId}
        className={`tm-folder-list-row ${isDragging ? 'is-dragging' : ''} ${isDropTarget ? 'drop-target' : ''}`}
        onClick={onClick}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {dragGrip}
        <div className="tm-folder-list-icon">
          <FolderOpen size={18} />
        </div>
        <div className="tm-folder-list-info">
          <div className="tm-folder-list-name">{folder.name}</div>
          {secondaryLine && <div className="tm-folder-list-sub">{secondaryLine}</div>}
        </div>
        <span className="tm-folder-count-pill">{countLabel}</span>
        {actions && <div className="tm-folder-list-actions" onClick={e => e.stopPropagation()}>{actions}</div>}
        {isDropTarget && dropBadgeText && <span className="drop-target-badge">{dropBadgeText}</span>}
      </div>
    );
  }

  return (
    <div
      draggable={draggable}
      data-testid={testId}
      className={`tm-folder-card ${isDragging ? 'is-dragging' : ''} ${isDropTarget ? 'drop-target' : ''}`}
      onClick={onClick}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Raised Folder Tab */}
      <div className="tm-folder-tab" aria-hidden="true" />

      {/* Folder Pocket Body */}
      <div className="tm-folder-body">
        {/* Inner paper sheet peek */}
        <div className="tm-folder-paper-peek" aria-hidden="true" />

        {/* Top row inside pocket: Folder icon + item count / actions */}
        <div className="tm-folder-middle">
          <div className="tm-folder-icon-wrap">
            {dragGrip}
            <FolderOpen size={24} strokeWidth={1.9} />
          </div>
          <div className="tm-folder-right-cluster">
            <span className="tm-folder-count-pill">{countLabel}</span>
            {actions && (
              <div className="tm-folder-actions" onClick={e => e.stopPropagation()}>
                {actions}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Title & Description/Owner */}
        <div className="tm-folder-footer">
          <div className="tm-folder-title" title={folder.name}>{folder.name}</div>
          {secondaryLine && (
            <div className="tm-folder-subtitle" title={secondaryLine}>{secondaryLine}</div>
          )}
        </div>

        {isDropTarget && dropBadgeText && <span className="drop-target-badge">{dropBadgeText}</span>}
      </div>
    </div>
  );
}

/**
 * Live preview widget inside the Upload Modal dropzone when a local `File` is selected.
 */
export function LocalFileUploadPreview({
  file,
  fileType,
}: {
  file: File;
  fileType: FileType;
}) {
  const objectUrl = useMemo(() => {
    if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
      return URL.createObjectURL(file);
    }
    return null;
  }, [file]);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  return (
    <div className="tm-upload-selected-preview">
      <div className="tm-upload-preview-card">
        <FileThumbnailStage
          file={{
            file_type: fileType,
            mime_type: file.type,
            file_url: objectUrl,
            storage_path: file.name,
            title: file.name,
            duration_seconds: null,
          }}
          previewUrlOverride={objectUrl}
        />
      </div>
      <div className="tm-upload-selected-meta">
        <div className="tm-upload-selected-name">{file.name}</div>
        <div className="tm-upload-selected-hint">
          {formatFileSize(file.size)}
        </div>
      </div>
    </div>
  );
}
