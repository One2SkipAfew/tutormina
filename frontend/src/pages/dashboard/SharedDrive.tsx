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
  Paperclip,
  Eye,
  ExternalLink,
  X,
} from 'lucide-react';
import { useToast } from '../../contexts/NotificationContext';
import ResourceViewerModal from '../../components/dashboard/ResourceViewerModal';
import {
  FileThumbnailStage,
  TactileFolderCard,
  isImageFile,
} from '../../components/dashboard/ResourceCardVisuals';
import '../../styles/shared-drive.css';

interface SharedFileWithAiNote extends SharedFile {
  _aiNote?: AiSessionNote;
}

const getIconForFileType = (type: FileType | string, size = 20) => {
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
  const [selectedFile, setSelectedFile] = useState<SharedFileWithAiNote | null>(null);
  const [viewingFile, setViewingFile] = useState<SharedFileWithAiNote | null>(null);
  const { showToast } = useToast();

  // Synchronous on purpose (see downloadFile): the save starts inside the tap, so phone browsers
  // don't block it as a non-user-initiated download.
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
        const notes = await getSessionNotes();
        setFolders([]);
        setFiles(
          notes.map((n): SharedFileWithAiNote => ({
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
            ai_insights: null,
            ai_key_topics: n.key_topics ?? null,
            ai_processed_at: n.created_at,
            created_at: n.created_at,
            updated_at: n.created_at,
            uploader_name: 'TutorMina AI',
            _aiNote: n,
          }))
        );
      } else if (currentFolderId === null && !searchQuery.trim() && !activeFilter) {
        // At root (unfiltered): show accessible root folders + unfiled files + any individually
        // shared file whose parent folder wasn't shared, keeping folder contents neatly grouped.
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
    setFolderPath(prev => [...prev, { id: folder.id, name: folder.name }]);
  };

  const navigateToBreadcrumb = (index: number) => {
    const target = folderPath[index];
    setCurrentFolderId(target.id);
    setFolderPath(prev => prev.slice(0, index + 1));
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
          onChange={e => setSearchQuery(e.target.value)}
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
        {FILE_TYPE_FILTERS.map(f => (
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
            setFolderPath([{ id: null, name: 'SharedDrive' }, { id: 'ai-notes', name: 'AI Insights & Summaries' }]);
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
                  {FILE_TYPE_FILTERS.find(f => f.value === activeFilter)?.label}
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
          <div className="empty-state-icon"><Loader size={40} className="spin" color="#265336" /></div>
          <div className="empty-state-title">Loading resources...</div>
        </div>
      ) : folders.length === 0 && files.length === 0 ? (
        <div className="content-panel">
          <div className="empty-state">
            <div className="empty-state-icon"><FolderOpen size={46} color="#3E6B4C" /></div>
            <div className="empty-state-title">
              {searchQuery ? 'No results found' : 'Nothing here yet'}
            </div>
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
          {folders.map(folder => (
            <TactileFolderCard
              key={folder.id}
              folder={folder}
              listView={viewMode === 'list'}
              subtitle={folder.owner_name}
              onClick={() => navigateToFolder(folder)}
            />
          ))}

          {/* Files */}
          {files.map(file => (
            <div key={file.id} className="file-card" onClick={() => setSelectedFile(file)}>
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

              <div className="tm-card-footer" onClick={e => e.stopPropagation()}>
                {file.ai_summary ? (
                  <button
                    type="button"
                    className="tm-ai-summary-link"
                    onClick={() => setSelectedFile(file)}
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
                  {!file._aiNote && (
                    <button
                      type="button"
                      onClick={() => setViewingFile(file)}
                      title="Open in viewer"
                    >
                      <ExternalLink size={15} />
                    </button>
                  )}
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
          ))}
        </div>
      )}

      {/* File Detail Modal */}
      {selectedFile && (
        <div className="upload-modal-overlay" onClick={() => setSelectedFile(null)}>
          <div className="upload-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '640px' }}>
            <div className="upload-modal-header">
              <h3 className="upload-modal-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {getIconForFileType(selectedFile.file_type, 19)} {selectedFile.title}
              </h3>
              <button type="button" className="upload-modal-close" onClick={() => setSelectedFile(null)}>×</button>
            </div>
            <div className="upload-modal-body">
              {isImageFile(selectedFile) && selectedFile.file_url && (
                <div
                  style={{
                    marginBottom: '1.15rem',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    border: '1px solid #D5D2C8',
                    background: '#162019',
                    maxHeight: '280px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={selectedFile.file_url}
                    alt={selectedFile.title}
                    style={{ maxWidth: '100%', maxHeight: '280px', objectFit: 'contain', display: 'block' }}
                  />
                </div>
              )}

              {(selectedFile.file_size_bytes ?? 0) > 0 && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '0.65rem',
                    fontSize: '0.84rem',
                    marginBottom: '1.2rem',
                    padding: '0.85rem 1rem',
                    background: '#F4F1EA',
                    border: '1px solid #D5D2C8',
                    borderRadius: '10px',
                    color: '#151E17',
                  }}
                >
                  <div><strong>Type:</strong> <span style={{ textTransform: 'capitalize' }}>{selectedFile.file_type.replace('_', ' ')}</span></div>
                  <div><strong>Size:</strong> {formatFileSize(selectedFile.file_size_bytes)}</div>
                  <div><strong>Uploaded by:</strong> {selectedFile.uploader_name}</div>
                  <div><strong>Date:</strong> {new Date(selectedFile.created_at).toLocaleDateString()}</div>
                </div>
              )}

              {selectedFile.description && (
                <div style={{ marginBottom: '1.15rem' }}>
                  <strong style={{ fontSize: '0.84rem', color: '#151E17' }}>Description</strong>
                  <p style={{ fontSize: '0.85rem', color: '#454E46', marginTop: '0.25rem', lineHeight: 1.55 }}>
                    {selectedFile.description}
                  </p>
                </div>
              )}

              {selectedFile.ai_summary ? (
                <div className="ai-panel">
                  <div className="ai-panel-header">
                    <span className="ai-panel-icon"><Sparkles size={16} /></span>
                    <span className="ai-panel-title">AI Summary</span>
                  </div>
                  <div className="ai-panel-content">{selectedFile.ai_summary}</div>
                  {selectedFile.ai_key_topics && selectedFile.ai_key_topics.length > 0 && (
                    <div className="ai-panel-topics">
                      {selectedFile.ai_key_topics.map((topic, i) => (
                        <span key={i} className="ai-topic-tag">{topic}</span>
                      ))}
                    </div>
                  )}
                </div>
              ) : !selectedFile._aiNote ? (
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem' }}
                    onClick={() => {
                      setViewingFile(selectedFile);
                      setSelectedFile(null);
                    }}
                  >
                    <Eye size={16} /> View Resource &amp; Generate AI Summary
                  </button>
                </div>
              ) : null}

              {selectedFile._aiNote && (
                <div style={{ marginTop: '1.25rem', padding: '1.1rem', background: '#F4F1EA', borderRadius: '10px', border: '1px solid #D5D2C8' }}>
                  <h4 style={{ fontSize: '0.88rem', marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#151E17' }}>
                    <FileText size={16} color="#265336" /> Full Transcript
                  </h4>
                  <div style={{ fontSize: '0.84rem', color: '#454E46', maxHeight: '280px', overflowY: 'auto', whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
                    {selectedFile._aiNote.transcript || 'No transcript available.'}
                  </div>
                </div>
              )}
            </div>
            <div className="upload-modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              {!selectedFile._aiNote ? (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}
                  onClick={() => {
                    setViewingFile(selectedFile);
                    setSelectedFile(null);
                  }}
                >
                  <Eye size={15} /> Open in Viewer
                </button>
              ) : <span />}

              {selectedFile.file_url && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}
                  onClick={() => handleDownload(selectedFile)}
                >
                  <Download size={15} /> Download
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Resource Viewer Window */}
      {viewingFile && (
        <ResourceViewerModal
          file={viewingFile}
          onClose={() => setViewingFile(null)}
          onFileUpdated={updated => {
            setFiles(prev => prev.map(f => (f.id === updated.id ? updated : f)));
            setViewingFile(updated);
          }}
        />
      )}
    </div>
  );
}
