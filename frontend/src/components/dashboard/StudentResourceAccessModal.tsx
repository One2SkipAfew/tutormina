import { useState, useEffect, useCallback, useMemo } from 'react';
import type { SharedFile } from '../../types/lms';
import { formatFileSize, getProviderAudienceLabel } from '../../types/lms';
import {
  getFiles,
  getAllProviderFolders,
  grantStudentResourceAccess,
  getStudentResourceGrants,
  type FolderWithDisplayPath,
} from '../../lib/sharedDrive';
import { useModal, useToast } from '../../contexts/NotificationContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  FileText,
  Film,
  Edit3,
  Book,
  BookOpen,
  Mic,
  Paperclip,
  FolderOpen,
  X,
  Lock,
  CheckCircle2,
} from 'lucide-react';

interface StudentResourceAccessModalProps {
  student: { id: string; first_name: string; last_name: string };
  providerId: string;
  onClose: () => void;
  onSaved?: () => void;
}

const getIconForType = (type: string, size = 16) => {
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

/**
 * Lets a tutor or coach review and change which folders and/or individual files
 * a student or client can access at any time.
 */
export default function StudentResourceAccessModal({
  student,
  providerId,
  onClose,
  onSaved,
}: StudentResourceAccessModalProps) {
  const { profile } = useAuth();
  const audienceLower = getProviderAudienceLabel(profile?.role, false).toLowerCase();

  const [grantOption, setGrantOption] = useState<'all' | 'specific' | 'none'>('none');
  const [folders, setFolders] = useState<FolderWithDisplayPath[]>([]);
  const [files, setFiles] = useState<SharedFile[]>([]);
  const [selectedFolderIds, setSelectedFolderIds] = useState<Set<string>>(new Set());
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { showModal } = useModal();
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [loadedFolders, loadedFiles, grants] = await Promise.all([
        getAllProviderFolders(providerId),
        getFiles({ uploadedBy: providerId }),
        getStudentResourceGrants(student.id, providerId),
      ]);
      setFolders(loadedFolders);
      setFiles(loadedFiles);
      if (grants.grantAll) {
        setGrantOption('all');
        setSelectedFolderIds(new Set());
        setSelectedFileIds(new Set());
      } else if (grants.folderIds.length > 0 || grants.fileIds.length > 0) {
        setGrantOption('specific');
        setSelectedFolderIds(new Set(grants.folderIds));
        setSelectedFileIds(new Set(grants.fileIds));
      } else {
        setGrantOption('none');
        setSelectedFolderIds(new Set());
        setSelectedFileIds(new Set());
      }
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Could Not Load Access Settings',
        message: err instanceof Error ? err.message : 'Failed to load current resource access.',
        buttons: [{ label: 'Close', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setLoading(false);
    }
  }, [providerId, student.id, showModal]);

  useEffect(() => {
    void load();
  }, [load]);

  // Any folder whose ancestor is checked is automatically covered too
  const coveredFolderMap = useMemo(() => {
    const byId = new Map(folders.map((f) => [f.id, f]));
    const coveredBy = new Map<string, string>(); // folderId -> covering folder name
    folders.forEach((f) => {
      if (selectedFolderIds.has(f.id)) {
        coveredBy.set(f.id, f.display_path);
        return;
      }
      let curr = f.parent_folder_id ? byId.get(f.parent_folder_id) : undefined;
      let guard = 0;
      while (curr && guard < 25) {
        if (selectedFolderIds.has(curr.id)) {
          coveredBy.set(f.id, curr.display_path);
          break;
        }
        curr = curr.parent_folder_id ? byId.get(curr.parent_folder_id) : undefined;
        guard++;
      }
    });
    return coveredBy;
  }, [folders, selectedFolderIds]);

  const folderNameById = useMemo(
    () => new Map(folders.map((f) => [f.id, f.display_path])),
    [folders]
  );

  const toggleFolder = (id: string) => {
    setSelectedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleFile = (id: string) => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (grantOption === 'all') {
        await grantStudentResourceAccess(student.id, { grantAll: true, providerId });
      } else if (grantOption === 'specific') {
        await grantStudentResourceAccess(student.id, {
          folderIds: Array.from(selectedFolderIds),
          fileIds: Array.from(selectedFileIds),
          providerId,
        });
      } else {
        await grantStudentResourceAccess(student.id, { grantAll: false, folderIds: [], fileIds: [], providerId });
      }
      showToast('success', `Updated resource access for ${student.first_name} ${student.last_name}.`);
      onSaved?.();
      onClose();
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Could Not Save',
        message: err instanceof Error ? err.message : 'Failed to update resource access.',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setSaving(false);
    }
  };

  const optionStyle = (active: boolean): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.65rem',
    padding: '0.8rem 0.95rem',
    border: `1.5px solid ${active ? '#265336' : '#D5D2C8'}`,
    background: active ? '#E2EFE6' : '#FFFFFF',
    borderRadius: '10px',
    cursor: 'pointer',
    marginBottom: '0.55rem',
    transition: 'all 0.15s ease',
  });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(21, 30, 23, 0.55)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#FFFFFF',
          border: '1px solid #D5D2C8',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '600px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 48px rgba(21, 30, 23, 0.22)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '1.1rem 1.35rem',
            borderBottom: '1px solid #D5D2C8',
            background: '#FAF8F3',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem', fontFamily: 'var(--font-display)', color: '#151E17' }}>
              Resource Access
            </h3>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#454E46' }}>
              Choose which folders and files {student.first_name} {student.last_name} ({audienceLower}) can view in SharedDrive
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#454E46', padding: '0.25rem' }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: '1.25rem 1.35rem', overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <p style={{ color: '#454E46', fontSize: '0.9rem' }}>Loading current access…</p>
          ) : (
            <>
              <label style={optionStyle(grantOption === 'all')}>
                <input
                  type="radio"
                  name="grant-option"
                  checked={grantOption === 'all'}
                  onChange={() => setGrantOption('all')}
                  style={{ marginTop: '0.2rem', accentColor: '#265336' }}
                />
                <span>
                  <span style={{ fontWeight: 700, color: '#151E17', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.9rem' }}>
                    <CheckCircle2 size={16} color="#265336" /> My whole library
                  </span>
                  <span style={{ fontSize: '0.8rem', color: '#454E46' }}>
                    Grants access to all published folders and files, including anything you upload later.
                  </span>
                </span>
              </label>

              <label style={optionStyle(grantOption === 'specific')}>
                <input
                  type="radio"
                  name="grant-option"
                  checked={grantOption === 'specific'}
                  onChange={() => setGrantOption('specific')}
                  style={{ marginTop: '0.2rem', accentColor: '#265336' }}
                />
                <span>
                  <span style={{ fontWeight: 700, color: '#151E17', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.9rem' }}>
                    <FolderOpen size={16} color="#265336" /> Specific folders &amp; files I pick
                  </span>
                  <span style={{ display: 'block', fontSize: '0.8rem', color: '#454E46' }}>
                    Share entire folders (including future files added to them) or individual files.
                  </span>
                </span>
              </label>

              <label style={optionStyle(grantOption === 'none')}>
                <input
                  type="radio"
                  name="grant-option"
                  checked={grantOption === 'none'}
                  onChange={() => setGrantOption('none')}
                  style={{ marginTop: '0.2rem', accentColor: '#454E46' }}
                />
                <span>
                  <span style={{ fontWeight: 700, color: '#151E17', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.9rem' }}>
                    <Lock size={15} color="#454E46" /> No access
                  </span>
                  <span style={{ fontSize: '0.8rem', color: '#454E46' }}>
                    Revokes any shared folders or files they currently have.
                  </span>
                </span>
              </label>

              {grantOption === 'specific' && (
                <div style={{ marginTop: '0.9rem', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
                  {folders.length === 0 && files.length === 0 ? (
                    <div style={{ padding: '1.1rem', background: '#FAF8F3', border: '1px solid #D5D2C8', borderRadius: '10px', fontSize: '0.85rem', color: '#454E46' }}>
                      You haven&apos;t created any folders or uploaded any resources yet.
                    </div>
                  ) : (
                    <>
                      {/* Folders Checklist */}
                      {folders.length > 0 && (
                        <div style={{ border: '1px solid #D5D2C8', borderRadius: '10px', overflow: 'hidden', background: '#FFFFFF' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '0.55rem 0.85rem',
                              background: '#F4F1EA',
                              borderBottom: '1px solid #D5D2C8',
                              fontSize: '0.78rem',
                            }}
                          >
                            <span style={{ fontWeight: 700, color: '#151E17', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                              <FolderOpen size={14} color="#265336" /> Folders ({selectedFolderIds.size}/{folders.length})
                            </span>
                            <div style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
                              <button
                                type="button"
                                onClick={() => setSelectedFolderIds(new Set(folders.map((f) => f.id)))}
                                style={{ border: 'none', background: 'none', color: '#265336', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer' }}
                              >
                                Select all
                              </button>
                              <span style={{ color: '#717971' }}>&middot;</span>
                              <button
                                type="button"
                                onClick={() => setSelectedFolderIds(new Set())}
                                style={{ border: 'none', background: 'none', color: '#454E46', fontSize: '0.76rem', cursor: 'pointer' }}
                              >
                                Clear
                              </button>
                            </div>
                          </div>

                          <div style={{ maxHeight: '190px', overflowY: 'auto' }}>
                            {folders.map((folder) => {
                              const isDirect = selectedFolderIds.has(folder.id);
                              const coveringParent = !isDirect ? coveredFolderMap.get(folder.id) : undefined;
                              const totalItems = (folder.file_count ?? 0) + (folder.subfolder_count ?? 0);

                              return (
                                <label
                                  key={folder.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.65rem',
                                    padding: '0.62rem 0.85rem',
                                    borderBottom: '1px solid #EDE9DF',
                                    cursor: 'pointer',
                                    background: isDirect ? '#FAFDFB' : '#FFFFFF',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isDirect || Boolean(coveringParent)}
                                    disabled={Boolean(coveringParent)}
                                    onChange={() => toggleFolder(folder.id)}
                                    style={{ accentColor: '#265336' }}
                                  />
                                  <span
                                    style={{
                                      width: 28,
                                      height: 28,
                                      borderRadius: '7px',
                                      background: '#3E6B4C',
                                      color: '#FFEDE6',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      flexShrink: 0,
                                    }}
                                  >
                                    <FolderOpen size={15} />
                                  </span>
                                  <span style={{ flex: 1, minWidth: 0 }}>
                                    <span style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#151E17', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {folder.display_path}
                                    </span>
                                    <span style={{ fontSize: '0.73rem', color: '#454E46' }}>
                                      {coveringParent
                                        ? `Included via "${coveringParent}"`
                                        : folder.description || 'Shares all published files inside this folder'}
                                    </span>
                                  </span>
                                  <span
                                    style={{
                                      padding: '0.15rem 0.5rem',
                                      borderRadius: '999px',
                                      background: '#F4F1EA',
                                      border: '1px solid #D5D2C8',
                                      fontSize: '0.68rem',
                                      fontWeight: 600,
                                      color: '#454E46',
                                      fontFamily: 'var(--font-mono)',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {totalItems} {totalItems === 1 ? 'item' : 'items'}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Individual Files Checklist */}
                      {files.length > 0 && (
                        <div style={{ border: '1px solid #D5D2C8', borderRadius: '10px', overflow: 'hidden', background: '#FFFFFF' }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '0.55rem 0.85rem',
                              background: '#F4F1EA',
                              borderBottom: '1px solid #D5D2C8',
                              fontSize: '0.78rem',
                            }}
                          >
                            <span style={{ fontWeight: 700, color: '#151E17', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                              <FileText size={14} color="#265336" /> Individual Files ({selectedFileIds.size}/{files.length})
                            </span>
                            <div style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
                              <button
                                type="button"
                                onClick={() => setSelectedFileIds(new Set(files.map((f) => f.id)))}
                                style={{ border: 'none', background: 'none', color: '#265336', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer' }}
                              >
                                Select all
                              </button>
                              <span style={{ color: '#717971' }}>&middot;</span>
                              <button
                                type="button"
                                onClick={() => setSelectedFileIds(new Set())}
                                style={{ border: 'none', background: 'none', color: '#454E46', fontSize: '0.76rem', cursor: 'pointer' }}
                              >
                                Clear
                              </button>
                            </div>
                          </div>

                          <div style={{ maxHeight: '210px', overflowY: 'auto' }}>
                            {files.map((f) => {
                              const coveringFolder = f.folder_id ? coveredFolderMap.get(f.folder_id) : undefined;
                              const folderLabel = f.folder_id ? folderNameById.get(f.folder_id) : undefined;
                              const isChecked = selectedFileIds.has(f.id) || Boolean(coveringFolder);

                              return (
                                <label
                                  key={f.id}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.6rem',
                                    padding: '0.58rem 0.85rem',
                                    borderBottom: '1px solid #EDE9DF',
                                    cursor: 'pointer',
                                    background: isChecked ? '#FAFDFB' : '#FFFFFF',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={Boolean(coveringFolder)}
                                    onChange={() => toggleFile(f.id)}
                                    style={{ accentColor: '#265336' }}
                                  />
                                  <span style={{ color: '#265336', display: 'flex' }}>{getIconForType(f.file_type)}</span>
                                  <span style={{ flex: 1, minWidth: 0 }}>
                                    <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, color: '#151E17', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {f.title}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: '#454E46' }}>
                                      {formatFileSize(f.file_size_bytes)}
                                      {folderLabel ? ` · In "${folderLabel}"` : ''}
                                      {f.visibility === 'private' ? ' · Draft (set to Published to make visible)' : ''}
                                    </span>
                                  </span>
                                  {coveringFolder && (
                                    <span
                                      style={{
                                        padding: '0.14rem 0.5rem',
                                        borderRadius: '999px',
                                        background: '#DCF5DC',
                                        color: '#0A3810',
                                        fontSize: '0.66rem',
                                        fontWeight: 700,
                                        flexShrink: 0,
                                      }}
                                    >
                                      Via folder
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            gap: '0.65rem',
            justifyContent: 'flex-end',
            padding: '1rem 1.35rem',
            borderTop: '1px solid #D5D2C8',
            background: '#FAF8F3',
          }}
        >
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving || loading}>
            {saving ? 'Saving…' : 'Save Access'}
          </button>
        </div>
      </div>
    </div>
  );
}
