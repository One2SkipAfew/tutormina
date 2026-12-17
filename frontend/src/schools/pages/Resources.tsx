import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen, Download, ExternalLink, FileSpreadsheet, FileText, FileUp,
  FolderOpen, Link2, Plus, Trash2, UploadCloud,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  cohortsForView, fullName, loadCohortStudents, must, openSchoolFile,
  supabase, timeAgo, uploadSchoolFile,
} from '../lib/api';
import type { Cohort, Resource, Student } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

const CATEGORIES: Record<string, string> = {
  study_material: 'Study Material',
  notes: 'Notes',
  past_paper: 'Past Paper',
  spreadsheet: 'Spreadsheet',
  worksheet: 'Worksheet / Homework',
  link: 'Reference Link',
};

export default function Resources() {
  const { school, view, cohorts, assignments, isTeacher, isLeader } = useSchool();
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [sharing, setSharing] = useState(params.get('add') === '1');

  const myCohorts = isLeader ? cohorts : cohortsForView(view, assignments, cohorts, user?.id);

  const load = useCallback(async () => {
    if (!school) return;
    setLoading(true);
    const data = (must(
      await supabase
        .from('sch_resources')
        .select('*')
        .eq('school_id', school.id)
        .order('created_at', { ascending: false })
        .limit(200),
    ) ?? []) as Resource[];
    setItems(data);
    setLoading(false);
  }, [school]);

  useEffect(() => { load(); }, [load]);

  const shown = items.filter(i => filter === 'all' || i.category === filter);

  const open = async (r: Resource) => {
    try {
      if (r.file_path) await openSchoolFile(r.file_path);
      else if (r.link_url) window.open(r.link_url, '_blank', 'noopener');
    } catch (err) { toast.error(err); }
  };

  const remove = async (r: Resource) => {
    if (!confirm(`Delete “${r.title}”?`)) return;
    try {
      if (r.file_path) await supabase.storage.from('school-files').remove([r.file_path]);
      must(await supabase.from('sch_resources').delete().eq('id', r.id));
      toast.success('Resource deleted.');
      load();
    } catch (err) { toast.error(err); }
  };

  const closeShare = () => {
    setSharing(false);
    if (params.toString()) setParams({}, { replace: true });
  };

  return (
    <div className="sch-page">
      <PageHeader
        icon={<FolderOpen size={28} />}
        title="Resources"
        subtitle={
          isTeacher
            ? 'Upload study materials, notes, spreadsheets, and past papers directly for your class or specific students.'
            : isLeader
              ? 'Published class resources, read-only. Teachers and coaches control what their classes receive.'
              : 'Study materials, notes, and past papers shared specifically with your class by your teacher or coach.'
        }
        actions={isTeacher && (
          <button className="sch-btn sch-btn-primary" onClick={() => setSharing(true)}>
            <Plus size={20} /> Upload resource
          </button>
        )}
      />

      <div className="sch-tabs">
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
        {Object.entries(CATEGORIES).map(([k, label]) => (
          <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>

      {loading ? <Loading /> : shown.length === 0 ? (
        <Empty
          icon={<FolderOpen size={36} />}
          title="No resources here yet"
          text={isTeacher ? 'Upload study materials directly here, or prepare and publish them from the Teacher’s Room.' : 'Materials shared by your teacher or coach will appear here.'}
        />
      ) : (
        <div className="sch-resource-list">
          {shown.map(r => {
            const cohortName = cohorts.find(c => c.id === r.audience_cohort_id)?.name;
            return (
              <article key={r.id} className="sch-card sch-resource">
                <div className="sch-resource-icon">
                  {r.category === 'spreadsheet' ? <FileSpreadsheet size={24} /> : r.category === 'past_paper' ? <FileText size={24} /> : r.link_url ? <Link2 size={24} /> : <BookOpen size={24} />}
                </div>
                <div className="sch-resource-main">
                  <h3>{r.title}</h3>
                  <div className="sch-chips">
                    <Badge>{CATEGORIES[r.category] ?? r.category}</Badge>
                    {cohortName && <Badge tone="role">{cohortName}</Badge>}
                    <small className="sch-muted">{timeAgo(r.created_at)}</small>
                  </div>
                  {r.body && <p className="sch-resource-body">{r.body}</p>}
                  <div className="sch-row-actions">
                    {r.file_path && (
                      <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => open(r)}>
                        <Download size={18} /> Open {r.file_name ? `“${r.file_name}”` : 'file'}
                      </button>
                    )}
                    {r.link_url && (
                      <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => open(r)}>
                        <ExternalLink size={18} /> Open link
                      </button>
                    )}
                    {r.uploaded_by === user?.id && (
                      <button className="sch-icon-btn sch-danger" aria-label="Delete" onClick={() => remove(r)}>
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {sharing && school && (
        <DirectResourceUploadModal
          schoolId={school.id}
          myCohorts={myCohorts}
          initialCohort={params.get('cohort')}
          onClose={closeShare}
          onSaved={() => { closeShare(); load(); }}
        />
      )}
    </div>
  );
}

function DirectResourceUploadModal({
  schoolId,
  myCohorts,
  initialCohort,
  onClose,
  onSaved,
}: {
  schoolId: string;
  myCohorts: Cohort[];
  initialCohort: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);

  const [kind, setKind] = useState<'file' | 'link'>('file');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('study_material');
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [cohortId, setCohortId] = useState(initialCohort ?? myCohorts[0]?.id ?? '');
  const [wholeClass, setWholeClass] = useState(true);
  const [students, setStudents] = useState<Student[]>([]);
  const [pickedStudents, setPickedStudents] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!cohortId) return;
    loadCohortStudents(cohortId).then(list => {
      setStudents(list);
      setPickedStudents(new Set(list.map(s => s.id)));
    });
  }, [cohortId]);

  const handleFilePick = (f: File | null) => {
    setFile(f);
    if (f && !title.trim()) {
      setTitle(f.name.replace(/\.[^/.]+$/, ''));
      if (/\.(xlsx|csv|tsv)$/i.test(f.name)) setCategory('spreadsheet');
    }
  };

  const save = async () => {
    if (!title.trim()) return toast.error('Enter a title.');
    if (!cohortId) return toast.error('Choose which class or extra-mural to share with.');
    if (kind === 'file' && !file) return toast.error('Choose a file to upload.');
    if (kind === 'link' && !/^https?:\/\//.test(linkUrl.trim())) return toast.error('Enter a valid URL starting with https://');
    if (!wholeClass && pickedStudents.size === 0) return toast.error('Select at least one student.');

    setBusy(true);
    try {
      const path = kind === 'file' && file ? await uploadSchoolFile(schoolId, file) : null;
      const inserted = must(await supabase.from('sch_resources').insert({
        school_id: schoolId,
        title: title.trim(),
        body: body.trim() || null,
        category: kind === 'link' ? 'link' : category,
        file_path: path,
        file_name: file?.name ?? null,
        mime_type: file?.type ?? null,
        link_url: kind === 'link' ? linkUrl.trim() : null,
        audience: 'cohort',
        audience_cohort_id: cohortId,
        uploaded_by: user?.id,
      }).select('id')) as { id: string }[];

      const resId = inserted[0]?.id;
      if (resId && !wholeClass) {
        must(await supabase.from('sch_resource_shares').insert(
          [...pickedStudents].map(student_id => ({ resource_id: resId, student_id })),
        ));
      }

      toast.success('Resource shared with students.');
      onSaved();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Upload & Share Resource"
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Uploading…' : 'Share resource'}
          </button>
        </>
      )}
    >
      <div className="sch-segment" style={{ marginBottom: '.75rem' }}>
        <button type="button" className={kind === 'file' ? 'active' : ''} onClick={() => setKind('file')}><FileUp size={18} /> Upload File</button>
        <button type="button" className={kind === 'link' ? 'active' : ''} onClick={() => setKind('link')}><Link2 size={18} /> Reference Link</button>
      </div>

      <div className="sch-grid-2">
        <Field label="Title"><input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Term 2 Past Paper — Geography" /></Field>
        <Field label="Category">
          <select value={category} onChange={e => setCategory(e.target.value)}>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>

      {kind === 'file' ? (
        <div className="sch-dropzone" onClick={() => fileInput.current?.click()}>
          <UploadCloud size={32} />
          <strong>{file ? file.name : 'Click to choose file'}</strong>
          <small>{file ? `${(file.size / 1024).toFixed(0)} KB` : 'PDF, Word (.docx), Excel (.xlsx), images, study notes…'}</small>
          <input ref={fileInput} type="file" hidden onChange={e => handleFilePick(e.target.files?.[0] ?? null)} />
        </div>
      ) : (
        <Field label="Link URL"><input type="url" value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://…" /></Field>
      )}

      <Field label="Description / Study Notes (optional)">
        <textarea rows={3} value={body} onChange={e => setBody(e.target.value)} />
      </Field>

      <Field label="Share with Class / Extra-Mural">
        <select value={cohortId} onChange={e => setCohortId(e.target.value)}>
          <option value="">— Choose class —</option>
          {myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>

      {cohortId && (
        <div className="sch-inset">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Students who can view this material</strong>
            <label className="sch-check-inline">
              <input type="checkbox" checked={wholeClass} onChange={e => setWholeClass(e.target.checked)} />
              <span>Entire class ({students.length})</span>
            </label>
          </div>
          {!wholeClass && (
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
      )}
    </Modal>
  );
}
