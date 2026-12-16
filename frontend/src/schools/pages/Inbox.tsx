import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, MessageCircle, PenSquare, Search, Send } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { ROLE_LABELS, describeScope, fullName, initials, loadAssignments, loadMembers, managesCohort, must, supabase, timeAgo } from '../lib/api';
import type { Conversation, Guardian, Member, Message, RoleAssignment, Student } from '../lib/types';
import { Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

type ConvRow = Conversation & { last_read_at: string | null; members: string[] };

export default function Inbox() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { school } = useSchool();
  const [convs, setConvs] = useState<ConvRow[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<RoleAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const composing = params.get('new') === '1';

  const load = useCallback(async () => {
    if (!school || !user) return;
    const [mine, m, r] = await Promise.all([
      supabase.from('sch_conversation_members').select('last_read_at, sch_conversations!inner(*, sch_conversation_members(user_id))')
        .eq('user_id', user.id).eq('sch_conversations.school_id', school.id),
      loadMembers(school.id),
      loadAssignments(school.id),
    ]);
    const rows = (mine.data ?? []) as unknown as { last_read_at: string | null; sch_conversations: Conversation & { sch_conversation_members: { user_id: string }[] } }[];
    setConvs(rows.map(r => ({ ...r.sch_conversations, last_read_at: r.last_read_at, members: r.sch_conversations.sch_conversation_members.map(x => x.user_id) }))
      .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at)));
    setMembers(m); setRoles(r);
    setLoading(false);
  }, [school, user]);

  useEffect(() => { load(); }, [load]);

  const nameOf = useCallback((uid: string) => members.find(m => m.user_id === uid)?.full_name || 'School member', [members]);
  const roleOf = useCallback((uid: string) => {
    const r = roles.filter(x => x.user_id === uid && x.role !== 'parent');
    return r.length ? ROLE_LABELS[r[0].role] : 'Parent';
  }, [roles]);

  return (
    <div className={`sch-page sch-inbox ${id ? 'sch-inbox-open' : ''}`}>
      <div className="sch-inbox-list">
        <PageHeader icon={<MessageCircle size={28} />} title="Messages"
          actions={<button className="sch-btn sch-btn-primary" onClick={() => setParams({ new: '1' })}><PenSquare size={20} /> New message</button>} />
        {loading ? <Loading /> : convs.length === 0 ? (
          <Empty icon={<MessageCircle size={36} />} title="No messages yet" text="Tap “New message” to write to a teacher, coach or parent." />
        ) : (
          <ul className="sch-list sch-card">
            {convs.map(c => {
              const others = c.members.filter(u => u !== user?.id);
              const unread = !c.last_read_at || c.last_read_at < c.last_message_at;
              return (
                <li key={c.id}>
                  <Link to={`/app/inbox/${c.id}`} className={`sch-list-row sch-conv ${c.id === id ? 'active' : ''} ${unread ? 'unread' : ''}`}>
                    <span className="sch-avatar">{initials(nameOf(others[0] ?? ''))}</span>
                    <span className="sch-list-main">
                      <strong>{c.subject}</strong>
                      <small>{others.map(nameOf).join(', ')}</small>
                    </span>
                    <span className="sch-conv-meta"><small>{timeAgo(c.last_message_at)}</small>{unread && <span className="sch-dot" aria-label="Unread" />}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="sch-inbox-thread">
        {id ? <Thread key={id} conversation={convs.find(c => c.id === id)} nameOf={nameOf} roleOf={roleOf} onRead={load} />
          : <div className="sch-hide-sm"><Empty icon={<MessageCircle size={36} />} title="Choose a conversation" /></div>}
      </div>
      {composing && school && (
        <Compose members={members} roles={roles} onClose={() => setParams({})} onSent={load} />
      )}
    </div>
  );
}

function Thread({ conversation, nameOf, roleOf, onRead }: {
  conversation?: ConvRow; nameOf: (u: string) => string; roleOf: (u: string) => string; onRead: () => void;
}) {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!id || !user) return;
    supabase.from('sch_messages').select('*').eq('conversation_id', id).order('created_at').then(({ data }) => setMessages((data ?? []) as Message[]));
    supabase.from('sch_conversation_members').update({ last_read_at: new Date().toISOString() }).eq('conversation_id', id).eq('user_id', user.id).then(() => onRead());
    const channel = supabase.channel(`sch-thread-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sch_messages', filter: `conversation_id=eq.${id}` },
        payload => setMessages(m => m.some(x => x.id === (payload.new as Message).id) ? m : [...m, payload.new as Message]))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !id || !user) return;
    setSending(true);
    try {
      const msg = must(await supabase.from('sch_messages').insert({ conversation_id: id, sender_id: user.id, body: text.trim() }).select().single()) as Message;
      setMessages(m => m.some(x => x.id === msg.id) ? m : [...m, msg]);
      setText('');
    } catch (err) { toast.error(err); } finally { setSending(false); }
  };

  return (
    <div className="sch-thread sch-card">
      <div className="sch-thread-head">
        <Link to="/app/inbox" className="sch-icon-btn sch-show-sm" aria-label="Back to messages"><ArrowLeft size={22} /></Link>
        <div>
          <strong>{conversation?.subject ?? 'Conversation'}</strong>
          <small>{conversation?.members.filter(u => u !== user?.id).map(u => `${nameOf(u)} (${roleOf(u)})`).join(', ')}</small>
        </div>
      </div>
      <div className="sch-thread-body">
        {messages.map(m => (
          <div key={m.id} className={`sch-bubble ${m.sender_id === user?.id ? 'mine' : ''}`}>
            {m.sender_id !== user?.id && <small className="sch-bubble-name">{nameOf(m.sender_id)}</small>}
            <p>{m.body}</p>
            <small className="sch-bubble-time">{timeAgo(m.created_at)}</small>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form className="sch-thread-compose" onSubmit={send}>
        <textarea rows={2} placeholder="Write a reply…" value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e); } }} />
        <button className="sch-btn sch-btn-primary" disabled={sending || !text.trim()} aria-label="Send"><Send size={20} /></button>
      </form>
    </div>
  );
}

function Compose({ members, roles, onClose, onSent }: { members: Member[]; roles: RoleAssignment[]; onClose: () => void; onSent: () => void }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { school, view, children, cohorts } = useSchool();
  const toast = useToast();
  const [to, setTo] = useState<string[]>(params.get('to') ? [params.get('to') as string] : []);
  const [studentId, setStudentId] = useState(params.get('student') ?? (view === 'parent' && children.length === 1 ? children[0].id : ''));
  const [subject, setSubject] = useState(params.get('subject') ? `Question about ${params.get('subject')}` : '');
  const [body, setBody] = useState('');
  const [query, setQuery] = useState('');
  const [childCohorts, setChildCohorts] = useState<string[]>([]);
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [roll, setRoll] = useState<Student[]>([]);
  const [busy, setBusy] = useState(false);

  // Parents: work out which teachers and coaches look after this child.
  useEffect(() => {
    if (!studentId) { setChildCohorts([]); return; }
    supabase.from('sch_cohort_students').select('cohort_id').eq('student_id', studentId)
      .then(({ data }) => setChildCohorts((data ?? []).map(r => r.cohort_id as string)));
  }, [studentId]);

  // Staff: allow "message the parents of a learner".
  useEffect(() => {
    if (view === 'parent' || !school) return;
    Promise.all([
      supabase.from('sch_guardians').select('*').eq('school_id', school.id),
      supabase.from('sch_students').select('*').eq('school_id', school.id).order('last_name'),
    ]).then(([g, s]) => { setGuardians((g.data ?? []) as Guardian[]); setRoll((s.data ?? []) as Student[]); });
  }, [view, school]);

  const staffFor = useMemo(() => {
    const relevant = cohorts.filter(c => childCohorts.includes(c.id));
    return members.filter(m => m.user_id !== user?.id && relevant.some(c => managesCohort(roles.filter(r => r.user_id === m.user_id && r.role !== 'super_admin' && !(r.role === 'admin' && !r.grade && !r.sport && !r.cohort_id)), c)));
  }, [members, roles, cohorts, childCohorts, user]);

  const office = members.filter(m => m.user_id !== user?.id && roles.some(r => r.user_id === m.user_id && (r.role === 'super_admin' || r.role === 'admin')));
  const everyone = members.filter(m => m.user_id !== user?.id && (m.full_name.toLowerCase().includes(query.toLowerCase()) || (m.email ?? '').toLowerCase().includes(query.toLowerCase())));
  const toggle = (uid: string) => setTo(t => t.includes(uid) ? t.filter(x => x !== uid) : [...t, uid]);
  const describe = (uid: string) => roles.filter(r => r.user_id === uid).map(r => `${ROLE_LABELS[r.role]}${r.role === 'teacher' || r.role === 'coach' ? ` · ${describeScope(r, cohorts)}` : ''}`).join(', ');

  const PersonPick = ({ m }: { m: Member }) => (
    <button type="button" className={`sch-pick ${to.includes(m.user_id) ? 'active' : ''}`} onClick={() => toggle(m.user_id)}>
      <span className="sch-avatar">{initials(m.full_name)}</span>
      <span className="sch-list-main"><strong>{m.full_name || m.email}</strong><small>{describe(m.user_id)}</small></span>
    </button>
  );

  const send = async () => {
    if (!school) return;
    if (!to.length) return toast.error('Choose who to send it to.');
    if (!body.trim()) return toast.error('Write your message.');
    setBusy(true);
    try {
      const cid = must(await supabase.rpc('sch_start_conversation', {
        p_school: school.id, p_recipients: to, p_subject: subject || 'Message', p_body: body, p_student: studentId || null,
      })) as string;
      toast.success('Message sent.');
      onSent();
      navigate(`/app/inbox/${cid}`);
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };

  return (
    <Modal title="New message" onClose={onClose} wide
      footer={<><button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button><button className="sch-btn sch-btn-primary" onClick={send} disabled={busy}><Send size={20} /> {busy ? 'Sending…' : 'Send'}</button></>}>
      {view === 'parent' ? (
        <>
          {children.length > 1 && (
            <Field label="About which child?">
              <div className="sch-segment sch-segment-wrap">
                {children.map(c => <button type="button" key={c.id} className={studentId === c.id ? 'active' : ''} onClick={() => setStudentId(c.id)}>{c.first_name}</button>)}
              </div>
            </Field>
          )}
          <Field label="Send to">
            <div className="sch-pick-list">
              {staffFor.map(m => <PersonPick key={m.id} m={m} />)}
              {office.filter(m => !staffFor.includes(m)).map(m => <PersonPick key={m.id} m={m} />)}
              {staffFor.length === 0 && office.length === 0 && <p className="sch-muted">No teachers found yet.</p>}
            </div>
          </Field>
        </>
      ) : (
        <>
          <Field label="Message the parents of a learner (optional)">
            <select value={studentId} onChange={e => {
              const sid = e.target.value;
              setStudentId(sid);
              const parentIds = guardians.filter(g => g.student_id === sid).map(g => g.user_id);
              if (parentIds.length) setTo(t => [...new Set([...t, ...parentIds])]);
              else if (sid) toast.info('No parent account is linked to this learner yet.');
            }}>
              <option value="">—</option>
              {roll.map(s => <option key={s.id} value={s.id}>{fullName(s)} ({s.grade})</option>)}
            </select>
          </Field>
          <Field label="Send to">
            <div className="sch-search"><Search size={18} /><input placeholder="Search staff and parents" value={query} onChange={e => setQuery(e.target.value)} /></div>
            <div className="sch-pick-list">
              {[...everyone.filter(m => to.includes(m.user_id)), ...everyone.filter(m => !to.includes(m.user_id))].slice(0, 30).map(m => <PersonPick key={m.id} m={m} />)}
            </div>
          </Field>
        </>
      )}
      <Field label="Subject"><input value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. Homework question" /></Field>
      <Field label="Message"><textarea rows={5} value={body} onChange={e => setBody(e.target.value)} /></Field>
    </Modal>
  );
}
