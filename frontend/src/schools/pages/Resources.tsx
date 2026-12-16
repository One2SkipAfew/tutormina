import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, ExternalLink, FileUp, FolderOpen, Link2, Megaphone, Plus, Trash2, UploadCloud } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { cohortsForView, fullName, must, openSchoolFile, supabase, timeAgo, uploadSchoolFile } from '../lib/api';
import type { Audience, Resource, Student } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

const CATEGORIES: Record<string, string> = {
  notice: 'Notice', notes: 'Notes', worksheet: 'Homework / worksheet', past_paper: 'Past paper', video: 'Video', link: 'Link', other: 'Other',
};

export default function Resources() {
  const { school, view, cohorts, assignments } = useSchool();
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'notice' | 'files'>('all');
  const [sharing, setSharing] = useState(params.get('add') === '1' || params.get('notice') === '1');
  const canShare = view !== 'parent';
  const isLeaderView = view === 'leader';

  const load = useCallback(async () => {
    if (!school) return;
    const data = must(await supabase.from('sch_resources').select('*').eq('school_id', school.id).order('created_at', { ascending: false }).limit(200)) as Resource[];
    setItems(data);
    setLoading(false);
  }, [school]);
  useEffect(() => { load(); }, [load]);

  const shown = items.filter(i => filter === 'all' || (filter === 'notice' ? i.category === 'notice' : i.category !== 'notice'));

  const audienceText = (r: Resource) => {
    switch (r.audience) {
      case 'school': return 'Everyone';
      case 'staff': return 'Staff only';
      case 'parents': return 'All parents';
      case 'grade': return r.audience_grade ?? 'A grade';
      case 'cohort': return cohorts.find(c => c.id === r.audience_cohort_id)?.name ?? 'A class';
      case 'student': return 'One learner';
    }
  };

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
      toast.success('Deleted.');
      load();
    } catch (err) { toast.error(err); }
  };

  const closeShare = () => { setSharing(false); if (params.toString()) setParams({}, { replace: true }); };

  return (
    <div className="sch-page">
      <PageHeader icon={<FolderOpen size={28} />} title={view === 'parent' ? 'Notices & Homework' : 'Notices & Files'}
        subtitle={view === 'parent' ? 'Everything the school has shared with you.' : 'Share notices, homework, notes and links with exactly the right people.'}
        actions={canShare && <button className="sch-btn sch-btn-primary" onClick={() => setSharing(true)}><Plus size={20} /> Share something</button>} />

      <div className="sch-tabs">
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
        <button className={filter === 'notice' ? 'active' : ''} onClick={() => setFilter('notice')}>Notices</button>
        <button className={filter === 'files' ? 'active' : ''} onClick={() => setFilter('files')}>Files & links</button>
      </div>

      {loading ? <Loading /> : shown.length === 0 ? <Empty icon={<FolderOpen size={36} />} title="Nothing shared yet" /> : (
        <div className="sch-resource-list">
          {shown.map(r => (
            <article key={r.id} className="sch-card sch-resource">
              <div className="sch-resource-icon">{r.category === 'notice' ? <Megaphone size={24} /> : r.link_url ? <Link2 size={24} /> : <FileUp size={24} />}</div>
              <div className="sch-resource-main">
                <h3>{r.title}</h3>
                <div className="sch-chips">
                  <Badge>{CATEGORIES[r.category] ?? r.category}</Badge>
                  {view !== 'parent' && <Badge tone="role">For: {audienceText(r)}</Badge>}
                  <small className="sch-muted">{timeAgo(r.created_at)}</small>
                </div>
                {r.body && <p className="sch-resource-body">{r.body}</p>}
                <div className="sch-row-actions">
                  {r.file_path && <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => open(r)}><Download size={18} /> Open {r.file_name ? `“${r.file_name}”` : 'file'}</button>}
                  {r.link_url && <button className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => open(r)}><ExternalLink size={18} /> Open link</button>}
                  {(r.uploaded_by === user?.id || isLeaderView) && <button className="sch-icon-btn" aria-label="Delete" onClick={() => remove(r)}><Trash2 size={18} /></button>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {sharing && school && (
        <ShareModal schoolId={school.id} isLeader={isLeaderView}
          myCohorts={isLeaderView ? cohorts : cohortsForView(view, assignments, cohorts)}
          initialCohort={params.get('cohort')} asNotice={params.get('notice') === '1'}
          onClose={closeShare} onSaved={() => { closeShare(); load(); }} />
      )}
    </div>
  );
}

function ShareModal({ schoolId, isLeader, myCohorts, initialCohort, asNotice, onClose, onSaved }: {
  schoolId: string; isLeader: boolean; myCohorts: ReturnType<typeof cohortsForView>; initialCohort: string | null; asNotice: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const { user } = useAuth();
  const { cohorts } = useSchool();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<'notice' | 'file' | 'link'>(asNotice ? 'notice' : 'file');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('worksheet');
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [audience, setAudience] = useState<Audience>(initialCohort ? 'cohort' : isLeader ? 'school' : 'cohort');
  const [cohortId, setCohortId] = useState(initialCohort ?? myCohorts[0]?.id ?? '');
  const [grade, setGrade] = useState('');
  const [studentId, setStudentId] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const grades = [...new Set(cohorts.filter(c => c.grade).map(c => c.grade as string))].sort();

  useEffect(() => {
    if (audience !== 'student') return;
    supabase.from('sch_students').select('*').eq('school_id', schoolId).order('last_name').then(({ data }) => setStudents((data ?? []) as Student[]));
  }, [audience, schoolId]);

  const audiences: { value: Audience; label: string }[] = [
    ...(isLeader ? [{ value: 'school' as Audience, label: 'Everyone' }, { value: 'parents' as Audience, label: 'All parents' }] : []),
    { value: 'cohort', label: 'A class or team' },
    { value: 'grade', label: 'A whole grade' },
    { value: 'student', label: 'One learner’s family' },
    { value: 'staff', label: 'Staff only' },
  ];

  const save = async () => {
    if (!title.trim()) return toast.error('Give it a title.');
    if (kind === 'file' && !file) return toast.error('Choose a file to upload.');
    if (kind === 'link' && !/^https?:\/\//.test(link.trim())) return toast.error('Paste a full link starting with http:// or https://');
    if (audience === 'cohort' && !cohortId) return toast.error('Choose the class or team.');
    if (audience === 'grade' && !grade) return toast.error('Choose the grade.');
    if (audience === 'student' && !studentId) return toast.error('Choose the learner.');
    setBusy(true);
    try {
      const path = kind === 'file' && file ? await uploadSchoolFile(schoolId, file) : null;
      must(await supabase.from('sch_resources').insert({
        school_id: schoolId, title: title.trim(), body: body.trim() || null,
        category: kind === 'notice' ? 'notice' : kind === 'link' ? (category === 'worksheet' ? 'link' : category) : category,
        file_path: path, file_name: file?.name ?? null, link_url: kind === 'link' ? link.trim() : null,
        audience, audience_grade: audience === 'grade' ? grade : null, audience_cohort_id: audience === 'cohort' ? cohortId : null,
        audience_student_id: audience === 'student' ? studentId : null, uploaded_by: user?.id,
      }));
      toast.success(kind === 'notice' ? 'Notice posted.' : 'Shared successfully.');
      onSaved();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };

  return (
    <Modal title="Share something" onClose={onClose} wide
      footer={<><button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={save} disabled={busy}>{busy ? 'Sharing…' : 'Share'}</button></>}>
      <Field label="What are you sharing?">
        <div className="sch-segment">
          <button type="button" className={kind === 'notice' ? 'active' : ''} onClick={() => setKind('notice')}><Megaphone size={18} /> Notice</button>
          <button type="button" className={kind === 'file' ? 'active' : ''} onClick={() => setKind('file')}><FileUp size={18} /> File</button>
          <button type="button" className={kind === 'link' ? 'active' : ''} onClick={() => setKind('link')}><Link2 size={18} /> Link</button>
        </div>
      </Field>
      <Field label="Title"><input value={title} onChange={e => setTitle(e.target.value)} placeholder={kind === 'notice' ? 'e.g. Sports day on Friday' : 'e.g. Fractions worksheet'} /></Field>
      {kind !== 'notice' && (
        <Field label="Type">
          <select value={category} onChange={e => setCategory(e.target.value)}>
            {Object.entries(CATEGORIES).filter(([k]) => k !== 'notice').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      )}
      {kind === 'file' && (
        <div className={`sch-dropzone ${dragging ? 'active' : ''}`}
          onClick={() => fileInput.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); }}>
          <UploadCloud size={36} />
          <strong>{file ? file.name : 'Tap to choose a file'}</strong>
          <small>{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : 'or drag it here — PDF, Word, pictures, slides…'}</small>
          <input ref={fileInput} type="file" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} />
        </div>
      )}
      {kind === 'link' && <Field label="Link"><input type="url" value={link} onChange={e => setLink(e.target.value)} placeholder="https://" /></Field>}
      <Field label={kind === 'notice' ? 'Message' : 'Instructions (optional)'}><textarea rows={kind === 'notice' ? 5 : 3} value={body} onChange={e => setBody(e.target.value)} /></Field>

      <Field label="Who should see it?">
        <div className="sch-segment sch-segment-wrap">
          {audiences.map(a => <button type="button" key={a.value} className={audience === a.value ? 'active' : ''} onClick={() => setAudience(a.value)}>{a.label}</button>)}
        </div>
      </Field>
      {audience === 'cohort' && (
        <Field label="Class or team"><select value={cohortId} onChange={e => setCohortId(e.target.value)}><option value="">— Choose —</option>{myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      )}
      {audience === 'grade' && (
        <Field label="Grade"><select value={grade} onChange={e => setGrade(e.target.value)}><option value="">— Choose —</option>{grades.map(g => <option key={g}>{g}</option>)}</select></Field>
      )}
      {audience === 'student' && (
        <Field label="Learner"><select value={studentId} onChange={e => setStudentId(e.target.value)}><option value="">— Choose —</option>{students.map(s => <option key={s.id} value={s.id}>{fullName(s)} ({s.grade})</option>)}</select></Field>
      )}
    </Modal>
  );
}
