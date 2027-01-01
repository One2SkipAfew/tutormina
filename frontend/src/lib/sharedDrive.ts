import { supabase } from './supabaseClient';
import type { SharedFile, Folder, FileType, FileVisibility, ResourceAlert } from '../types/lms';
import { FILE_LIMITS, getAllowedExtensionsForType } from '../types/lms';

const STORAGE_BUCKET = 'shared-drive';

// ============ FOLDERS ============

export async function createFolder(
  name: string,
  parentFolderId: string | null = null,
  description: string | null = null,
  color: string | null = null,
  folderType: FileType | null = null
): Promise<Folder> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('folders')
    .insert({
      owner_id: user.id,
      parent_folder_id: parentFolderId,
      name,
      description,
      color,
      folder_type: folderType,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getFolders(parentFolderId: string | null = null, ownerId?: string, folderType?: FileType | ''): Promise<Folder[]> {
  let query = supabase
    .from('folders')
    .select('*')
    .order('name', { ascending: true });

  if (parentFolderId === null) {
    query = query.is('parent_folder_id', null);
  } else {
    query = query.eq('parent_folder_id', parentFolderId);
  }

  if (ownerId) {
    query = query.eq('owner_id', ownerId);
  }

  if (folderType) {
    query = query.eq('folder_type', folderType);
  }

  const { data, error } = await query;
  if (error) throw error;
  const folders = (data ?? []) as Folder[];
  if (folders.length === 0) return folders;

  const folderIds = folders.map(f => f.id);
  const ownerIds = Array.from(new Set(folders.map(f => f.owner_id).filter(Boolean)));

  const [filesRes, subFoldersRes, ownersRes] = await Promise.all([
    supabase.from('shared_files').select('folder_id').in('folder_id', folderIds),
    supabase.from('folders').select('parent_folder_id').in('parent_folder_id', folderIds),
    ownerIds.length > 0
      ? supabase.from('profiles').select('id, first_name, last_name, role').in('id', ownerIds)
      : Promise.resolve({ data: [] as { id: string; first_name: string; last_name: string; role: Folder['owner_role'] }[] }),
  ]);

  const fileCounts = new Map<string, number>();
  (filesRes.data ?? []).forEach((row: { folder_id: string | null }) => {
    if (row.folder_id) fileCounts.set(row.folder_id, (fileCounts.get(row.folder_id) ?? 0) + 1);
  });

  const subCounts = new Map<string, number>();
  (subFoldersRes.data ?? []).forEach((row: { parent_folder_id: string | null }) => {
    if (row.parent_folder_id) subCounts.set(row.parent_folder_id, (subCounts.get(row.parent_folder_id) ?? 0) + 1);
  });

  const ownersMap = new Map<string, { name: string; role: Folder['owner_role'] }>();
  (ownersRes.data ?? []).forEach((o: { id: string; first_name: string; last_name: string; role: Folder['owner_role'] }) => {
    ownersMap.set(o.id, {
      name: `${o.first_name ?? ''} ${o.last_name ?? ''}`.trim(),
      role: o.role,
    });
  });

  return folders.map(folder => {
    const owner = ownersMap.get(folder.owner_id);
    return {
      ...folder,
      file_count: fileCounts.get(folder.id) ?? 0,
      subfolder_count: subCounts.get(folder.id) ?? 0,
      owner_name: owner?.name || undefined,
      owner_role: owner?.role,
    };
  });
}

export async function updateFolder(
  folderId: string,
  updates: Partial<Pick<Folder, 'name' | 'description' | 'color' | 'parent_folder_id'>>
): Promise<Folder> {
  const { data, error } = await supabase
    .from('folders')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', folderId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteFolder(folderId: string): Promise<void> {
  const { error } = await supabase
    .from('folders')
    .delete()
    .eq('id', folderId);

  if (error) throw error;
}

// ============ FILES ============

export function validateFile(file: File, fileType: FileType): string | null {
  const ext = fileExtension(file.name);
  const isLargeMedia = fileType === 'video' || fileType === 'recording';
  const maxSize = isLargeMedia ? FILE_LIMITS.MAX_VIDEO_SIZE_MB : FILE_LIMITS.MAX_FILE_SIZE_MB;
  const fileSizeMB = file.size / (1024 * 1024);

  if (fileSizeMB > maxSize) {
    return `File is too large (${fileSizeMB.toFixed(1)} MB). Maximum is ${maxSize} MB${isLargeMedia ? ' for media' : ''}.`;
  }

  const allAllowed = getAllowedExtensionsForType(fileType);

  if (!(allAllowed as readonly string[]).includes(ext)) {
    const what = ext ? `"${ext}" files` : 'Files without an extension';
    const forType = fileType === 'other' ? '' : ` as ${fileType.replace('_', ' ')}`;
    // The full list is ~40 extensions for the catch-all category: unreadable on a phone.
    const supported = allAllowed.length > 12
      ? 'documents (PDF, Word, PowerPoint, Excel), images, audio, video and ZIP'
      : allAllowed.join(', ');
    return `${what} can't be uploaded${forType}. Supported: ${supported}.`;
  }

  return null;
}

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

/**
 * Picks the best FileType for a local file so people don't have to classify uploads by hand
 * (painful on a phone). `preferred` (e.g. the active filter chip) wins whenever it can actually
 * hold the file; otherwise we fall back to the first category whose allowed extensions include it.
 */
export function inferFileType(file: File, preferred: FileType | '' = ''): FileType {
  const ext = fileExtension(file.name);
  const mime = file.type;

  if (mime.startsWith('video/') || (FILE_LIMITS.ALLOWED_VIDEO_TYPES as readonly string[]).includes(ext)) return 'video';
  if (mime.startsWith('audio/') || (FILE_LIMITS.ALLOWED_AUDIO_TYPES as readonly string[]).includes(ext)) return 'recording';
  if (mime.startsWith('image/') || (FILE_LIMITS.ALLOWED_IMAGE_TYPES as readonly string[]).includes(ext)) return 'other';

  const fits = (type: FileType) => (getAllowedExtensionsForType(type) as readonly string[]).includes(ext);
  if (preferred && preferred !== 'video' && preferred !== 'recording' && fits(preferred)) return preferred;
  return (['document', 'course_material', 'past_paper', 'notes'] as FileType[]).find(fits) ?? 'other';
}

/** Turns a raw upload failure into something a person can act on. */
function describeUploadFailure(status: number, serverMessage: string, file: File): string {
  const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
  if (status === 413) {
    return `"${file.name}" (${sizeMb} MB) is larger than the server allows. Try a smaller file or compress it.`;
  }
  if (status === 401 || status === 403) {
    return 'Your session has expired or you do not have permission to upload here. Please log in again.';
  }
  if (status === 0) {
    return 'The upload was interrupted. Check your connection and try again.';
  }
  return serverMessage || `Upload failed (${status}).`;
}

/**
 * Uploads straight to the Storage REST API with XHR instead of supabase-js, because supabase-js
 * (fetch) cannot report upload progress, and a silent spinner for a large file over a mobile
 * connection looks like a hang. Same endpoint and auth supabase-js uses.
 */
async function uploadToStorageWithProgress(
  storagePath: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/');

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${baseUrl}/storage/v1/object/${STORAGE_BUCKET}/${encodedPath}`);
    xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
    xhr.setRequestHeader('apikey', anonKey);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('cache-control', 'max-age=3600');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
        return;
      }
      let serverMessage = '';
      try { serverMessage = (JSON.parse(xhr.responseText) as { message?: string }).message ?? ''; } catch { /* non-JSON body */ }
      reject(new Error(describeUploadFailure(xhr.status, serverMessage, file)));
    };
    xhr.onerror = () => reject(new Error(describeUploadFailure(0, '', file)));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));

    if (signal) {
      if (signal.aborted) { reject(new DOMException('Upload cancelled', 'AbortError')); return; }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}

export async function uploadFile(
  file: File,
  metadata: {
    title: string;
    description?: string;
    file_type: FileType;
    folder_id?: string;
    visibility?: FileVisibility;
    duration_seconds?: number;
    sharedWithId?: string;
  },
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<SharedFile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  // Validate
  const validationError = validateFile(file, metadata.file_type);
  if (validationError) throw new Error(validationError);

  // Upload to storage
  const timestamp = Date.now();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${user.id}/${timestamp}_${safeName}`;

  if (options.onProgress) {
    await uploadToStorageWithProgress(storagePath, file, options.onProgress, options.signal);
  } else {
    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || undefined,
      });

    if (uploadError) throw uploadError;
  }

  // Get public URL
  const { data: urlData } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(storagePath);

  // Insert DB record
  const { data, error } = await supabase
    .from('shared_files')
    .insert({
      uploaded_by: user.id,
      folder_id: metadata.folder_id || null,
      title: metadata.title,
      description: metadata.description || null,
      file_type: metadata.file_type,
      storage_path: storagePath,
      file_url: urlData.publicUrl,
      file_size_bytes: file.size,
      duration_seconds: metadata.duration_seconds || null,
      mime_type: file.type,
      visibility: metadata.visibility || 'public',
      shared_with_id: metadata.sharedWithId || null,
    })
    .select()
    .single();

  if (error) {
    // Don't leave an unreferenced file behind in storage if the record couldn't be saved.
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => undefined);
    throw error;
  }
  return data;
}

