import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabaseClient';
import { getFolders, getFiles, downloadFile } from '../../lib/sharedDrive';
import { getSessionNotes, type AiSessionNote } from '../../lib/aiNotes';
import { formatFileSize } from '../../types/lms';
import type { Folder, SharedFile, FileType } from '../../types/lms';
import {
  LayoutGrid,
  List,
  FileText,
  Film,
  Edit3,
  Book,
  BookOpen,
  Mic,
  Search,
  Loader,
  FolderOpen,
  GraduationCap,
  Users,
  BookMarked,
  Sparkles,
  Download,
  ExternalLink,
  X,
} from 'lucide-react';
import { useToast } from '../../contexts/NotificationContext';
import ResourceViewerModal, { type ResourceViewerTab } from '../../components/dashboard/ResourceViewerModal';
import {
  FileThumbnailStage,
  TactileFolderCard,
} from '../../components/dashboard/ResourceCardVisuals';
import '../../styles/shared-drive.css';

interface SharedFileWithAiNote extends SharedFile {
  _aiNote?: AiSessionNote;
}

const FILE_TYPE_FILTERS: { value: FileType | ''; label: string; icon: React.ReactNode }[] = [
  { value: '', label: 'All', icon: <LayoutGrid size={14} /> },
  { value: 'document', label: 'Documents', icon: <FileText size={14} /> },
  { value: 'video', label: 'Videos', icon: <Film size={14} /> },
  { value: 'past_paper', label: 'Past Papers', icon: <Edit3 size={14} /> },
  { value: 'notes', label: 'Notes', icon: <Book size={14} /> },
  { value: 'course_material', label: 'Course Material', icon: <BookOpen size={14} /> },
  { value: 'recording', label: 'Recordings', icon: <Mic size={14} /> },
];

