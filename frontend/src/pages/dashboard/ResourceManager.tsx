import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { createFolder, getFolders, deleteFolder, updateFolder, getFileAccessList, getFolderAccessList, setFileStudentShares, setFolderStudentShares, type ResourceAccessMember } from '../../lib/sharedDrive';
import { getFiles, uploadFile, deleteFile as deleteSharedFile, updateFile, downloadFile, inferFileType, validateFile, fileExtension, getAllProviderFolders, type FolderWithDisplayPath } from '../../lib/sharedDrive';
import { getMyStudents } from '../../lib/students';
import { getZoneColor, formatFileSize, getAllowedExtensionsForType, getProviderAudienceLabel, FILE_LIMITS } from '../../types/lms';
import type { Folder, SharedFile, FileType, FileVisibility } from '../../types/lms';
import { ClipboardList, FileText, Film, Edit3, Book, BookOpen, Mic, Eye, Edit2, Trash2, Download, X, FolderPlus, Upload, UploadCloud, FolderOpen, Users, GripVertical, LayoutGrid, List, Sparkles, Lock, Globe, Camera, Check, AlertCircle, Loader2 } from 'lucide-react';
import { FileThumbnailStage, TactileFolderCard, LocalFileUploadPreview, describeFileVisual, isImageFile } from '../../components/dashboard/ResourceCardVisuals';
import { useModal, useToast } from '../../contexts/NotificationContext';
import '../../styles/shared-drive.css';

const FILE_TYPE_FILTERS: { value: FileType | ''; label: string; icon: React.ReactNode }[] = [
  { value: '', label: 'All', icon: <ClipboardList size={16} /> },
  { value: 'document', label: 'Documents', icon: <FileText size={16} /> },
  { value: 'video', label: 'Videos', icon: <Film size={16} /> },
  { value: 'past_paper', label: 'Past Papers', icon: <Edit3 size={16} /> },
  { value: 'notes', label: 'Notes', icon: <Book size={16} /> },
  { value: 'course_material', label: 'Course Material', icon: <BookOpen size={16} /> },
  { value: 'recording', label: 'Recordings', icon: <Mic size={16} /> },
];

const MAX_FILES_PER_BATCH = 20;

// One accept list for every category: the picker must not hide a video just because the form
// currently says "Document" - the category is inferred from whatever gets picked.
const ALL_UPLOAD_ACCEPT = getAllowedExtensionsForType('other').join(',');

const FILE_TYPE_LABELS: Record<FileType, string> = {
  document: 'Document',
  video: 'Video',
  past_paper: 'Past paper',
  notes: 'Notes',
  course_material: 'Course material',
  recording: 'Recording',
  other: 'Image / other',
};

interface QueuedUpload {
  id: string;
  file: File;
  title: string;
  type: FileType;
  status: 'queued' | 'uploading' | 'done' | 'error';
  progress: number; // 0..1
  error?: string;
  /** Rejected before upload (too large / unsupported type). Skipped on upload until the type is changed. */
  invalid?: boolean;
}

const titleFromFilename = (name: string) => name.replace(/\.[^/.]+$/, '');

type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'none';

/** What the browser can actually render inline. Anything else (Office files, zips) gets a download card. */
function getPreviewKind(file: SharedFile): PreviewKind {
  const ext = fileExtension(file.storage_path || file.title);
  const mime = (file.mime_type || '').toLowerCase();
  if (isImageFile(file)) return 'image';
  if (mime.startsWith('video/') || (FILE_LIMITS.ALLOWED_VIDEO_TYPES as readonly string[]).includes(ext) || file.file_type === 'video') return 'video';
  if (mime.startsWith('audio/') || file.file_type === 'recording') return 'audio';
  if (ext === '.pdf' || mime.includes('pdf')) return 'pdf';
  if (ext === '.txt' || ext === '.md' || mime.startsWith('text/')) return 'text';
  return 'none';
}