export async function getFiles(options: {
  folderId?: string | null;
  fileType?: FileType;
  visibility?: FileVisibility;
  uploadedBy?: string;
  sharedWithId?: string;
  search?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<SharedFile[]> {
  let query = supabase
    .from('shared_files')
    .select('*, profiles!shared_files_uploaded_by_fkey(first_name, last_name, role)')
    .order('created_at', { ascending: false });

  if (options.folderId !== undefined) {
    if (options.folderId === null) {
      query = query.is('folder_id', null);
    } else {
      query = query.eq('folder_id', options.folderId);
    }
  }

  if (options.fileType) query = query.eq('file_type', options.fileType);
  if (options.visibility) query = query.eq('visibility', options.visibility);
  if (options.uploadedBy) query = query.eq('uploaded_by', options.uploadedBy);
  if (options.sharedWithId) query = query.eq('shared_with_id', options.sharedWithId);
  if (options.search) query = query.ilike('title', `%${options.search}%`);
  if (options.limit) query = query.limit(options.limit);
  if (options.offset) query = query.range(options.offset, options.offset + (options.limit || 20) - 1);

  const { data, error } = await query;
  if (error) throw error;

  // Map joined data
  return (data ?? []).map((file: Record<string, unknown>) => {
    const profiles = file.profiles as { first_name: string; last_name: string; role: string } | null;
    return {
      ...file,
      uploader_name: profiles
        ? `${profiles.first_name} ${profiles.last_name}`
        : 'Unknown',
      uploader_role: profiles?.role ?? 'customer',
    } as SharedFile;
  });
}

export async function getFileById(fileId: string): Promise<SharedFile | null> {
  const { data, error } = await supabase
    .from('shared_files')
    .select('*, profiles!shared_files_uploaded_by_fkey(first_name, last_name, role)')
    .eq('id', fileId)
    .single();

  if (error) return null;

  const profiles = data.profiles as { first_name: string; last_name: string; role: string } | null;
  return {
    ...data,
    uploader_name: profiles ? `${profiles.first_name} ${profiles.last_name}` : 'Unknown',
    uploader_role: profiles?.role ?? 'customer',
  } as SharedFile;
}

export async function deleteFile(fileId: string): Promise<void> {
  // Get storage path first
  const { data: file } = await supabase
    .from('shared_files')
    .select('storage_path')
    .eq('id', fileId)
    .single();

  if (file?.storage_path) {
    await supabase.storage.from(STORAGE_BUCKET).remove([file.storage_path]);
  }

  const { error } = await supabase.from('shared_files').delete().eq('id', fileId);
  if (error) throw error;
}

// ============ DOWNLOAD ============

/**
 * Map a MIME type to a sensible file extension.
 * Falls back to extracting the extension from the storage_path.
 */
function resolveExtension(mimeType: string | null, storagePath: string): string {
  // Try to extract from the storage path first (most reliable)
  const pathExt = storagePath.split('.').pop()?.toLowerCase();
  if (pathExt && pathExt.length <= 5 && pathExt !== storagePath) {
    return '.' + pathExt;
  }
  // Fall back to MIME type mapping
  const mimeMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.ms-excel': '.xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'application/vnd.ms-powerpoint': '.ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    'text/plain': '.txt',
    'text/csv': '.csv',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/ogg': '.ogg',
    'application/zip': '.zip',
    'application/x-rar-compressed': '.rar',
  };
  return mimeType ? (mimeMap[mimeType] ?? '') : '';
}

type DownloadableFile = { file_url: string | null; storage_path: string; title: string; mime_type: string | null };

/** The filename a downloaded file is saved as: the title, with a sensible extension. */
export function buildDownloadName(file: DownloadableFile): string {
  const ext = resolveExtension(file.mime_type, file.storage_path);
  // Sanitise title for use as a filename
  const safeName = file.title.replace(/[/\\?%*:|"<>]/g, '-');
  return safeName.toLowerCase().endsWith(ext.toLowerCase()) ? safeName : safeName + ext;
}

/**
 * A URL that makes the browser save the file (Content-Disposition: attachment, with our filename)
 * rather than render it. Storage sets that header itself, so nothing is buffered in the page.
 *
 * This is the single place download URLs are produced: when the bucket moves to private + signed
 * URLs, only this function needs to change.
 */
export function getDownloadUrl(file: DownloadableFile): string {
  if (file.storage_path) {
    return supabase.storage
      .from(STORAGE_BUCKET)
      .getPublicUrl(file.storage_path, { download: buildDownloadName(file) }).data.publicUrl;
  }
  if (!file.file_url) throw new Error('No file URL available');
  return file.file_url;
}

/**
 * Save a SharedFile to the device with the correct filename and extension.
 *
 * Deliberately synchronous up to the click. The previous version fetched the whole file into memory
 * as a Blob first. On phones that risks running out of memory on large videos (limit is 500 MB),
 * and iOS/Android treat the click that follows an `await` as no longer user-initiated, so the
 * download (or the popup fallback) could be silently blocked.
 */
export function downloadFile(file: DownloadableFile): void {
  const anchor = document.createElement('a');
  anchor.href = getDownloadUrl(file);
  anchor.download = buildDownloadName(file);
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function updateFile(
  fileId: string,
  updates: Partial<Pick<SharedFile, 'title' | 'description' | 'file_type' | 'visibility' | 'folder_id' | 'ai_summary' | 'ai_insights' | 'ai_key_topics'>>
): Promise<SharedFile> {
  const { data, error } = await supabase
    .from('shared_files')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', fileId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Persists AI summary, insights, and key topics onto a SharedFile for any authorized viewer
 * (uploader, granted student/client, direct recipient, or peer tutor/coach) via the
 * save_shared_file_ai_analysis RPC, falling back gracefully so the UI always displays results.
 */
export async function saveFileAiAnalysis(
  file: SharedFile,
  analysis: {
    ai_summary?: string | null;
    ai_insights?: string[] | null;
    ai_key_topics?: string[] | null;
  }
): Promise<SharedFile> {
  const nowIso = new Date().toISOString();
  const merged: SharedFile = {
    ...file,
    ai_summary: analysis.ai_summary ?? file.ai_summary,
    ai_insights: analysis.ai_insights ?? file.ai_insights,
    ai_key_topics: analysis.ai_key_topics ?? file.ai_key_topics,
    ai_processed_at: nowIso,
    updated_at: nowIso,
  };

  try {
    const { data, error } = await supabase.rpc('save_shared_file_ai_analysis', {
      p_file_id: file.id,
      p_summary: analysis.ai_summary ?? null,
      p_insights: analysis.ai_insights ?? null,
      p_key_topics: analysis.ai_key_topics ?? null,
    });
    if (!error && data) {
      return {
        ...merged,
        ...(data as Partial<SharedFile>),
        uploader_name: file.uploader_name,
        uploader_role: file.uploader_role,
      };
    }
  } catch {
    // RPC may not be migrated yet; try direct owner update below.
  }

  try {
    const updated = await updateFile(file.id, {
      ai_summary: merged.ai_summary,
      ai_insights: merged.ai_insights,
      ai_key_topics: merged.ai_key_topics,
    });
    return {
      ...updated,
      uploader_name: file.uploader_name,
      uploader_role: file.uploader_role,
    };
  } catch {
    return merged;
  }
}

// ============ FILE ACCESS LOG ============

export async function logFileAccess(fileId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from('file_access_log').insert({
    file_id: fileId,
    user_id: user.id,
  });
}

// ============ ALERTS ============

export async function getAlerts(unreadOnly = false): Promise<ResourceAlert[]> {
  let query = supabase
    .from('resource_alerts')
    .select('*, profiles!resource_alerts_triggered_by_fkey(first_name, last_name)')
    .order('created_at', { ascending: false })
    .limit(50);

  if (unreadOnly) query = query.eq('is_read', false);

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map((alert: Record<string, unknown>) => {
    const profiles = alert.profiles as { first_name: string; last_name: string } | null;
    return {
      ...alert,
      triggered_by_name: profiles
        ? `${profiles.first_name} ${profiles.last_name}`
        : 'Unknown',
    } as ResourceAlert;
  });
}

export async function markAlertRead(alertId: string): Promise<void> {
  await supabase.from('resource_alerts').update({ is_read: true }).eq('id', alertId);
}

export async function markAllAlertsRead(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('resource_alerts').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
}

// ============ STUDENT RESOURCE ACCESS CONTROL ============

export interface FolderWithDisplayPath extends Folder {
  display_path: string;
}

/**
 * Fetches all folders owned by a provider (root and nested), enriched with file counts
 * and human-readable breadcrumb paths (e.g. "Grade 12 / Trigonometry") for sharing pickers.
 */
export async function getAllProviderFolders(ownerId: string): Promise<FolderWithDisplayPath[]> {
  const { data, error } = await supabase
    .from('folders')
    .select('*')
    .eq('owner_id', ownerId)
    .order('name', { ascending: true });

  if (error) throw error;
  const folders = (data ?? []) as Folder[];
  if (folders.length === 0) return [];

  const folderIds = folders.map((f) => f.id);
  const { data: filesData } = await supabase
    .from('shared_files')
    .select('folder_id')
    .in('folder_id', folderIds);

  const fileCounts = new Map<string, number>();
  (filesData ?? []).forEach((row: { folder_id: string | null }) => {
    if (row.folder_id) fileCounts.set(row.folder_id, (fileCounts.get(row.folder_id) ?? 0) + 1);
  });

  const subCounts = new Map<string, number>();
  folders.forEach((f) => {
    if (f.parent_folder_id) {
      subCounts.set(f.parent_folder_id, (subCounts.get(f.parent_folder_id) ?? 0) + 1);
    }
  });

  const byId = new Map(folders.map((f) => [f.id, f]));
  const buildPath = (f: Folder): string => {
    const parts: string[] = [f.name];
    let curr = f.parent_folder_id ? byId.get(f.parent_folder_id) : undefined;
    let guard = 0;
    while (curr && guard < 20) {
      parts.unshift(curr.name);
      curr = curr.parent_folder_id ? byId.get(curr.parent_folder_id) : undefined;
      guard++;
    }
    return parts.join(' / ');
  };

  return folders
    .map((f) => ({
      ...f,
      file_count: fileCounts.get(f.id) ?? 0,
      subfolder_count: subCounts.get(f.id) ?? 0,
      display_path: buildPath(f),
    }))
    .sort((a, b) => a.display_path.localeCompare(b.display_path));
}

/**
 * Sharing a folder shares what is inside it. Publishes every Draft / "Tutors & Coaches only"
 * file in the given folders and all of their subfolders so recipients can actually see them.
 * Returns the number of files that were published.
 */
export async function publishFolderContents(folderIds: string[], ownerId?: string): Promise<number> {
  if (folderIds.length === 0) return 0;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const oid = ownerId || user.id;

  const { data: allFolders, error: foldersErr } = await supabase
    .from('folders')
    .select('id, parent_folder_id')
    .eq('owner_id', oid);
  if (foldersErr) throw foldersErr;

  const childrenByParent = new Map<string, string[]>();
  (allFolders ?? []).forEach((f: { id: string; parent_folder_id: string | null }) => {
    if (!f.parent_folder_id) return;
    const list = childrenByParent.get(f.parent_folder_id) ?? [];
    list.push(f.id);
    childrenByParent.set(f.parent_folder_id, list);
  });

  const tree = new Set<string>();
  const stack = [...folderIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (tree.has(id)) continue;
    tree.add(id);
    (childrenByParent.get(id) ?? []).forEach((c) => stack.push(c));
  }

  const { data: updated, error } = await supabase
    .from('shared_files')
    .update({ visibility: 'students_only', updated_at: new Date().toISOString() })
    .eq('uploaded_by', oid)
    .in('folder_id', Array.from(tree))
    .in('visibility', ['private', 'tutors_coaches_only'])
    .select('id');
  if (error) throw error;
  return updated?.length ?? 0;
}

export async function grantStudentResourceAccess(
  studentId: string,
  options: {
    grantAll?: boolean;
    fileIds?: string[];
    folderIds?: string[];
    providerId?: string;
  } = {}
): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const providerId = options.providerId || user.id;

  // Clear existing grants for this student and provider first to avoid duplicates
  await supabase
    .from('student_resource_access')
    .delete()
    .eq('student_id', studentId)
    .eq('provider_id', providerId);

  if (options.grantAll) {
    const { error } = await supabase.from('student_resource_access').insert({
      student_id: studentId,
      provider_id: providerId,
      grant_all: true,
      file_id: null,
    });
    if (error) throw error;
    return;
  }

  const folderIds = Array.from(new Set(options.folderIds ?? []));
  const fileIds = Array.from(new Set(options.fileIds ?? []));

  if (folderIds.length > 0) {
    await publishFolderContents(folderIds, providerId);
    const folderRows = folderIds.map((folderId) => ({
      student_id: studentId,
      provider_id: providerId,
      grant_all: false,
      file_id: null,
      folder_id: folderId,
    }));
    const { error } = await supabase.from('student_resource_access').insert(folderRows);
    if (error) throw error;
  }

  if (fileIds.length > 0) {
    const fileRows = fileIds.map((fileId) => ({
      student_id: studentId,
      provider_id: providerId,
      grant_all: false,
      file_id: fileId,
    }));
    const { error } = await supabase.from('student_resource_access').insert(fileRows);
    if (error) throw error;
  }
}

export async function getStudentResourceGrants(
  studentId: string,
  providerId?: string
): Promise<{ grantAll: boolean; fileIds: string[]; folderIds: string[] }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const pid = providerId || user.id;

  const { data, error } = await supabase
    .from('student_resource_access')
    .select('*')
    .eq('student_id', studentId)
    .eq('provider_id', pid);

  if (error) throw error;

  const rows = (data ?? []) as { grant_all?: boolean; file_id?: string | null; folder_id?: string | null }[];
  const grantAll = rows.some((r) => Boolean(r.grant_all));
  const fileIds = rows.filter((r) => !r.grant_all && r.file_id).map((r) => r.file_id as string);
  const folderIds = rows.filter((r) => !r.grant_all && r.folder_id).map((r) => r.folder_id as string);

  return { grantAll, fileIds, folderIds };
}

export async function revokeStudentResourceAccess(studentId: string, providerId?: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const pid = providerId || user.id;

  const { error } = await supabase
    .from('student_resource_access')
    .delete()
    .eq('student_id', studentId)
    .eq('provider_id', pid);

  if (error) throw error;
}

export async function revokeStudentFileAccess(studentId: string, fileId: string, providerId?: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const pid = providerId || user.id;

  const { error } = await supabase
    .from('student_resource_access')
    .delete()
    .eq('student_id', studentId)
    .eq('provider_id', pid)
    .eq('grant_all', false)
    .eq('file_id', fileId);

  if (error) throw error;
}

export async function revokeStudentFolderAccess(studentId: string, folderId: string, providerId?: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const pid = providerId || user.id;

  const { error } = await supabase
    .from('student_resource_access')
    .delete()
    .eq('student_id', studentId)
    .eq('provider_id', pid)
    .eq('grant_all', false)
    .eq('folder_id', folderId);

  if (error) throw error;
}

export interface ResourceAccessMember {
  student_id: string;
  student_name: string;
  email: string;
  avatar_url: string | null;
  has_grant_all: boolean;
  has_folder_grant: boolean;
  has_direct_grant: boolean;
}

type JoinedStudentProfile = {
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

function collectAncestorFolderIds(startFolderId: string | null | undefined, folders: { id: string; parent_folder_id: string | null }[]): Set<string> {
  const ids = new Set<string>();
  if (!startFolderId) return ids;
  const byId = new Map(folders.map((f) => [f.id, f]));
  let currId: string | null | undefined = startFolderId;
  let guard = 0;
  while (currId && guard < 25) {
    ids.add(currId);
    currId = byId.get(currId)?.parent_folder_id;
    guard++;
  }
  return ids;
}

export async function getFileAccessList(fileId: string, fileFolderId?: string | null): Promise<ResourceAccessMember[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const [accessRes, foldersRes] = await Promise.all([
    supabase
      .from('student_resource_access')
      .select('student_id, grant_all, file_id, folder_id, profiles!student_resource_access_student_id_fkey(first_name, last_name, email, avatar_url)')
      .eq('provider_id', user.id),
    fileFolderId
      ? supabase.from('folders').select('id, parent_folder_id').eq('owner_id', user.id)
      : Promise.resolve({ data: [] as { id: string; parent_folder_id: string | null }[] }),
  ]);

  if (accessRes.error) throw accessRes.error;

  const coveringFolders = collectAncestorFolderIds(fileFolderId, foldersRes.data ?? []);
  const byStudent = new Map<string, ResourceAccessMember>();

  (accessRes.data ?? []).forEach((row: {
    student_id: string;
    grant_all: boolean;
    file_id: string | null;
    folder_id?: string | null;
    profiles: JoinedStudentProfile | JoinedStudentProfile[] | null;
  }) => {
    const isAll = Boolean(row.grant_all);
    const isDirect = row.file_id === fileId;
    const isViaFolder = Boolean(row.folder_id && coveringFolders.has(row.folder_id));
    if (!isAll && !isDirect && !isViaFolder) return;

    const rawProfile = row.profiles;
    const p = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    const existing = byStudent.get(row.student_id);

    byStudent.set(row.student_id, {
      student_id: row.student_id,
      student_name: existing?.student_name || `${p?.first_name ?? ''} ${p?.last_name ?? ''}`.trim() || 'Unknown',
      email: existing?.email || p?.email || '',
      avatar_url: existing?.avatar_url ?? p?.avatar_url ?? null,
      has_grant_all: Boolean(existing?.has_grant_all || isAll),
      has_folder_grant: Boolean(existing?.has_folder_grant || isViaFolder),
      has_direct_grant: Boolean(existing?.has_direct_grant || isDirect),
    });
  });

  return Array.from(byStudent.values());
}

export async function getFolderAccessList(folderId: string): Promise<ResourceAccessMember[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const [accessRes, foldersRes] = await Promise.all([
    supabase
      .from('student_resource_access')
      .select('student_id, grant_all, folder_id, profiles!student_resource_access_student_id_fkey(first_name, last_name, email, avatar_url)')
      .eq('provider_id', user.id),
    supabase.from('folders').select('id, parent_folder_id').eq('owner_id', user.id),
  ]);

  if (accessRes.error) throw accessRes.error;

  const ancestorIds = collectAncestorFolderIds(folderId, foldersRes.data ?? []);
  ancestorIds.delete(folderId); // Keep strictly parent/ancestor folders separate from direct folder grant

  const byStudent = new Map<string, ResourceAccessMember>();

  (accessRes.data ?? []).forEach((row: {
    student_id: string;
    grant_all: boolean;
    folder_id?: string | null;
    profiles: JoinedStudentProfile | JoinedStudentProfile[] | null;
  }) => {
    const isAll = Boolean(row.grant_all);
    const isDirect = row.folder_id === folderId;
    const isParentShared = Boolean(row.folder_id && ancestorIds.has(row.folder_id));
    if (!isAll && !isDirect && !isParentShared) return;

    const rawProfile = row.profiles;
    const p = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    const existing = byStudent.get(row.student_id);

    byStudent.set(row.student_id, {
      student_id: row.student_id,
      student_name: existing?.student_name || `${p?.first_name ?? ''} ${p?.last_name ?? ''}`.trim() || 'Unknown',
      email: existing?.email || p?.email || '',
      avatar_url: existing?.avatar_url ?? p?.avatar_url ?? null,
      has_grant_all: Boolean(existing?.has_grant_all || isAll),
      has_folder_grant: Boolean(existing?.has_folder_grant || isParentShared),
      has_direct_grant: Boolean(existing?.has_direct_grant || isDirect),
    });
  });

  return Array.from(byStudent.values());
}

/**
 * Updates direct student/client shares for a single folder without disturbing
 * whole-library grants or other folder/file shares.
 */
export async function setFolderStudentShares(
  folderId: string,
  selectedStudentIds: string[],
  providerId?: string
): Promise<{ publishedCount: number }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const pid = providerId || user.id;

  const { data: existingRows, error: fetchErr } = await supabase
    .from('student_resource_access')
    .select('student_id')
    .eq('provider_id', pid)
    .eq('grant_all', false)
    .eq('folder_id', folderId);

  if (fetchErr) throw fetchErr;

  const existingSet = new Set((existingRows ?? []).map((r: { student_id: string }) => r.student_id));
  const desiredSet = new Set(selectedStudentIds);

  const toAdd = selectedStudentIds.filter((id) => !existingSet.has(id));
  const toRemove = Array.from(existingSet).filter((id) => !desiredSet.has(id));

  // Make sure the folder's contents are actually visible before anyone is granted access.
  const publishedCount = selectedStudentIds.length > 0 ? await publishFolderContents([folderId], pid) : 0;

  if (toRemove.length > 0) {
    const { error: delErr } = await supabase
      .from('student_resource_access')
      .delete()
      .eq('provider_id', pid)
      .eq('grant_all', false)
      .eq('folder_id', folderId)
      .in('student_id', toRemove);
    if (delErr) throw delErr;
  }

  if (toAdd.length > 0) {
    const { error: insErr } = await supabase.from('student_resource_access').insert(
      toAdd.map((studentId) => ({
        student_id: studentId,
        provider_id: pid,
        grant_all: false,
        file_id: null,
        folder_id: folderId,
      }))
    );
    if (insErr) throw insErr;
  }

  return { publishedCount };
}

/**
 * Updates direct student/client shares for a single file without disturbing
 * whole-library grants or folder shares.
 */
export async function setFileStudentShares(
  fileId: string,
  selectedStudentIds: string[],
  providerId?: string
): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const pid = providerId || user.id;

  const { data: existingRows, error: fetchErr } = await supabase
    .from('student_resource_access')
    .select('student_id')
    .eq('provider_id', pid)
    .eq('grant_all', false)
    .eq('file_id', fileId);

  if (fetchErr) throw fetchErr;

  const existingSet = new Set((existingRows ?? []).map((r: { student_id: string }) => r.student_id));
  const desiredSet = new Set(selectedStudentIds);

  const toAdd = selectedStudentIds.filter((id) => !existingSet.has(id));
  const toRemove = Array.from(existingSet).filter((id) => !desiredSet.has(id));

  if (toRemove.length > 0) {
    const { error: delErr } = await supabase
      .from('student_resource_access')
      .delete()
      .eq('provider_id', pid)
      .eq('grant_all', false)
      .eq('file_id', fileId)
      .in('student_id', toRemove);
    if (delErr) throw delErr;
  }

  if (toAdd.length > 0) {
    const { error: insErr } = await supabase.from('student_resource_access').insert(
      toAdd.map((studentId) => ({
        student_id: studentId,
        provider_id: pid,
        grant_all: false,
        file_id: fileId,
      }))
    );
    if (insErr) throw insErr;
  }
}