export default function SharedDrive() {
  const { profile } = useAuth();

  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<SharedFileWithAiNote[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<{ id: string | null; name: string }[]>([
    { id: null, name: 'SharedDrive' },
  ]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FileType | ''>('');
  const [viewingFile, setViewingFile] = useState<SharedFileWithAiNote | null>(null);
  const [viewerInitialTab, setViewerInitialTab] = useState<ResourceViewerTab>('content');
  const { showToast } = useToast();

  const openViewer = (file: SharedFileWithAiNote, tab: ResourceViewerTab = 'content') => {
    setViewerInitialTab(tab);
    setViewingFile(file);
  };

  const handleDownload = (file: SharedFile) => {
    try {
      downloadFile(file);
    } catch (err) {
      console.error('Download failed:', err);
      showToast('error', 'Could not start the download. Please try again.');
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (currentFolderId === 'ai-notes') {
        const [notes, allAccessibleFiles] = await Promise.all([
          getSessionNotes(),
          getFiles({ search: searchQuery || undefined }),
        ]);
        setFolders([]);

        const noteCards: SharedFileWithAiNote[] = notes
          .filter(
            (n) =>
              !searchQuery.trim() ||
              n.title.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
              (n.summary ?? '').toLowerCase().includes(searchQuery.trim().toLowerCase())
          )
          .map((n): SharedFileWithAiNote => ({
            id: n.id,
            uploaded_by: n.profile_id,
            folder_id: 'ai-notes',
            title: n.title,
            description: n.summary ? `${n.summary.substring(0, 120)}...` : 'AI Session Notes',
            file_type: 'notes',
            storage_path: '',
            file_url: null,
            file_size_bytes: null,
            duration_seconds: null,
            mime_type: 'text/plain',
            visibility: 'private',
            shared_with_id: null,
            ai_summary: n.summary ?? null,
            ai_insights: n.insights ?? null,
            ai_key_topics: n.key_topics ?? null,
            ai_processed_at: n.created_at,
            created_at: n.created_at,
            updated_at: n.created_at,
            uploader_name: 'TutorMina AI',
            _aiNote: n,
          }));

        const summarisedFiles = allAccessibleFiles.filter(
          (f) => Boolean(f.ai_summary || (f.ai_insights && f.ai_insights.length > 0))
        );

        setFiles([...noteCards, ...summarisedFiles]);
      } else if (currentFolderId === null && !searchQuery.trim() && !activeFilter) {
        const [folderData, allFiles, allAccessibleFoldersRes] = await Promise.all([
          getFolders(null),
          getFiles({}),
          supabase.from('folders').select('id'),
        ]);

        const accessibleFolderIds = new Set(
          (allAccessibleFoldersRes.data ?? []).map((f: { id: string }) => f.id)
        );

        const rootLevelFiles = allFiles.filter(
          (f) => !f.folder_id || !accessibleFolderIds.has(f.folder_id)
        );

        setFolders(folderData);
        setFiles(rootLevelFiles);
      } else {
        const [folderData, fileData] = await Promise.all([
          getFolders(currentFolderId, undefined, activeFilter || undefined),
          getFiles({
            folderId: currentFolderId ?? undefined,
            fileType: activeFilter || undefined,
            search: searchQuery || undefined,
          }),
        ]);

        setFolders(
          searchQuery.trim()
            ? folderData.filter((f) => f.name.toLowerCase().includes(searchQuery.trim().toLowerCase()))
            : folderData
        );
        setFiles(fileData);
      }
    } catch (err) {
      console.error('Failed to load shared drive:', err);
    } finally {
      setLoading(false);
    }
  }, [currentFolderId, activeFilter, searchQuery]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const navigateToFolder = (folder: Folder) => {
    setCurrentFolderId(folder.id);
    setFolderPath((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const navigateToBreadcrumb = (index: number) => {
    const target = folderPath[index];
    setCurrentFolderId(target.id);
    setFolderPath((prev) => prev.slice(0, index + 1));
  };

  return (
    <div className="animate-slide-up">
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <FolderOpen size={26} color="#265336" /> SharedDrive
        </h1>
        <p className="dashboard-page-subtitle">
          Access shared resources — past papers, recordings, notes, and course materials from tutors and coaches.
        </p>
      </div>

      {/* Search */}
      <div className="drive-search-bar">
        <Search size={17} color="#454E46" />
        <input
          type="search"
          placeholder="Search resources by title, coach, or topic..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#717971', display: 'inline-flex' }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="drive-filters">
        {FILE_TYPE_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            className={`drive-filter-chip ${activeFilter === f.value && currentFolderId !== 'ai-notes' ? 'active' : ''}`}
            onClick={() => {
              setActiveFilter(f.value as FileType | '');
              if (currentFolderId === 'ai-notes') {
                setCurrentFolderId(null);
                setFolderPath([{ id: null, name: 'SharedDrive' }]);
              }
            }}
          >
            {f.icon}
            <span>{f.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`drive-filter-chip ${currentFolderId === 'ai-notes' ? 'active' : ''}`}
          onClick={() => {
            setActiveFilter('');
            setCurrentFolderId('ai-notes');
            setFolderPath([
              { id: null, name: 'SharedDrive' },
              { id: 'ai-notes', name: 'AI Insights & Summaries' },
            ]);
          }}
        >
          <Sparkles size={14} color={currentFolderId === 'ai-notes' ? '#FFFFFF' : '#C03B0E'} />
          <span>AI Insights &amp; Summaries</span>
        </button>
      </div>

      {/* Breadcrumb + View Toggle */}
      <div className="drive-controls">
        <div className="drive-controls-left">
          <div className="drive-path">
            {folderPath.map((crumb, i) => (
              <span key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                {i > 0 && <span className="drive-path-separator">›</span>}
                <span
                  className={`drive-path-item ${i === folderPath.length - 1 && !activeFilter ? 'current' : ''}`}
                  onClick={() => {
                    navigateToBreadcrumb(i);
                    setActiveFilter('');
                  }}
                >
                  {crumb.name}
                </span>
              </span>
            ))}
            {activeFilter && currentFolderId !== 'ai-notes' && (
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <span className="drive-path-separator">›</span>
                <span className="drive-path-item current">
                  {FILE_TYPE_FILTERS.find((f) => f.value === activeFilter)?.label}
                </span>
              </span>
            )}
          </div>
        </div>
        <div className="drive-controls-right">
          <div className="view-toggle">
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              title="Grid view"
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
              aria-label="List view"
              title="List view"
            >
              <List size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Loader size={40} className="spin" color="#265336" />
          </div>
          <div className="empty-state-title">Loading resources...</div>
        </div>
      ) : folders.length === 0 && files.length === 0 ? (
        <div className="content-panel">
          <div className="empty-state">
            <div className="empty-state-icon">
              <FolderOpen size={46} color="#3E6B4C" />
            </div>
            <div className="empty-state-title">{searchQuery ? 'No results found' : 'Nothing here yet'}</div>
            <div className="empty-state-text">
              {searchQuery
                ? `No resources match "${searchQuery}". Try a different search term.`
                : profile?.role === 'tutor' || profile?.role === 'coach' || profile?.role === 'admin'
                  ? 'Upload resources and share lesson files, notes and materials with your students and clients.'
                  : 'Resources shared by your tutors and coaches will appear here.'}
            </div>
            {!searchQuery && (profile?.role === 'tutor' || profile?.role === 'coach' || profile?.role === 'admin') && (
              <a href="/dashboard/resources" className="btn btn-primary" style={{ marginTop: '1rem', textDecoration: 'none' }}>
                Go to My Resources to upload
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className={`file-grid ${viewMode === 'list' ? 'list-view' : ''}`}>
          {/* Folders */}
          {folders.map((folder) => (
            <TactileFolderCard
              key={folder.id}
              folder={folder}
              listView={viewMode === 'list'}
              subtitle={folder.owner_name}
              onClick={() => navigateToFolder(folder)}
            />
          ))}

          {/* Files */}
          {files.map((file) => {
            const supportsAi = file.file_type !== 'video' && !(file.mime_type || '').startsWith('video/');
            return (
              <div
                key={file.id}
                className="file-card"
                onClick={() => openViewer(file, file._aiNote ? 'ai' : 'content')}
              >
                <FileThumbnailStage file={file} compact={viewMode === 'list'} />

                <div className="file-card-body">
                  <div className="file-card-title" title={file.title}>{file.title}</div>
                  <div className="file-card-meta">
                    {file.uploader_name && (
                      <span className="file-card-uploader" title={file.uploader_name}>
                        {file.uploader_role === 'tutor' ? (
                          <GraduationCap size={12} />
                        ) : file.uploader_role === 'coach' ? (
                          <Users size={12} />
                        ) : (
                          <BookMarked size={12} />
                        )}
                        {file.uploader_name}
                      </span>
                    )}
                    {(file.file_size_bytes ?? 0) > 0 && (
                      <>
                        <span>&middot;</span>
                        <span>{formatFileSize(file.file_size_bytes)}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="tm-card-footer" onClick={(e) => e.stopPropagation()}>
                  {supportsAi ? (
                    <button
                      type="button"
                      className="tm-ai-summary-link"
                      onClick={() => openViewer(file, 'ai')}
                      title={file.ai_summary ? 'View AI Summary & Insights' : 'Generate AI Summary & Insights'}
                    >
                      <Sparkles size={13} />
                      AI Summary
                    </button>
                  ) : (
                    <span style={{ fontSize: '0.72rem', color: '#717971', textTransform: 'capitalize', fontWeight: 500 }}>
                      {file.file_type.replace('_', ' ')}
                    </span>
                  )}

                  <div className="tm-card-actions">
                    <button
                      type="button"
                      onClick={() => openViewer(file, 'content')}
                      title="Open in viewer"
                    >
                      <ExternalLink size={15} />
                    </button>
                    {file.file_url && (
                      <button
                        type="button"
                        onClick={() => handleDownload(file)}
                        title="Download file"
                        aria-label={`Download ${file.title}`}
                      >
                        <Download size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Resource & AI Viewer Window */}
      {viewingFile && (
        <ResourceViewerModal
          file={viewingFile}
          initialTab={viewerInitialTab}
          onClose={() => setViewingFile(null)}
          onFileUpdated={(updated) => {
            setFiles((prev) =>
              prev.map((f) =>
                f.id === updated.id ? { ...updated, _aiNote: f._aiNote } : f
              )
            );
            setViewingFile((prev) => (prev ? { ...updated, _aiNote: prev._aiNote } : null));
          }}
        />
      )}
    </div>
  );
}