export default function ResourceManager() {
  const { profile } = useAuth();
  const role = profile?.role ?? 'customer';
  const zone = getZoneColor(role);
  const audienceSingular = getProviderAudienceLabel(role, false);
  const audiencePlural = getProviderAudienceLabel(role, true);
  const audienceLower = audienceSingular.toLowerCase();
  const audiencePluralLower = audiencePlural.toLowerCase();

  // State
  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<SharedFile[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<{ id: string | null; name: string }[]>([
    { id: null, name: 'My Resources' }
  ]);
  const [loading, setLoading] = useState(true);
  // Managing a file takes up to five actions (preview, download, share, edit, delete), which need
  // a full-width row to be tappable. So on a phone the list is the default; the grid is a tap away.
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() =>
    window.matchMedia('(max-width: 640px)').matches ? 'list' : 'grid'
  );
  const [activeFilter, setActiveFilter] = useState<FileType | ''>('');

  // Modals
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderDesc, setNewFolderDesc] = useState('');
  const [viewingFile, setViewingFile] = useState<SharedFile | null>(null);
  const [noteContent, setNoteContent] = useState<string | null>(null);

  // Share Folder / Share File Modal
  const [shareTarget, setShareTarget] = useState<{ kind: 'folder'; folder: Folder } | { kind: 'file'; file: SharedFile } | null>(null);
  const [shareRecipients, setShareRecipients] = useState<{
    student_id: string;
    student_name: string;
    email: string;
    avatar_url: string | null;
    has_grant_all: boolean;
    has_folder_grant: boolean;
  }[]>([]);
  const [selectedShareIds, setSelectedShareIds] = useState<Set<string>>(new Set());
  const [publishOnShare, setPublishOnShare] = useState(true);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareSaving, setShareSaving] = useState(false);

  useEffect(() => {
    // Only genuine text files are fetched as text. (A "notes" file can also be a PDF or Word doc,
    // and reading those as text produces binary garbage.)
    if (viewingFile && getPreviewKind(viewingFile) === 'text') {
      if (!viewingFile.file_url) {
        setNoteContent('No file URL available.');
        return;
      }
      setNoteContent('Loading...');
      fetch(viewingFile.file_url)
        .then(res => res.text())
        .then(text => setNoteContent(text))
        .catch(() => setNoteContent('Failed to load note content.'));
    } else {
      setNoteContent(null);
    }
  }, [viewingFile]);

  const renderMarkdown = (md: string): string => {
    if (!md) return '';
    let html = md
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    html = html.replace(/^### (.*$)/gim, '<h3 style="margin-top: 1.5rem; margin-bottom: 0.5rem; color: #1e293b;">$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2 style="margin-top: 1.5rem; margin-bottom: 0.5rem; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.3rem;">$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1 style="margin-top: 1.5rem; margin-bottom: 0.5rem; color: #0f172a;">$1</h1>');
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
    html = html.replace(/^\s*[-*+]\s+(.*$)/gim, '<li style="margin-left: 1.5rem; margin-bottom: 0.25rem;">$1</li>');
    html = html.replace(/\n/g, '<br />');
    // Clean up <br /> around headers and lists
    html = html.replace(/(<\/h[1-3]>)\s*<br \/>/g, '$1');
    html = html.replace(/(<\/li>)\s*<br \/>/g, '$1');
    return html;
  };

  // Upload state. Several files can be queued at once (picking them one by one is painful on a
  // phone); each tracks its own progress so one failure doesn't lose the rest.
  const [uploadQueue, setUploadQueue] = useState<QueuedUpload[]>([]);
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadVisibility, setUploadVisibility] = useState<FileVisibility>('public');
  const [uploading, setUploading] = useState(false);
  const [uploadTargetFolder, setUploadTargetFolder] = useState<{ id: string | null; name: string } | null>(null);
  const [dropzoneDragging, setDropzoneDragging] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const { showModal } = useModal();
  const { showToast } = useToast();

  // Drag & Drop state (movable files/folders + file-on-file folder creation)
  const [draggedItem, setDraggedItem] = useState<{ kind: 'file' | 'folder'; id: string; title: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<{ kind: 'folder' | 'file' | 'breadcrumb'; id: string | null } | null>(null);
  const [externalDragOver, setExternalDragOver] = useState(false);
  const [mergeFilesPending, setMergeFilesPending] = useState<{ dragged: SharedFile; target: SharedFile } | null>(null);

  // Edit folder
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [editFolderName, setEditFolderName] = useState('');

  // Edit file
  const [editingFile, setEditingFile] = useState<SharedFile | null>(null);
  const [editFileTitle, setEditFileTitle] = useState('');
  const [editFileDesc, setEditFileDesc] = useState('');
  const [editFileType, setEditFileType] = useState<FileType>('document');
  const [editFileVisibility, setEditFileVisibility] = useState<FileVisibility>('public');
  const [updatingFile, setUpdatingFile] = useState(false);

  const zoneColor = zone === 'tutor' ? 'var(--zone-tutor)' : zone === 'coach' ? 'var(--zone-coach)' : 'var(--zone-student)';

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [folderData, fileData] = await Promise.all([
        getFolders(currentFolderId, profile.id, activeFilter || undefined),
        getFiles({ folderId: currentFolderId, uploadedBy: profile.id, fileType: activeFilter || undefined }),
      ]);
      setFolders(folderData);
      setFiles(fileData);
    } catch (err) {
      console.error('Failed to load resources:', err);
    } finally {
      setLoading(false);
    }
  }, [currentFolderId, profile, activeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openShareModal = async (target: { kind: 'folder'; folder: Folder } | { kind: 'file'; file: SharedFile }) => {
    setShareTarget(target);
    setPublishOnShare(true);
    setShareLoading(true);
    try {
      const [studentsRes, currentAccess] = await Promise.all([
        getMyStudents(),
        target.kind === 'folder'
          ? getFolderAccessList(target.folder.id)
          : getFileAccessList(target.file.id, target.file.folder_id),
      ]);

      const accessById = new Map<string, ResourceAccessMember>(
        currentAccess.map((a) => [a.student_id, a])
      );

      const mergedMap = new Map<string, {
        student_id: string;
        student_name: string;
        email: string;
        avatar_url: string | null;
        has_grant_all: boolean;
        has_folder_grant: boolean;
      }>();

      studentsRes.students.forEach((s) => {
        const acc = accessById.get(s.id);
        mergedMap.set(s.id, {
          student_id: s.id,
          student_name: `${s.first_name ?? ''} ${s.last_name ?? ''}`.trim() || s.email,
          email: s.email,
          avatar_url: s.avatar_url,
          has_grant_all: Boolean(acc?.has_grant_all),
          has_folder_grant: Boolean(acc?.has_folder_grant),
        });
      });

      currentAccess.forEach((acc) => {
        if (!mergedMap.has(acc.student_id)) {
          mergedMap.set(acc.student_id, {
            student_id: acc.student_id,
            student_name: acc.student_name,
            email: acc.email,
            avatar_url: acc.avatar_url,
            has_grant_all: acc.has_grant_all,
            has_folder_grant: acc.has_folder_grant,
          });
        }
      });

      const directIds = new Set(
        currentAccess.filter((a) => a.has_direct_grant).map((a) => a.student_id)
      );

      setShareRecipients(
        Array.from(mergedMap.values()).sort((a, b) => a.student_name.localeCompare(b.student_name))
      );
      setSelectedShareIds(directIds);
    } catch (err) {
      console.error('Failed to load sharing recipients:', err);
      showModal({
        type: 'error',
        title: 'Could Not Load Sharing Options',
        message: err instanceof Error ? err.message : 'Failed to load current sharing settings.',
        buttons: [{ label: 'OK', onClick: 'dismiss' }],
      });
    } finally {
      setShareLoading(false);
    }
  };

  const toggleShareRecipient = (studentId: string) => {
    setSelectedShareIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handleSaveSharing = async () => {
    if (!shareTarget) return;
    setShareSaving(true);
    try {
      const ids = Array.from(selectedShareIds);
      if (shareTarget.kind === 'folder') {
        const { publishedCount } = await setFolderStudentShares(shareTarget.folder.id, ids);
        const publishedNote = publishedCount > 0
          ? ` ${publishedCount} draft ${publishedCount === 1 ? 'file was' : 'files were'} published so ${ids.length === 1 ? 'they' : 'everyone'} can see the contents.`
          : '';
        showToast(
          'success',
          (ids.length > 0
            ? `Shared folder "${shareTarget.folder.name}" and its contents with ${ids.length} ${ids.length === 1 ? audienceLower : audiencePluralLower}.`
            : `Updated sharing for folder "${shareTarget.folder.name}".`) + publishedNote
        );
        loadData();
      } else {
        if (shareTarget.file.visibility === 'private' && publishOnShare && ids.length > 0) {
          const updated = await updateFile(shareTarget.file.id, { visibility: 'students_only' });
          setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        }
        await setFileStudentShares(shareTarget.file.id, ids);
        showToast(
          'success',
          ids.length > 0
            ? `Shared "${shareTarget.file.title}" with ${ids.length} ${ids.length === 1 ? audienceLower : audiencePluralLower}.`
            : `Updated sharing for "${shareTarget.file.title}".`
        );
      }
      setShareTarget(null);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Sharing Update Failed',
        message: err instanceof Error ? err.message : 'Could not save sharing changes.',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setShareSaving(false);
    }
  };

  // Navigate into folder
  const navigateToFolder = (folder: Folder) => {
    setCurrentFolderId(folder.id);
    setFolderPath(prev => [...prev, { id: folder.id, name: folder.name }]);
  };

  // Navigate to breadcrumb
  const navigateToBreadcrumb = (index: number) => {
    const target = folderPath[index];
    setCurrentFolderId(target.id);
    setFolderPath(prev => prev.slice(0, index + 1));
  };

  // Create folder (optionally grouping two dragged-together files into it)
  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      const folderName = newFolderName.trim();
      const created = await createFolder(folderName, currentFolderId, newFolderDesc || null, null, activeFilter || null);
      if (mergeFilesPending) {
        await Promise.all([
          updateFile(mergeFilesPending.dragged.id, { folder_id: created.id }),
          updateFile(mergeFilesPending.target.id, { folder_id: created.id }),
        ]);
        showToast('success', `Created "${folderName}" and moved 2 files into it.`);
        setMergeFilesPending(null);
      } else {
        showToast('success', `Created folder "${folderName}".`);
      }
      setShowNewFolder(false);
      setNewFolderName('');
      setNewFolderDesc('');
      loadData();
    } catch (err) {
      console.error('Failed to create folder:', err);
      showModal({
        type: 'error',
        title: 'Folder Creation Failed',
        message: err instanceof Error ? err.message : 'Could not create folder.',
        buttons: [{ label: 'OK', onClick: 'dismiss' }],
      });
    }
  };

  // Move an existing file into a folder (or root when targetFolderId === null)
  const moveFileIntoFolder = async (fileId: string, targetFolderId: string | null, targetName: string) => {
    const file = files.find(f => f.id === fileId);
    if (!file || file.folder_id === targetFolderId) return;
    setFiles(prev => prev.filter(f => f.id !== fileId));
    if (targetFolderId) {
      setFolders(prev => prev.map(f => f.id === targetFolderId ? { ...f, file_count: (f.file_count ?? 0) + 1 } : f));
    }
    try {
      await updateFile(fileId, { folder_id: targetFolderId });
      showToast('success', `Moved "${file.title}" into "${targetName}".`);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Move Failed',
        message: err instanceof Error ? err.message : 'Could not move file.',
        buttons: [{ label: 'OK', onClick: 'dismiss' }],
      });
      loadData();
    }
  };

  // Move an existing folder into another folder (or root when targetFolderId === null)
  const moveFolderIntoFolder = async (folderId: string, targetFolderId: string | null, targetName: string) => {
    if (folderId === targetFolderId) return;
    const folder = folders.find(f => f.id === folderId);
    if (!folder || folder.parent_folder_id === targetFolderId) return;
    setFolders(prev =>
      prev
        .filter(f => f.id !== folderId)
        .map(f => (targetFolderId && f.id === targetFolderId ? { ...f, subfolder_count: (f.subfolder_count ?? 0) + 1 } : f))
    );
    try {
      await updateFolder(folderId, { parent_folder_id: targetFolderId });
      showToast('success', `Moved "${folder.name}" into "${targetName}".`);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Move Failed',
        message: err instanceof Error ? err.message : 'Could not move folder.',
        buttons: [{ label: 'OK', onClick: 'dismiss' }],
      });
      loadData();
    }
  };

  // ---- Upload queue ----

  const buildQueueItem = (file: File): QueuedUpload => {
    const type = inferFileType(file, activeFilter);
    const problem = validateFile(file, type);
    return {
      id: crypto.randomUUID(),
      file,
      title: titleFromFilename(file.name),
      type,
      status: problem ? 'error' : 'queued',
      progress: 0,
      error: problem ?? undefined,
      invalid: Boolean(problem),
    };
  };

  // Adds files to the queue (skipping ones already queued), inferring a title and category for each.
  const addFilesToQueue = (incoming: File[]) => {
    if (incoming.length === 0) return;
    const known = new Set(uploadQueue.map(q => `${q.file.name}:${q.file.size}:${q.file.lastModified}`));
    const fresh = incoming.filter(f => !known.has(`${f.name}:${f.size}:${f.lastModified}`));
    const room = MAX_FILES_PER_BATCH - uploadQueue.length;
    if (fresh.length > room) {
      showToast('info', `You can upload up to ${MAX_FILES_PER_BATCH} files at a time. The rest were skipped.`);
    }
    if (room <= 0) return;
    setUploadQueue(prev => [...prev, ...fresh.slice(0, room).map(buildQueueItem)]);
  };

  const patchQueueItem = (id: string, patch: Partial<QueuedUpload>) =>
    setUploadQueue(prev => prev.map(q => (q.id === id ? { ...q, ...patch } : q)));

  // Changing the category can make an unsupported file valid (or vice versa), so re-check it.
  const changeQueueItemType = (id: string, type: FileType) =>
    setUploadQueue(prev => prev.map(q => {
      if (q.id !== id) return q;
      const problem = validateFile(q.file, type);
      return { ...q, type, status: problem ? 'error' : 'queued', error: problem ?? undefined, invalid: Boolean(problem) };
    }));

  const removeFromQueue = (id: string) => setUploadQueue(prev => prev.filter(q => q.id !== id));

  const openUploadDialog = (files: File[] = [], targetFolder: { id: string | null; name: string } | null = null) => {
    setUploadQueue(files.slice(0, MAX_FILES_PER_BATCH).map(buildQueueItem));
    setUploadTargetFolder(targetFolder);
    setShowUpload(true);
  };

  const closeUploadDialog = () => {
    if (uploading) return; // use "Cancel upload" so an in-flight upload is never dropped by a stray tap
    setShowUpload(false);
    setUploadTargetFolder(null);
    setUploadQueue([]);
    setUploadDesc('');
    setUploadVisibility('public');
  };

  const getDraggedPayload = (e: React.DragEvent): { kind: 'file' | 'folder'; id: string } | null => {
    if (draggedItem) return { kind: draggedItem.kind, id: draggedItem.id };
    try {
      const raw = e.dataTransfer.getData('application/x-tutormina-item');
      if (raw) return JSON.parse(raw) as { kind: 'file' | 'folder'; id: string };
    } catch {
      // Ignore malformed transfer data
    }
    return null;
  };

  const isExternalFileDrag = (e: React.DragEvent) =>
    !draggedItem &&
    !e.dataTransfer.types.includes('application/x-tutormina-item') &&
    e.dataTransfer.types.includes('Files');

  const handleDragEnd = () => {
    setDraggedItem(null);
    setDropTarget(null);
    setExternalDragOver(false);
  };

  // Delete folder
  const handleDeleteFolder = (folderId: string) => {
    showModal({
      type: 'warning',
      title: 'Delete Folder',
      message: 'Delete this folder and all its contents?',
      buttons: [
        { label: 'Cancel', variant: 'outline', onClick: 'dismiss' },
        {
          label: 'Delete',
          onClick: async () => {
            try {
              await deleteFolder(folderId);
              loadData();
            } catch (err) {
              console.error('Failed to delete folder:', err);
            }
          }
        }
      ]
    });
  };

  // Rename folder
  const handleRenameFolder = async () => {
    if (!editingFolder || !editFolderName.trim()) return;
    try {
      await updateFolder(editingFolder.id, { name: editFolderName.trim() });
      setEditingFolder(null);
      loadData();
    } catch (err) {
      console.error('Failed to rename folder:', err);
    }
  };

  // Uploads every queued file in turn. Failures stay in the queue with their reason so they can be
  // retried (or removed) without redoing the files that already succeeded.
  const handleUpload = async () => {
    const uploadable = uploadQueue.filter(q => q.status !== 'done' && !q.invalid);
    if (uploadable.length === 0 || uploadable.some(q => !q.title.trim())) return;

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploading(true);

    const folderId = (uploadTargetFolder ? uploadTargetFolder.id : currentFolderId) || undefined;
    const single = uploadQueue.length === 1;
    let succeeded = 0;
    let failed = 0;
    let cancelled = false;

    for (const item of uploadable) {
      patchQueueItem(item.id, { status: 'uploading', progress: 0, error: undefined });
      try {
        await uploadFile(
          item.file,
          {
            title: item.title.trim(),
            description: single ? uploadDesc || undefined : undefined,
            file_type: item.type,
            folder_id: folderId,
            visibility: uploadVisibility,
          },
          { signal: controller.signal, onProgress: (fraction) => patchQueueItem(item.id, { progress: fraction }) },
        );
        patchQueueItem(item.id, { status: 'done', progress: 1 });
        succeeded++;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          patchQueueItem(item.id, { status: 'queued', progress: 0 });
          cancelled = true;
          break;
        }
        patchQueueItem(item.id, { status: 'error', error: err instanceof Error ? err.message : 'Upload failed' });
        failed++;
      }
    }

    uploadAbortRef.current = null;
    setUploading(false);
    if (succeeded > 0) loadData();

    if (cancelled) {
      showToast('info', succeeded > 0 ? `Upload cancelled. ${succeeded} file${succeeded === 1 ? '' : 's'} already uploaded.` : 'Upload cancelled.');
    } else if (failed === 0) {
      showToast('success', succeeded === 1 ? 'File uploaded.' : `${succeeded} files uploaded.`);
      setShowUpload(false);
      setUploadTargetFolder(null);
      setUploadQueue([]);
      setUploadDesc('');
      setUploadVisibility('public');
    } else {
      showToast('warning', `${succeeded} uploaded, ${failed} failed. Review the files below and retry.`);
    }
  };

  const cancelUpload = () => uploadAbortRef.current?.abort();

  const uploadableItems = uploadQueue.filter(q => q.status !== 'done' && !q.invalid);
  const hasFailedUploads = uploadQueue.some(q => q.status === 'error' && !q.invalid);
  const doneCount = uploadQueue.filter(q => q.status === 'done').length;
  const uploadableTotal = uploadQueue.filter(q => !q.invalid).length; // files rejected up front never count
  const canUpload = !uploading && uploadableItems.length > 0 && uploadableItems.every(q => q.title.trim().length > 0);

  // Delete file
  const handleDeleteFile = (fileId: string) => {
    showModal({
      type: 'warning',
      title: 'Delete File',
      message: 'Delete this file permanently?',
      buttons: [
        { label: 'Cancel', variant: 'outline', onClick: 'dismiss' },
        {
          label: 'Delete',
          onClick: async () => {
            try {
              await deleteSharedFile(fileId);
              loadData();
            } catch (err) {
              console.error('Failed to delete file:', err);
            }
          }
        }
      ]
    });
  };

  // Update file
  const handleUpdateFile = async () => {
    if (!editingFile || !editFileTitle.trim()) return;
    setUpdatingFile(true);
    try {
      await updateFile(editingFile.id, {
        title: editFileTitle.trim(),
        description: editFileDesc || null,
        file_type: editFileType,
        visibility: editFileVisibility,
        folder_id: editFileFolderId,
      });
      setEditingFile(null);
      loadData();
    } catch (err) {
      showModal({ type: 'error', title: 'Update Failed', message: err instanceof Error ? err.message : 'Update failed', buttons: [{ label: 'OK', onClick: 'dismiss' }] });
    } finally {
      setUpdatingFile(false);
    }
  };

  // File input handler
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    addFilesToQueue(Array.from(e.target.files ?? []));
    e.target.value = ''; // lets the same file be picked again after removing it
  };

  // Synchronous: the save starts inside the tap, which phone browsers require to allow it.
  const handleDownload = (file: SharedFile) => {
    try {
      downloadFile(file);
    } catch (err) {
      console.error('Download failed:', err);
      showToast('error', 'Could not start the download. Please try again.');
    }
  };

  // Touch devices can't drag & drop, so moving a file between folders is offered as a picker in
  // the Edit dialog.
  const [moveTargets, setMoveTargets] = useState<FolderWithDisplayPath[]>([]);
  const [editFileFolderId, setEditFileFolderId] = useState<string | null>(null);

  const openEditFile = (file: SharedFile) => {
    setEditingFile(file);
    setEditFileTitle(file.title);
    setEditFileDesc(file.description || '');
    setEditFileType(file.file_type);
    setEditFileVisibility(file.visibility);
    setEditFileFolderId(file.folder_id ?? null);
  };

  useEffect(() => {
    if (!editingFile || !profile) return;
    let cancelled = false;
    getAllProviderFolders(profile.id)
      .then(list => { if (!cancelled) setMoveTargets(list); })
      .catch(err => console.error('Failed to load folders for the move picker:', err));
    return () => { cancelled = true; };
  }, [editingFile, profile]);



  return (
    <div className="animate-slide-up">
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title">
          <span style={{display:'flex',alignItems:'center',gap:'0.5rem'}}><FolderOpen size={28} /> My Resources</span>
        </h1>
        <p className="dashboard-page-subtitle">
          Organise your {role === 'coach' ? 'coaching' : 'teaching'} materials into folders. {audiencePlural} will see resources you share.
        </p>
      </div>

      {/* Filters */}
      <div className="drive-filters">
        {FILE_TYPE_FILTERS.map(f => (
          <button
            key={f.value}
            className={`drive-filter-chip ${activeFilter === f.value ? 'active' : ''}`}
            onClick={() => {
              setActiveFilter(f.value as FileType | '');
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>{f.icon} {f.label}</span>
          </button>
        ))}
      </div>

      {/* Controls */}
      <div className="drive-controls">
        <div className="drive-controls-left">
          {/* Breadcrumb (also accepts drops to move items up a level) */}
          <div className="drive-path">
            {folderPath.map((crumb, i) => {
              const isCurrent = i === folderPath.length - 1;
              const isCrumbDropTarget = !isCurrent && dropTarget?.kind === 'breadcrumb' && dropTarget.id === crumb.id;
              return (
                <span key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  {i > 0 && <span className="drive-path-separator">›</span>}
                  <span
                    className={`drive-path-item ${isCurrent ? 'current' : ''} ${isCrumbDropTarget ? 'drop-target' : ''}`}
                    onClick={() => navigateToBreadcrumb(i)}
                    onDragOver={e => {
                      if (isCurrent) return;
                      if (!draggedItem && !e.dataTransfer.types.includes('application/x-tutormina-item')) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDropTarget({ kind: 'breadcrumb', id: crumb.id });
                    }}
                    onDragLeave={() => {
                      if (dropTarget?.kind === 'breadcrumb' && dropTarget.id === crumb.id) setDropTarget(null);
                    }}
                    onDrop={e => {
                      if (isCurrent) return;
                      e.preventDefault();
                      const payload = getDraggedPayload(e);
                      setDropTarget(null);
                      setDraggedItem(null);
                      if (!payload) return;
                      if (payload.kind === 'file') {
                        moveFileIntoFolder(payload.id, crumb.id, crumb.name);
                      } else if (payload.kind === 'folder') {
                        moveFolderIntoFolder(payload.id, crumb.id, crumb.name);
                      }
                    }}
                    title={!isCurrent ? `Click to open or drop items here to move to ${crumb.name}` : undefined}
                  >
                    {crumb.name}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
        <div className="drive-controls-right">
          <button
            className="btn btn-outline"
            style={{ padding: '0.5rem 0.85rem', fontSize: '0.82rem' }}
            onClick={() => {
              setMergeFilesPending(null);
              setShowNewFolder(true);
            }}
          >
            <span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}><FolderPlus size={16} /> New Folder</span>
          </button>
          <button
            className="btn btn-primary"
            style={{ padding: '0.5rem 0.85rem', fontSize: '0.82rem', background: zoneColor }}
            onClick={() => openUploadDialog()}
          >
            <span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}><Upload size={16} /> Upload</span>
          </button>
          <div className="view-toggle">
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title="Grid view"
              aria-label="Grid view"
            ><LayoutGrid size={16} /></button>
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
              title="List view"
              aria-label="List view"
            ><List size={16} /></button>
          </div>
        </div>
      </div>

      {/* Drag & drop hint */}
      {!loading && (folders.length > 0 || files.length > 0) && (
        <div className="drive-dnd-hint">
          <GripVertical size={14} />
          <span>
            Tip: Drag any file onto a folder to move it, drop a file onto another file to create a new folder, or drop files from your device to upload.
          </span>
        </div>
      )}

      {/* Content */}
      <div
        className={externalDragOver ? 'resource-drop-zone-active' : ''}
        onDragOver={e => {
          if (isExternalFileDrag(e)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setExternalDragOver(true);
          }
        }}
        onDragLeave={e => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setExternalDragOver(false);
        }}
        onDrop={e => {
          if (isExternalFileDrag(e)) {
            e.preventDefault();
            setExternalDragOver(false);
            const droppedFiles = Array.from(e.dataTransfer.files ?? []);
            if (droppedFiles.length > 0) {
              openUploadDialog(droppedFiles, null);
            }
          }
        }}
      >
      {loading ? (
        <div className="empty-state">
          <div className="empty-state-icon">⏳</div>
          <div className="empty-state-title">Loading...</div>
        </div>
      ) : folders.length === 0 && files.length === 0 ? (
        <div className="content-panel">
          <div className="empty-state">
            <div className="empty-state-icon"><FolderOpen size={48} color="#94a3b8" /></div>
            <div className="empty-state-title">No resources yet</div>
            <div className="empty-state-text">
              Create a folder to organise your materials, upload a file, or drag and drop files right here.
            </div>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button className="btn btn-outline" onClick={() => { setMergeFilesPending(null); setShowNewFolder(true); }}>
                <span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}><FolderPlus size={16} /> New Folder</span>
              </button>
              <button className="btn btn-primary" onClick={() => openUploadDialog()} style={{ background: zoneColor }}>
                <span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}><Upload size={16} /> Upload</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className={`file-grid ${viewMode === 'list' ? 'list-view' : ''}`}>
          {/* Folders */}
          {folders.map(folder => {
            const isDragging = draggedItem?.kind === 'folder' && draggedItem.id === folder.id;
            const isDropTarget = dropTarget?.kind === 'folder' && dropTarget.id === folder.id;
            return (
              <TactileFolderCard
                key={folder.id}
                folder={folder}
                listView={viewMode === 'list'}
                draggable
                testId={`folder-card-${folder.id}`}
                isDragging={isDragging}
                isDropTarget={isDropTarget}
                dropBadgeText={draggedItem ? 'Drop to move here' : 'Drop to upload here'}
                dragGrip={<span className="card-drag-grip" aria-hidden="true"><GripVertical size={15} /></span>}
                onClick={() => navigateToFolder(folder)}
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('application/x-tutormina-item', JSON.stringify({ kind: 'folder', id: folder.id }));
                  setDraggedItem({ kind: 'folder', id: folder.id, title: folder.name });
                }}
                onDragEnd={handleDragEnd}
                onDragOver={e => {
                  if (draggedItem?.kind === 'folder' && draggedItem.id === folder.id) return;
                  if (draggedItem || e.dataTransfer.types.includes('application/x-tutormina-item') || e.dataTransfer.types.includes('Files')) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = isExternalFileDrag(e) ? 'copy' : 'move';
                    setDropTarget({ kind: 'folder', id: folder.id });
                  }
                }}
                onDragLeave={e => {
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  if (dropTarget?.kind === 'folder' && dropTarget.id === folder.id) setDropTarget(null);
                }}
                onDrop={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDropTarget(null);
                  setExternalDragOver(false);
                  if (isExternalFileDrag(e)) {
                    const droppedFiles = Array.from(e.dataTransfer.files ?? []);
                    if (droppedFiles.length > 0) {
                      openUploadDialog(droppedFiles, { id: folder.id, name: folder.name });
                    }
                    return;
                  }
                  const payload = getDraggedPayload(e);
                  setDraggedItem(null);
                  if (!payload) return;
                  if (payload.kind === 'file') {
                    moveFileIntoFolder(payload.id, folder.id, folder.name);
                  } else if (payload.kind === 'folder' && payload.id !== folder.id) {
                    moveFolderIntoFolder(payload.id, folder.id, folder.name);
                  }
                }}
                actions={
                  <>
                    {role !== 'customer' && (
                      <button
                        type="button"
                        onClick={() => openShareModal({ kind: 'folder', folder })}
                        title={`Share folder with ${audiencePluralLower}`}
                      ><Users size={14} /></button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFolder(folder);
                        setEditFolderName(folder.name);
                      }}
                      title="Rename folder"
                    ><Edit2 size={14} /></button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFolder(folder.id)}
                      title="Delete folder"
                    ><Trash2 size={14} /></button>
                  </>
                }
              />
            );
          })}

          {/* Files */}
          {files.map(file => {
            const isDragging = draggedItem?.kind === 'file' && draggedItem.id === file.id;
            const isMergeTarget = dropTarget?.kind === 'file' && dropTarget.id === file.id;
            const isDraft = file.visibility === 'private';
            return (
              <div
                key={file.id}
                draggable
                data-testid={`file-card-${file.id}`}
                className={`file-card ${isDragging ? 'is-dragging' : ''} ${isMergeTarget ? 'drop-target-merge' : ''}`}
                onClick={() => setViewingFile(file)}
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('application/x-tutormina-item', JSON.stringify({ kind: 'file', id: file.id }));
                  setDraggedItem({ kind: 'file', id: file.id, title: file.title });
                }}
                onDragEnd={handleDragEnd}
                onDragOver={e => {
                  // Only another file can be dropped onto a file to create a new folder
                  if (draggedItem && draggedItem.kind === 'file' && draggedItem.id !== file.id) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setDropTarget({ kind: 'file', id: file.id });
                  } else if (!draggedItem && e.dataTransfer.types.includes('application/x-tutormina-item')) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setDropTarget({ kind: 'file', id: file.id });
                  }
                }}
                onDragLeave={e => {
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  if (dropTarget?.kind === 'file' && dropTarget.id === file.id) setDropTarget(null);
                }}
                onDrop={e => {
                  const payload = getDraggedPayload(e);
                  if (!payload || payload.kind !== 'file' || payload.id === file.id) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setDropTarget(null);
                  setDraggedItem(null);
                  const draggedFile = files.find(f => f.id === payload.id);
                  if (!draggedFile) return;
                  setMergeFilesPending({ dragged: draggedFile, target: file });
                  setNewFolderName('');
                  setNewFolderDesc('');
                  setShowNewFolder(true);
                }}
              >
                <FileThumbnailStage file={file} compact={viewMode === 'list'} />

                <div className="file-card-body">
                  <div className="file-card-title" title={file.title}>{file.title}</div>
                  <div className="file-card-meta">
                    <span>{formatFileSize(file.file_size_bytes)}</span>
                    <span>&middot;</span>
                    <span>{new Date(file.created_at).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="tm-card-footer" onClick={e => e.stopPropagation()}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                    <span className={`tm-status-pill ${isDraft ? 'tm-status-draft' : 'tm-status-published'}`}>
                      {isDraft ? <Lock size={10} /> : <Globe size={10} />}
                      {isDraft ? 'Draft' : 'Published'}
                    </span>
                    {file.ai_summary && (
                      <span className="tm-ai-summary-link" title="AI Summary generated">
                        <Sparkles size={12} />
                      </span>
                    )}
                  </div>

                  <div className="tm-card-actions">
                    <button
                      type="button"
                      onClick={() => setViewingFile(file)}
                      title="Preview file"
                    ><Eye size={15} /></button>
                    {role !== 'customer' && (
                      <button
                        type="button"
                        onClick={() => openShareModal({ kind: 'file', file })}
                        title={`Share with ${audiencePluralLower}`}
                      ><Users size={15} /></button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownload(file)}
                      title="Download"
                      aria-label={`Download ${file.title}`}
                    ><Download size={15} /></button>
                    <button
                      type="button"
                      onClick={() => openEditFile(file)}
                      title="Edit details or move to a folder"
                      aria-label={`Edit ${file.title}`}
                    ><Edit2 size={15} /></button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => handleDeleteFile(file.id)}
                      title="Delete file"
                    ><Trash2 size={15} /></button>
                  </div>
                </div>

                {isMergeTarget && (
                  <span className="drop-target-badge">Drop to create folder</span>
                )}
              </div>
            );
          })}
        </div>
      )}
      </div>

      
            {/* File Preview Modal */}
      {viewingFile && (() => {
        const kind = getPreviewKind(viewingFile);
        const ModalIcon = describeFileVisual(viewingFile).Icon;
        return (
          <div className="upload-modal-overlay viewer-overlay" onClick={() => setViewingFile(null)}>
            <div className="upload-modal viewer-modal" onClick={e => e.stopPropagation()}>
              <div className="upload-modal-header viewer-header">
                <div className="viewer-header-info">
                  <div className="viewer-header-icon"><ModalIcon size={19} /></div>
                  <div style={{ minWidth: 0 }}>
                    <h3 className="viewer-header-title">{viewingFile.title}</h3>
                    <p className="viewer-header-meta">{formatFileSize(viewingFile.file_size_bytes)} &middot; {new Date(viewingFile.created_at).toLocaleDateString()}</p>
                  </div>
                </div>
                <button className="upload-modal-close" onClick={() => setViewingFile(null)} aria-label="Close"><X size={20} /></button>
              </div>

              <div className="upload-modal-body viewer-body">
                {kind === 'image' && viewingFile.file_url ? (
                  <div className="viewer-stage viewer-stage-dark">
                    <img src={viewingFile.file_url} alt={viewingFile.title} className="viewer-image" />
                  </div>
                ) : kind === 'text' && noteContent ? (
                  <div
                    className="viewer-text"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(noteContent) }}
                  />
                ) : kind === 'video' ? (
                  <video src={viewingFile.file_url || undefined} controls playsInline preload="metadata" className="viewer-video" />
                ) : kind === 'audio' ? (
                  <div className="viewer-stage">
                    <audio src={viewingFile.file_url || undefined} controls preload="metadata" style={{ width: '100%', maxWidth: '500px' }} />
                  </div>
                ) : kind === 'pdf' ? (
                  <>
                    <iframe src={viewingFile.file_url || undefined} className="viewer-frame" title={viewingFile.title} />
                    {/* Phone browsers show only the first PDF page inside an iframe and can't scroll it. */}
                    <a className="viewer-open-full" href={viewingFile.file_url || undefined} target="_blank" rel="noopener noreferrer">
                      Open full PDF to read every page
                    </a>
                  </>
                ) : (
                  // Word / PowerPoint / Excel / zip etc. can't be rendered by a browser, so say so
                  // plainly and put the Download button front and centre instead of a blank frame.
                  <div className="viewer-stage viewer-no-preview">
                    <div className="viewer-header-icon viewer-no-preview-icon"><ModalIcon size={30} /></div>
                    <div className="viewer-no-preview-title">No preview for this file type</div>
                    <div className="viewer-no-preview-text">Download it to open it in the right app.</div>
                    <button type="button" className="btn btn-primary" onClick={() => handleDownload(viewingFile)}>
                      <Download size={16} /> Download
                    </button>
                  </div>
                )}
              </div>

              <div className="upload-modal-footer viewer-footer">
                <button className="btn btn-outline viewer-back" onClick={() => setViewingFile(null)}>
                  Back to Resources
                </button>

                <div className="viewer-actions">
                  <button className="btn btn-outline viewer-act viewer-act-download" onClick={() => handleDownload(viewingFile)}>
                    <Download size={16} /> Download
                  </button>
                  <button className="btn btn-outline viewer-act viewer-act-edit" onClick={() => { const f = viewingFile; setViewingFile(null); openEditFile(f); }}>
                    <Edit2 size={16} /> Edit
                  </button>
                  <button
                    className="btn btn-outline viewer-act viewer-act-delete"
                    onClick={() => {
                      handleDeleteFile(viewingFile.id);
                      setViewingFile(null);
                    }}
                  >
                    <Trash2 size={16} /> Delete
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

{/* New Folder Modal */}

      {showNewFolder && (
        <div className="upload-modal-overlay" onClick={() => { setShowNewFolder(false); setMergeFilesPending(null); }}>
          <div className="upload-modal new-folder-modal" onClick={e => e.stopPropagation()}>
            <div className="upload-modal-header">
              <h3 className="upload-modal-title">
                <span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}>
                  <FolderPlus size={16} /> {mergeFilesPending ? 'Create Folder from Files' : 'New Folder'}
                </span>
              </h3>
              <button className="upload-modal-close" onClick={() => { setShowNewFolder(false); setMergeFilesPending(null); }}>×</button>
            </div>
            <div className="upload-modal-body">
              {mergeFilesPending && (
                <div style={{ marginBottom: '1rem', padding: '0.65rem 0.8rem', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '0.8rem', color: '#475569' }}>
                  <div style={{ fontWeight: 600, color: '#0f172a', marginBottom: '0.25rem' }}>Files that will be moved into this folder:</div>
                  <div>• {mergeFilesPending.dragged.title}</div>
                  <div>• {mergeFilesPending.target.title}</div>
                </div>
              )}
              <div className="upload-form-group">
                <label className="upload-form-label">Folder Name</label>
                <input
                  className="upload-form-input"
                  type="text"
                  value={newFolderName}
                  onChange={e => setNewFolderName(e.target.value)}
                  placeholder={role === 'coach' ? 'e.g. Executive Leadership Toolkit' : 'e.g. Mathematics Grade 12'}
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleCreateFolder()}
                />
              </div>
              <div className="upload-form-group">
                <label className="upload-form-label">Description (optional)</label>
                <input
                  className="upload-form-input"
                  type="text"
                  value={newFolderDesc}
                  onChange={e => setNewFolderDesc(e.target.value)}
                  placeholder="Brief description of this folder's contents"
                />
              </div>
            </div>
            <div className="upload-modal-footer">
              <button className="btn btn-outline" onClick={() => { setShowNewFolder(false); setMergeFilesPending(null); }} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateFolder}
                disabled={!newFolderName.trim()}
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', background: zoneColor }}
              >
                {mergeFilesPending ? 'Create & Move Files' : 'Create Folder'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Folder Modal */}
      {editingFolder && (
        <div className="upload-modal-overlay" onClick={() => setEditingFolder(null)}>
          <div className="upload-modal new-folder-modal" onClick={e => e.stopPropagation()}>
            <div className="upload-modal-header">
              <h3 className="upload-modal-title"><span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}><Edit2 size={20} /> Rename Folder</span></h3>
              <button className="upload-modal-close" onClick={() => setEditingFolder(null)}>×</button>
            </div>
            <div className="upload-modal-body">
              <div className="upload-form-group">
                <label className="upload-form-label">Folder Name</label>
                <input
                  className="upload-form-input"
                  type="text"
                  value={editFolderName}
                  onChange={e => setEditFolderName(e.target.value)}
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleRenameFolder()}
                />
              </div>
            </div>
            <div className="upload-modal-footer">
              <button className="btn btn-outline" onClick={() => setEditingFolder(null)} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleRenameFolder}
                disabled={!editFolderName.trim()}
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', background: zoneColor }}
              >
                Rename
              </button>
            </div>
          </div>
        </div>
      )}

            {/* Upload File Modal */}
      {showUpload && (
        <div className="upload-modal-overlay" onClick={closeUploadDialog}>
          <div className="upload-modal" onClick={e => e.stopPropagation()}>
            <div className="upload-modal-header">
              <h3 className="upload-modal-title">
                <span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}>
                  <Upload size={16} /> {uploadQueue.length > 1 ? `Upload ${uploadQueue.length} files` : 'Upload File'}{uploadTargetFolder ? ` to "${uploadTargetFolder.name}"` : ''}
                </span>
              </h3>
              <button className="upload-modal-close" onClick={closeUploadDialog} disabled={uploading} aria-label="Close">×</button>
            </div>
            <div className="upload-modal-body">

              {/* Pickers: one for any file(s), one that opens the camera on phones/tablets */}
              <label
                className={`upload-dropzone ${uploadQueue.length > 0 ? 'compact' : ''} ${dropzoneDragging ? 'dragging' : ''}`}
                onDragOver={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDropzoneDragging(true);
                }}
                onDragLeave={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDropzoneDragging(false);
                }}
                onDrop={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDropzoneDragging(false);
                  if (!uploading) addFilesToQueue(Array.from(e.dataTransfer.files ?? []));
                }}
              >
                <input
                  type="file"
                  multiple
                  accept={ALL_UPLOAD_ACCEPT}
                  style={{ display: 'none' }}
                  onChange={handleFileSelect}
                  disabled={uploading}
                />
                {uploadQueue.length === 0 ? (
                  <>
                    <div className="upload-dropzone-icon"><UploadCloud size={34} /></div>
                    <div className="upload-dropzone-text">
                      <strong>Tap to choose files</strong>
                      <span className="upload-drag-hint"> or drag and drop them here</span>
                    </div>
                    <div className="upload-dropzone-hint">
                      Up to {MAX_FILES_PER_BATCH} files at once &middot; documents, images, audio &amp; video
                      <br />
                      Max 100 MB each (500 MB for video &amp; recordings)
                    </div>
                  </>
                ) : (
                  <div className="upload-dropzone-text upload-dropzone-compact-row">
                    <UploadCloud size={18} /> <strong>Add more files</strong>
                  </div>
                )}
              </label>

              <label className={`upload-camera-btn ${uploading ? 'disabled' : ''}`}>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  onChange={handleFileSelect}
                  disabled={uploading}
                />
                <Camera size={18} /> Take a photo or scan a page
              </label>

              {/* Selected file(s) */}
              {uploadQueue.length === 1 && (() => {
                const only = uploadQueue[0];
                return (
                  <div className="upload-single">
                    <LocalFileUploadPreview file={only.file} fileType={only.type} />
                    {only.status === 'uploading' && (
                      <div className="upload-progress">
                        <div className="upload-progress-bar"><div className="upload-progress-fill" style={{ width: `${Math.round(only.progress * 100)}%` }} /></div>
                        <div className="upload-progress-text">{Math.round(only.progress * 100)}%</div>
                      </div>
                    )}
                    {only.error && <div className="upload-queue-error" role="alert">{only.error}</div>}
                    {!uploading && (
                      <button type="button" className="upload-remove-link" onClick={() => removeFromQueue(only.id)}>
                        <X size={14} /> Remove file
                      </button>
                    )}
                  </div>
                );
              })()}

              {uploadQueue.length > 1 && (
                <ul className="upload-queue">
                  {uploadQueue.map(item => (
                    <li key={item.id} className={`upload-queue-item ${item.status}`}>
                      <div className="upload-queue-icon" aria-hidden="true">
                        {item.status === 'uploading' ? <Loader2 size={18} className="spin" />
                          : item.status === 'done' ? <Check size={18} />
                          : item.status === 'error' ? <AlertCircle size={18} />
                          : <FileText size={18} />}
                      </div>
                      <div className="upload-queue-info">
                        <div className="upload-queue-name" title={item.file.name}>{item.file.name}</div>
                        <div className="upload-queue-meta">
                          {formatFileSize(item.file.size)} &middot; {FILE_TYPE_LABELS[item.type]}
                        </div>
                        {item.status === 'uploading' && (
                          <div className="upload-progress-bar" style={{ marginTop: '0.35rem' }}>
                            <div className="upload-progress-fill" style={{ width: `${Math.round(item.progress * 100)}%` }} />
                          </div>
                        )}
                        {item.error && <div className="upload-queue-error" role="alert">{item.error}</div>}
                      </div>
                      {!uploading && item.status !== 'done' && (
                        <button type="button" className="upload-queue-remove" onClick={() => removeFromQueue(item.id)} aria-label={`Remove ${item.file.name}`}>
                          <X size={16} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {uploadQueue.length > 0 && (
                <>
                  {uploadQueue.length === 1 && (
                    <>
                      <div className="upload-form-group">
                        <label className="upload-form-label">Title</label>
                        <input
                          className="upload-form-input"
                          type="text"
                          value={uploadQueue[0].title}
                          onChange={e => patchQueueItem(uploadQueue[0].id, { title: e.target.value })}
                          placeholder="e.g. Chapter 5 Notes — Trigonometry"
                          disabled={uploading}
                        />
                      </div>

                      <div className="upload-form-group">
                        <label className="upload-form-label">Description (optional)</label>
                        <textarea
                          className="upload-form-textarea"
                          value={uploadDesc}
                          onChange={e => setUploadDesc(e.target.value)}
                          placeholder="Briefly describe this resource..."
                          rows={3}
                          disabled={uploading}
                        />
                      </div>
                    </>
                  )}

                  <div className="upload-form-row">
                    {uploadQueue.length === 1 && (
                      <div className="upload-form-group">
                        <label className="upload-form-label">File Type</label>
                        <select
                          className="upload-form-select"
                          value={uploadQueue[0].type}
                          onChange={e => changeQueueItemType(uploadQueue[0].id, e.target.value as FileType)}
                          disabled={uploading}
                        >
                          <option value="document">Document (PDF, Word, Slides, Images)</option>
                          <option value="video">Video</option>
                          <option value="past_paper">Past Paper / Worksheet</option>
                          <option value="notes">Study Notes</option>
                          <option value="course_material">Course Material / Guide</option>
                          <option value="recording">Audio Recording</option>
                          <option value="other">Image / Diagram / Other</option>
                        </select>
                      </div>
                    )}
                    <div className="upload-form-group">
                      <label className="upload-form-label">Visibility{uploadQueue.length > 1 ? ' (for all files)' : ''}</label>
                      <select className="upload-form-select" value={uploadVisibility} onChange={e => setUploadVisibility(e.target.value as FileVisibility)} disabled={uploading}>
                        <option value="private">🔒 Draft (Only you can see this)</option>
                        <option value="students_only">📖 Published (Your {audiencePlural} Only)</option>
                        <option value="tutors_coaches_only">🎓 Published (Tutors & Coaches Only)</option>
                        <option value="public">🌍 Published (Everyone)</option>
                      </select>
                    </div>
                  </div>

                  {uploadQueue.length > 1 && (
                    <p className="upload-batch-note">
                      Each file is named after its filename and sorted into the right type automatically. You can rename any of them afterwards with Edit.
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="upload-modal-footer">
              {uploading ? (
                <button className="btn btn-outline" onClick={cancelUpload} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                  Cancel upload
                </button>
              ) : (
                <button className="btn btn-outline" onClick={closeUploadDialog} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                  Cancel
                </button>
              )}
              <button
                className="btn btn-primary"
                onClick={handleUpload}
                disabled={!canUpload}
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem', background: zoneColor }}
              >
                {uploading
                  ? `Uploading ${Math.min(doneCount + 1, uploadableTotal)} of ${uploadableTotal}…`
                  : hasFailedUploads
                    ? 'Retry failed'
                    : uploadableItems.length > 1
                      ? `Upload ${uploadableItems.length} files`
                      : 'Upload'}
              </button>
            </div>
          </div>
        </div>
      )}

{/* Edit File Modal */}
      {editingFile && (
        <div className="upload-modal-overlay" onClick={() => setEditingFile(null)}>
          <div className="upload-modal" onClick={e => e.stopPropagation()}>
            <div className="upload-modal-header">
              <h3 className="upload-modal-title"><span style={{display:'flex',alignItems:'center',gap:'0.4rem'}}><Edit2 size={16} /> Edit File</span></h3>
              <button className="upload-modal-close" onClick={() => setEditingFile(null)}>×</button>
            </div>
            <div className="upload-modal-body">
              <div className="upload-form-group">
                <label className="upload-form-label">Title</label>
                <input
                  className="upload-form-input"
                  type="text"
                  value={editFileTitle}
                  onChange={e => setEditFileTitle(e.target.value)}
                  placeholder="e.g. Chapter 5 Notes — Trigonometry"
                />
              </div>

              <div className="upload-form-group">
                <label className="upload-form-label">Description (optional)</label>
                <textarea
                  className="upload-form-textarea"
                  value={editFileDesc}
                  onChange={e => setEditFileDesc(e.target.value)}
                  placeholder="Briefly describe this resource..."
                  rows={3}
                />
              </div>

              <div className="upload-form-row">
                <div className="upload-form-group">
                  <label className="upload-form-label">File Type</label>
                  <select className="upload-form-select" value={editFileType} onChange={e => setEditFileType(e.target.value as FileType)}>
                    <option value="document">Document (PDF, Word, Slides, Images)</option>
                    <option value="video">Video</option>
                    <option value="past_paper">Past Paper / Worksheet</option>
                    <option value="notes">Study Notes</option>
                    <option value="course_material">Course Material / Guide</option>
                    <option value="recording">Audio Recording</option>
                    <option value="other">Image / Diagram / Other</option>
                  </select>
                </div>
                <div className="upload-form-group">
                  <label className="upload-form-label">Visibility</label>
                  <select className="upload-form-select" value={editFileVisibility} onChange={e => setEditFileVisibility(e.target.value as FileVisibility)}>
                    <option value="private">🔒 Draft (Only you can see this)</option>
                    <option value="students_only">📖 Published (Your {audiencePlural} Only)</option>
                    <option value="tutors_coaches_only">🎓 Published (Tutors & Coaches Only)</option>
                    <option value="public">🌍 Published (Everyone)</option>
                  </select>
                </div>
              </div>

              <div className="upload-form-group">
                <label className="upload-form-label">Folder</label>
                <select
                  className="upload-form-select"
                  value={editFileFolderId ?? ''}
                  onChange={e => setEditFileFolderId(e.target.value || null)}
                >
                  <option value="">My Resources (top level)</option>
                  {moveTargets.map(f => (
                    <option key={f.id} value={f.id}>{f.display_path}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="upload-modal-footer">
              <button className="btn btn-outline" onClick={() => setEditingFile(null)} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleUpdateFile}
                disabled={!editFileTitle.trim() || updatingFile}
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem', background: zoneColor }}
              >
                {updatingFile ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Folder / Share File Modal */}
      {shareTarget && (
        <div className="upload-modal-overlay" onClick={() => !shareSaving && setShareTarget(null)} style={{ zIndex: 1000, padding: '1rem' }}>
          <div
            className="upload-modal"
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: '580px', width: '100%', maxHeight: '86vh', display: 'flex', flexDirection: 'column' }}
          >
            <div className="upload-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    background: shareTarget.kind === 'folder' ? '#3E6B4C' : '#E2EFE6',
                    borderRadius: '9px',
                    color: shareTarget.kind === 'folder' ? '#FFEDE6' : '#143520',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {shareTarget.kind === 'folder' ? <FolderOpen size={19} /> : <Users size={19} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h3 className="upload-modal-title">
                    Share {shareTarget.kind === 'folder' ? 'Folder' : 'File'} with {audiencePlural}
                  </h3>
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: '#454E46', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {shareTarget.kind === 'folder' ? shareTarget.folder.name : shareTarget.file.title}
                  </p>
                </div>
              </div>
              <button type="button" className="upload-modal-close" onClick={() => setShareTarget(null)} disabled={shareSaving}>
                <X size={20} />
              </button>
            </div>

            <div className="upload-modal-body" style={{ flex: 1, overflowY: 'auto' }}>
              {shareTarget.kind === 'folder' && (
                <div
                  style={{
                    padding: '0.7rem 0.9rem',
                    marginBottom: '1rem',
                    borderRadius: '10px',
                    background: '#E2EFE6',
                    border: '1px solid #C3DEC9',
                    fontSize: '0.8rem',
                    color: '#143520',
                    lineHeight: 1.5,
                  }}
                >
                  Sharing this folder shares everything inside it &mdash; all files and subfolders, including any you add later. Drafts and &ldquo;Tutors &amp; Coaches only&rdquo; files inside are automatically published to your {audiencePluralLower} when you save.
                </div>
              )}

              {shareTarget.kind === 'file' && shareTarget.file.visibility === 'private' && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.7rem 0.9rem',
                    marginBottom: '1rem',
                    borderRadius: '10px',
                    background: '#FFDCC3',
                    border: '1px solid #F0B98D',
                    fontSize: '0.8rem',
                    color: '#2F1500',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={publishOnShare}
                    onChange={e => setPublishOnShare(e.target.checked)}
                    style={{ accentColor: '#265336' }}
                  />
                  <span>
                    This file is currently a <strong>Draft</strong>. Automatically set to <strong>Published ({audiencePlural} Only)</strong> when sharing.
                  </span>
                </label>
              )}

              {shareLoading ? (
                <div className="empty-state" style={{ padding: '2rem 0', minHeight: 'auto' }}>
                  <div className="empty-state-title">Loading {audiencePluralLower}…</div>
                </div>
              ) : shareRecipients.length === 0 ? (
                <div className="empty-state" style={{ padding: '2rem 0', minHeight: 'auto' }}>
                  <div className="empty-state-icon"><Users size={34} color="#3E6B4C" /></div>
                  <div className="empty-state-title">No {audiencePluralLower} yet</div>
                  <div className="empty-state-text">
                    Once {audiencePluralLower} book sessions with you, they&apos;ll appear here so you can share folders and files with them.
                  </div>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '0.6rem',
                      fontSize: '0.78rem',
                      color: '#454E46',
                    }}
                  >
                    <span style={{ fontWeight: 700, color: '#151E17' }}>
                      Select {audiencePluralLower} ({selectedShareIds.size} directly shared)
                    </span>
                    <div style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedShareIds(
                            new Set(
                              shareRecipients
                                .filter((r) => !r.has_grant_all && !r.has_folder_grant)
                                .map((r) => r.student_id)
                            )
                          )
                        }
                        style={{ border: 'none', background: 'none', color: '#265336', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer' }}
                      >
                        Select all
                      </button>
                      <span>&middot;</span>
                      <button
                        type="button"
                        onClick={() => setSelectedShareIds(new Set())}
                        style={{ border: 'none', background: 'none', color: '#454E46', fontSize: '0.76rem', cursor: 'pointer' }}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {shareRecipients.map((recipient) => {
                      const inherited = recipient.has_grant_all || recipient.has_folder_grant;
                      const checked = inherited || selectedShareIds.has(recipient.student_id);

                      return (
                        <label
                          key={recipient.student_id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.75rem',
                            padding: '0.7rem 0.85rem',
                            border: `1px solid ${checked ? '#265336' : '#D5D2C8'}`,
                            borderRadius: '10px',
                            background: checked ? '#FAFDFB' : '#FFFFFF',
                            cursor: inherited ? 'default' : 'pointer',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={inherited}
                              onChange={() => toggleShareRecipient(recipient.student_id)}
                              style={{ accentColor: '#265336' }}
                            />
                            <div
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: '50%',
                                background: '#E2EFE6',
                                color: '#143520',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                flexShrink: 0,
                                backgroundImage: recipient.avatar_url ? `url(${recipient.avatar_url})` : 'none',
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                              }}
                            >
                              {!recipient.avatar_url && recipient.student_name.charAt(0).toUpperCase()}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.88rem', fontWeight: 600, color: '#151E17', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {recipient.student_name}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: '#454E46', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {recipient.email}
                              </div>
                            </div>
                          </div>

                          {recipient.has_grant_all ? (
                            <span
                              style={{
                                fontSize: '0.68rem',
                                background: '#DCF5DC',
                                color: '#0A3810',
                                padding: '0.18rem 0.55rem',
                                borderRadius: '999px',
                                fontWeight: 700,
                                flexShrink: 0,
                              }}
                            >
                              Full Library
                            </span>
                          ) : recipient.has_folder_grant ? (
                            <span
                              style={{
                                fontSize: '0.68rem',
                                background: '#E2EFE6',
                                color: '#143520',
                                padding: '0.18rem 0.55rem',
                                borderRadius: '999px',
                                fontWeight: 700,
                                flexShrink: 0,
                              }}
                            >
                              {shareTarget.kind === 'folder' ? 'Via Parent Folder' : 'Via Shared Folder'}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="upload-modal-footer">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShareTarget(null)}
                disabled={shareSaving}
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
              >
                Cancel
              </button>
              {shareRecipients.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSaveSharing}
                  disabled={shareSaving || shareLoading}
                  style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
                >
                  {shareSaving ? 'Saving…' : 'Save Sharing'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
