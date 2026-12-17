import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Award, Lock, MessageCircle, PenSquare, Search, Send } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, describeScope, initials, loadAssignments, loadMembers,
  managesCohort, must, supabase, timeAgo,
} from '../lib/api';
import type { Conversation, Member, Message, RoleAssignment } from '../lib/types';
import { Badge, Empty, Field, Loading, Modal, PageHeader, useToast } from '../components/ui';

type ConvRow = Conversation & { last_read_at: string | null; members: string[] };

export default function Inbox() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { school, isStaff, isClassRep } = useSchool();
  const [convs, setConvs] = useState<ConvRow[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<RoleAssignment[]>([]);
  const [loading, setLoading] = useState(true);

  const canSendMessages = isStaff || isClassRep;
  const composing = params.get('new') === '1' && canSendMessages;

  const load = useCallback(async () => {
    if (!school || !user) return;
    const [mine, m, r] = await Promise.all([
      supabase
        .from('sch_conversation_members')
        .select('last_read_at, sch_conversations!inner(*, sch_conversation_members(user_id))')
        .eq('user_id', user.id)
        .eq('sch_conversations.school_id', school.id),
      loadMembers(school.id),
      loadAssignments(school.id),
    ]);
    const rows = (mine.data ?? []) as unknown as {
      last_read_at: string | null;
      sch_conversations: Conversation & { sch_conversation_members: { user_id: string }[] };
    }[];
    setConvs(
      rows
        .map(row => ({
          ...row.sch_conversations,
          last_read_at: row.last_read_at,
          members: row.sch_conversations.sch_conversation_members.map(x => x.user_id),
        }))
        .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at)),
    );
    setMembers(m);
    setRoles(r);
    setLoading(false);
  }, [school, user]);

  useEffect(() => { load(); }, [load]);

  const nameOf = useCallback(
    (uid: string) => members.find(m => m.user_id === uid)?.full_name || 'School member',
    [members],
  );
  const roleOf = useCallback(
    (uid: string) => {
      const r = roles.filter(x => x.user_id === uid);
      if (r.some(x => x.role === 'class_rep')) {
        const base = members.find(m => m.user_id === uid)?.member_title;
        return `${base === 'parent' ? 'Parent' : 'Student'} · Class Rep`;
      }
      return r.length ? ROLE_LABELS[r[0].role] : 'Member';
    },
    [roles, members],
  );

  return (
    <div className={`sch-page sch-inbox ${id ? 'sch-inbox-open' : ''}`}>
      <div className="sch-inbox-list">
        <PageHeader
          icon={<MessageCircle size={28} />}
          title="Message Centre"
          actions={
            canSendMessages ? (
              <button className="sch-btn sch-btn-primary" onClick={() => setParams({ new: '1' })}>
                <PenSquare size={20} /> New message
              </button>
            ) : undefined
          }
        />

        {!isStaff && (
          <div className="sch-inset" style={{ marginBottom: '.85rem' }}>
            {isClassRep ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
                <Award size={18} className="sch-accent" />
                <strong>You are a Class Representative</strong> — you can message your teachers and coaches directly.
              </span>
            ) : (
              <span style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }} className="sch-muted">
                <Lock size={18} />
                Only assigned <strong>Class Representatives</strong> can send messages directly to teachers and coaches.
              </span>
            )}
          </div>
        )}

        {loading ? <Loading /> : convs.length === 0 ? (
          <Empty
            icon={<MessageCircle size={36} />}
            title="No messages yet"
            text={
              canSendMessages
                ? 'Tap “New message” to start a conversation.'
                : 'Messages from your teacher or school will appear here.'
            }
          />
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
                      <small>{others.map(u => `${nameOf(u)} (${roleOf(u)})`).join(', ')}</small>
                    </span>
                    <span className="sch-conv-meta">
                      <small>{timeAgo(c.last_message_at)}</small>
                      {unread && <span className="sch-dot" aria-label="Unread" />}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="sch-inbox-thread">
        {id ? (
          <Thread
            key={id}
            conversation={convs.find(c => c.id === id)}
            nameOf={nameOf}
            roleOf={roleOf}
            canSend={canSendMessages}
            onRead={load}
          />
        ) : (
          <div className="sch-hide-sm">
            <Empty icon={<MessageCircle size={36} />} title="Choose a conversation" />
          </div>
        )}
      </div>

      {composing && school && (
        <Compose members={members} roles={roles} onClose={() => setParams({})} onSent={load} />
      )}
    </div>
  );
}

function Thread({
  conversation,
  nameOf,
  roleOf,
  canSend,
  onRead,
}: {
  conversation?: ConvRow;
  nameOf: (u: string) => string;
  roleOf: (u: string) => string;
  canSend: boolean;
  onRead: () => void;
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
    supabase.from('sch_messages').select('*').eq('conversation_id', id).order('created_at')
      .then(({ data }) => setMessages((data ?? []) as Message[]));
    supabase.from('sch_conversation_members').update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', id).eq('user_id', user.id).then(() => onRead());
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
    if (!text.trim() || !id || !user || !canSend) return;
    setSending(true);
    try {
      const msg = must(await supabase.from('sch_messages').insert({
        conversation_id: id,
        sender_id: user.id,
        body: text.trim(),
      }).select().single()) as Message;
      setMessages(m => m.some(x => x.id === msg.id) ? m : [...m, msg]);
      setText('');
    } catch (err) {
      toast.error(err);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="sch-thread sch-card">
      <div className="sch-thread-head">
        <Link to="/app/inbox" className="sch-icon-btn sch-show-sm" aria-label="Back"><ArrowLeft size={22} /></Link>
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
      {canSend ? (
        <form className="sch-thread-compose" onSubmit={send}>
          <textarea
            rows={2}
            placeholder="Write a message…"
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e); } }}
          />
          <button className="sch-btn sch-btn-primary" disabled={sending || !text.trim()} aria-label="Send">
            <Send size={20} />
          </button>
        </form>
      ) : (
        <div style={{ padding: '.75rem 1rem', borderTop: '1px solid var(--sch-border)' }} className="sch-muted">
          Only Class Representatives can reply directly to teachers and coaches.
        </div>
      )}
    </div>
  );
}

function Compose({
  members,
  roles,
  onClose,
  onSent,
}: {
  members: Member[];
  roles: RoleAssignment[];
  onClose: () => void;
  onSent: () => void;
}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { school, isStaff, children, cohorts } = useSchool();
  const toast = useToast();

  const [to, setTo] = useState<string[]>(params.get('to') ? [params.get('to') as string] : []);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [query, setQuery] = useState('');
  const [myCohortIds, setMyCohortIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isStaff || children.length === 0) return;
    supabase.from('sch_cohort_students').select('cohort_id').in('student_id', children.map(c => c.id))
      .then(({ data }) => setMyCohortIds((data ?? []).map(r => r.cohort_id as string)));
  }, [isStaff, children]);

  // Class Reps can message teachers/coaches of their class (and school admins)
  const recipients = useMemo(() => {
    if (!isStaff) {
      const myClasses = cohorts.filter(c => myCohortIds.includes(c.id));
      return members.filter(m => {
        if (m.user_id === user?.id) return false;
        const mRoles = roles.filter(r => r.user_id === m.user_id);
        const isTeacherOfMyClass = myClasses.some(c => c.teacher_id === m.user_id || managesCohort(mRoles, c, m.user_id));
        const isLeader = mRoles.some(r => r.role === 'super_admin' || r.role === 'admin');
        return isTeacherOfMyClass || isLeader;
      });
    }
    const q = query.trim().toLowerCase();
    return members.filter(m =>
      m.user_id !== user?.id &&
      (!q || m.full_name.toLowerCase().includes(q) || (m.email ?? '').toLowerCase().includes(q)),
    );
  }, [isStaff, cohorts, myCohortIds, members, roles, user?.id, query]);

  const toggle = (uid: string) => setTo(t => (t.includes(uid) ? t.filter(x => x !== uid) : [...t, uid]));

  const send = async () => {
    if (!school) return;
    if (!to.length) return toast.error('Choose a recipient.');
    if (!body.trim()) return toast.error('Write your message.');
    setBusy(true);
    try {
      const cid = must(await supabase.rpc('sch_start_conversation', {
        p_school: school.id,
        p_recipients: to,
        p_subject: subject || 'Class Message',
        p_body: body,
        p_student: !isStaff && children[0] ? children[0].id : null,
      })) as string;
      toast.success('Message sent.');
      onSent();
      navigate(`/app/inbox/${cid}`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New Message"
      onClose={onClose}
      wide
      footer={(
        <>
          <button className="sch-btn sch-btn-ghost" onClick={onClose}>Cancel</button>
          <button className="sch-btn sch-btn-primary" onClick={send} disabled={busy}>
            <Send size={18} /> {busy ? 'Sending…' : 'Send'}
          </button>
        </>
      )}
    >
      {isStaff && (
        <div className="sch-search" style={{ marginBottom: '.5rem' }}>
          <Search size={18} />
          <input placeholder="Search teachers, coaches, or Class Representatives…" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
      )}
      <Field label={isStaff ? 'Recipients' : 'Send to your Teacher / Coach'}>
        <div className="sch-pick-list">
          {recipients.slice(0, 30).map(m => {
            const mRoles = roles.filter(r => r.user_id === m.user_id);
            const isRep = mRoles.some(r => r.role === 'class_rep');
            return (
              <button
                type="button"
                key={m.id}
                className={`sch-pick ${to.includes(m.user_id) ? 'active' : ''}`}
                onClick={() => toggle(m.user_id)}
              >
                <span className="sch-avatar">{initials(m.full_name)}</span>
                <span className="sch-list-main">
                  <strong>{m.full_name || m.email}</strong>
                  <small>
                    {mRoles.map(r => `${ROLE_LABELS[r.role]}${['teacher', 'coach'].includes(r.role) ? ` · ${describeScope(r, cohorts)}` : ''}`).join(', ')}
                  </small>
                </span>
                {isRep && <Badge tone="role">Class Rep</Badge>}
              </button>
            );
          })}
          {recipients.length === 0 && <p className="sch-muted">No matching recipients found.</p>}
        </div>
      </Field>
      <Field label="Subject"><input value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. Class update / Homework question" /></Field>
      <Field label="Message"><textarea rows={5} value={body} onChange={e => setBody(e.target.value)} /></Field>
    </Modal>
  );
}
