import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  SquarePen,
  Send,
  MessageSquare,
  FolderOpen,
  Calendar,
  Paperclip,
  ChevronLeft,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabaseClient';
import type {
  Conversation,
  LearnerType,
  Message,
  Profile,
  ProviderDetails,
  UserRole,
} from '../../types/lms';
import { getRoleDisplayName } from '../../types/lms';
import {
  getConversations,
  getMessages,
  sendMessage,
  subscribeToConversation,
  getMessageableContacts,
  getOrCreateConversation,
  markConversationRead,
} from '../../lib/messaging';
import { useModal, useToast } from '../../contexts/NotificationContext';
import { useMediaQuery, CHAT_SINGLE_PANE_QUERY } from '../../lib/useMediaQuery';
import { useVisualViewportHeight } from '../../lib/useVisualViewportHeight';
import BookingCalendarModal from '../../components/directory/BookingCalendarModal';
import StudentResourceAccessModal from '../../components/dashboard/StudentResourceAccessModal';
import '../../styles/messaging.css';

function getInitials(name?: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function ChatAvatar({
  url,
  name,
  size = 'md',
}: {
  url?: string | null;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(url && failedUrl !== url);

  return (
    <div className={`msg-avatar msg-avatar-${size}`} aria-hidden="true">
      {showImage && url ? (
        <img src={url} alt={name || ''} onError={() => setFailedUrl(url)} />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
}

function formatConversationTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isSameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) return 'Yesterday';

  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDayDivider(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatBubbleTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getShortRoleBadge(
  otherRole?: UserRole,
  otherLearnerType?: LearnerType | null,
  viewerRole?: UserRole
): { label: string; tone: 'coach' | 'tutor' | 'client' | 'student' | 'admin' } | null {
  if (!otherRole) return null;
  if (otherRole === 'coach') return { label: 'Coach', tone: 'coach' };
  if (otherRole === 'tutor') return { label: 'Tutor', tone: 'tutor' };
  if (otherRole === 'admin') return { label: 'Admin', tone: 'admin' };
  // Customer: if viewed by a coach (or learner_type is client), label as Client; otherwise Student
  if (viewerRole === 'coach' || otherLearnerType === 'client') {
    return { label: 'Client', tone: 'client' };
  }
  return { label: 'Student', tone: 'student' };
}

function getThreadSessionBadge(
  otherRole?: UserRole,
  otherLearnerType?: LearnerType | null,
  viewerRole?: UserRole
): { label: string; tone: 'coach' | 'tutor' | 'client' | 'student' | 'admin' } | null {
  if (!otherRole) return null;
  if (otherRole === 'coach') return { label: 'Coach · Client Session', tone: 'coach' };
  if (otherRole === 'tutor') return { label: 'Tutor · Student Session', tone: 'tutor' };
  if (otherRole === 'admin') return { label: 'Admin · Support', tone: 'admin' };
  if (viewerRole === 'coach' || otherLearnerType === 'client') {
    return { label: 'Client · Coaching Session', tone: 'client' };
  }
  return { label: 'Student · Tutoring Session', tone: 'student' };
}

export default function Messages() {
  const { user, profile: viewerProfile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(searchParams.get('c'));
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState(() => {
    return searchParams.get('template') === 'intro'
      ? 'Hi there! Thanks for viewing my profile. I offer a free 15-minute intro call if you would like to discuss how I can help you achieve your goals. You can book it directly from my profile.'
      : '';
  });
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const { showModal } = useModal();
  const { showToast } = useToast();

  const [showContactPicker, setShowContactPicker] = useState(false);
  const [contacts, setContacts] = useState<Profile[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

  // Quick-action modals launched right from the Thread Summary Header
  const [bookingProvider, setBookingProvider] = useState<(Profile & { provider_details?: ProviderDetails }) | null>(null);
  const [sharingStudent, setSharingStudent] = useState<{ id: string; first_name: string; last_name: string } | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const messagesBodyRef = useRef<HTMLDivElement | null>(null);

  // Phones show either the conversation list or one thread (list → thread), not both at once.
  const isSinglePane = useMediaQuery(CHAT_SINGLE_PANE_QUERY);
  const threadOpen = isSinglePane && Boolean(activeConversationId);
  useVisualViewportHeight(threadOpen);

  const loadConversations = useCallback(async () => {
    try {
      setLoadingConversations(true);
      const data = await getConversations();
      setConversations(data);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Load Failed',
        message: err instanceof Error ? err.message : 'Failed to load conversations',
        buttons: [
          { label: 'Retry', variant: 'outline', onClick: () => setRetryTick((t) => t + 1) },
          { label: 'Go to Dashboard', variant: 'primary', onClick: () => { window.location.href = '/dashboard'; } },
        ],
      });
    } finally {
      setLoadingConversations(false);
    }
  }, [showModal]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations, retryTick]);

  // On desktop, auto-select the first conversation when landing without a `?c=` param so the thread
  // pane isn't empty. Never on a phone: there it would skip the conversation list entirely.
  useEffect(() => {
    if (isSinglePane) return;
    if (!activeConversationId && !loadingConversations && conversations.length > 0) {
      setActiveConversationId(conversations[0].id);
      setSearchParams({ c: conversations[0].id }, { replace: true });
    }
  }, [isSinglePane, activeConversationId, loadingConversations, conversations, setSearchParams]);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    getMessages(activeConversationId)
      .then(async (data) => {
        if (cancelled) return;
        setMessages(data);
        await markConversationRead(activeConversationId);
        if (!cancelled) void loadConversations();
      })
      .catch((err) => {
        if (!cancelled) {
          showModal({
            type: 'error',
            title: 'Load Failed',
            message: err instanceof Error ? err.message : 'Failed to load messages',
            buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    channelRef.current?.unsubscribe();
    channelRef.current = subscribeToConversation(activeConversationId, (message) => {
      setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
      void markConversationRead(activeConversationId);
    });

    return () => {
      cancelled = true;
      channelRef.current?.unsubscribe();
      channelRef.current = null;
    };
  }, [activeConversationId, loadConversations, showModal]);

  // Keep the newest message in view. Scrolls the message pane itself: scrollIntoView() would also
  // scroll every ancestor, which on a phone drags the whole page (and the composer) out of place.
  useEffect(() => {
    const el = messagesBodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, activeConversationId, threadOpen]);

  const openConversation = (conversationId: string) => {
    setActiveConversationId(conversationId);
    setSearchParams({ c: conversationId }, { replace: true });
  };

  const closeConversation = () => {
    setActiveConversationId(null);
    setSearchParams({}, { replace: true });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || !draft.trim()) return;
    const body = draft;
    setDraft('');
    try {
      const message = await sendMessage(activeConversationId, body);
      setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
      void loadConversations();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to send message');
      setDraft(body);
    }
  };

  const openContactPicker = async () => {
    setShowContactPicker(true);
    setLoadingContacts(true);
    try {
      const data = await getMessageableContacts();
      setContacts(data);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Load Failed',
        message: err instanceof Error ? err.message : 'Failed to load contacts',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    } finally {
      setLoadingContacts(false);
    }
  };

  const startConversation = async (otherUserId: string) => {
    try {
      const conversation = await getOrCreateConversation(otherUserId);
      setShowContactPicker(false);
      await loadConversations();
      openConversation(conversation.id);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Action Failed',
        message: err instanceof Error ? err.message : 'Failed to start conversation',
        buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }],
      });
    }
  };

  const activeConversation = conversations.find((c) => c.id === activeConversationId);
  const viewerRole = viewerProfile?.role ?? 'customer';
  const otherRole = activeConversation?.other_participant_role;
  const isViewerProvider = viewerRole === 'tutor' || viewerRole === 'coach';
  const isOtherProvider = otherRole === 'tutor' || otherRole === 'coach';
  const isOtherCustomer = otherRole === 'customer';

  const handleBookSessionClick = async () => {
    if (!activeConversation?.other_participant_id) return;
    const targetId = activeConversation.other_participant_id;
    const { data } = await supabase
      .from('profiles')
      .select('*, provider_details(*)')
      .eq('id', targetId)
      .single();

    if (data) {
      const details = Array.isArray(data.provider_details) ? data.provider_details[0] : data.provider_details;
      setBookingProvider({ ...(data as Profile), provider_details: details });
    } else {
      navigate(`/directory/${targetId}`);
    }
  };

  const handleSharedResourcesClick = () => {
    if (isViewerProvider && isOtherCustomer && activeConversation?.other_participant_id) {
      setSharingStudent({
        id: activeConversation.other_participant_id,
        first_name: activeConversation.other_participant_first_name || activeConversation.other_participant_name || '',
        last_name: activeConversation.other_participant_last_name || '',
      });
      return;
    }
    navigate(isViewerProvider ? '/dashboard/resources' : '/dashboard/shared-drive');
  };

  const handleAttachResourceClick = () => {
    if (isViewerProvider && isOtherCustomer && activeConversation?.other_participant_id) {
      setSharingStudent({
        id: activeConversation.other_participant_id,
        first_name: activeConversation.other_participant_first_name || activeConversation.other_participant_name || '',
        last_name: activeConversation.other_participant_last_name || '',
      });
      return;
    }
    navigate(isViewerProvider ? '/dashboard/resources' : '/dashboard/shared-drive');
  };

  const threadBadge = activeConversation
    ? getThreadSessionBadge(
        activeConversation.other_participant_role,
        activeConversation.other_participant_learner_type,
        viewerRole
      )
    : null;

  return (
    <div className={`messages-page ${threadOpen ? 'thread-open' : ''}`}>
      {/* Left Conversation List */}
      <div className="messages-sidebar">
        <div className="messages-sidebar-header">
          <h2>Messages</h2>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openContactPicker}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', borderRadius: '999px' }}
          >
            <SquarePen size={14} />
            New message
          </button>
        </div>

        {loadingConversations ? (
          <div className="messages-empty-state">Loading conversations…</div>
        ) : conversations.length === 0 ? (
          <div className="messages-empty-state">
            No conversations yet. Book a session or message an admin to get started.
          </div>
        ) : (
          <ul className="conversation-list">
            {conversations.map((c) => {
              const roleBadge = getShortRoleBadge(
                c.other_participant_role,
                c.other_participant_learner_type,
                viewerRole
              );
              const timeLabel = formatConversationTimestamp(c.last_message_at || c.created_at);

              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`conversation-list-item ${c.id === activeConversationId ? 'active' : ''}`}
                    onClick={() => openConversation(c.id)}
                  >
                    <ChatAvatar
                      url={c.other_participant_avatar_url}
                      name={c.other_participant_name}
                      size="md"
                    />
                    <div className="conversation-list-item-content">
                      <div className="conversation-list-item-header">
                        <span className="conversation-list-item-name">{c.other_participant_name}</span>
                        <span className="conversation-list-item-meta">
                          {timeLabel && <span className="conversation-list-item-time">{timeLabel}</span>}
                          {!!c.unread_count && (
                            <span className="conversation-unread-badge">{c.unread_count}</span>
                          )}
                        </span>
                      </div>

                      <div className="conversation-list-item-subrow">
                        {roleBadge && (
                          <span className={`msg-role-pill ${roleBadge.tone}`}>{roleBadge.label}</span>
                        )}
                        <span className="conversation-list-item-preview">
                          {c.last_message_preview || 'Start a conversation…'}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Right Active Thread */}
      <div className="messages-thread">
        {!activeConversationId ? (
          <div className="messages-empty-state messages-thread-empty" style={{ flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ width: 48, height: 48, borderRadius: '12px', background: '#E2EFE6', color: '#265336', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <MessageSquare size={22} />
            </div>
            <div style={{ fontWeight: 600, color: '#151E17' }}>Select a conversation to start chatting</div>
          </div>
        ) : (
          <>
            {/* Summary & Quick Access Header Block */}
            <div className="messages-thread-header">
              <div className="thread-summary-profile">
                <button
                  type="button"
                  className="thread-back-btn"
                  onClick={closeConversation}
                  aria-label="Back to conversations"
                >
                  <ChevronLeft size={22} />
                </button>
                <ChatAvatar
                  url={activeConversation?.other_participant_avatar_url}
                  name={activeConversation?.other_participant_name}
                  size="lg"
                />
                <div className="thread-summary-details">
                  <div className="thread-summary-title-row">
                    <h3 className="thread-summary-name">
                      {activeConversation?.other_participant_name ?? 'Conversation'}
                    </h3>
                    {threadBadge && (
                      <span className={`msg-role-pill ${threadBadge.tone}`}>
                        {threadBadge.label}
                      </span>
                    )}
                  </div>
                  {activeConversation?.other_participant_subtitle && (
                    <p className="thread-summary-subtitle">
                      {activeConversation.other_participant_subtitle}
                    </p>
                  )}
                </div>
              </div>

              <div className="thread-quick-actions">
                <button
                  type="button"
                  className="thread-quick-btn secondary"
                  onClick={handleSharedResourcesClick}
                >
                  <FolderOpen size={15} />
                  <span>{isViewerProvider && isOtherCustomer ? 'Share Resources' : 'Shared Resources'}</span>
                </button>

                {isOtherProvider ? (
                  <button
                    type="button"
                    className="thread-quick-btn primary"
                    onClick={handleBookSessionClick}
                  >
                    <Calendar size={15} />
                    <span>Book Session</span>
                  </button>
                ) : isViewerProvider ? (
                  <button
                    type="button"
                    className="thread-quick-btn primary"
                    onClick={() => navigate('/dashboard/calendar')}
                  >
                    <Calendar size={15} />
                    <span>My Schedule</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="thread-quick-btn primary"
                    onClick={() => navigate('/dashboard/bookings')}
                  >
                    <Calendar size={15} />
                    <span>My Bookings</span>
                  </button>
                )}
              </div>
            </div>

            {/* Message Stream */}
            <div className="messages-thread-body" ref={messagesBodyRef}>
              {loadingMessages ? (
                <div className="messages-empty-state">Loading messages…</div>
              ) : messages.length === 0 ? (
                <div className="messages-empty-state" style={{ margin: 'auto 0' }}>
                  No messages yet. Say hello to {activeConversation?.other_participant_name ?? 'get started'}!
                </div>
              ) : (
                messages.map((m, idx) => {
                  const isOwn = m.sender_id === user?.id;
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  const dayLabel = formatDayDivider(m.created_at);
                  const prevDayLabel = prev ? formatDayDivider(prev.created_at) : null;
                  const showDateDivider = dayLabel !== prevDayLabel;

                  return (
                    <div key={m.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      {showDateDivider && (
                        <div className="message-date-divider">{dayLabel}</div>
                      )}
                      <div className={`message-row ${isOwn ? 'own' : 'other'}`}>
                        {!isOwn && (
                          <ChatAvatar
                            url={activeConversation?.other_participant_avatar_url}
                            name={activeConversation?.other_participant_name}
                            size="sm"
                          />
                        )}
                        <div className={`message-bubble ${isOwn ? 'own' : 'other'}`}>
                          <div className="message-bubble-body">{m.body}</div>
                          <span className="message-bubble-time">{formatBubbleTime(m.created_at)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Composer */}
            <form className="messages-thread-input" onSubmit={handleSend}>
              <button
                type="button"
                className="messages-attach-btn"
                onClick={handleAttachResourceClick}
                title={isViewerProvider && isOtherCustomer ? 'Share folders or files' : 'Open Shared Resources'}
                aria-label={isViewerProvider && isOtherCustomer ? 'Share folders or files' : 'Open Shared Resources'}
              >
                <Paperclip size={17} />
              </button>
              <input
                type="text"
                placeholder={`Message ${activeConversation?.other_participant_name ?? 'participant'}…`}
                aria-label="Write a message"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                enterKeyHint="send"
                autoComplete="off"
                autoCapitalize="sentences"
              />
              <button
                type="submit"
                className="btn btn-primary messages-send-btn"
                disabled={!draft.trim()}
                aria-label="Send message"
              >
                <span className="messages-send-label">Send</span>
                <Send size={16} />
              </button>
            </form>
          </>
        )}
      </div>

      {/* Contact Picker Modal */}
      {showContactPicker && (
        <div className="modal-overlay" onClick={() => setShowContactPicker(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3>Start a new conversation</h3>
            {loadingContacts ? (
              <div className="messages-empty-state">Loading contacts…</div>
            ) : contacts.length === 0 ? (
              <div className="messages-empty-state">
                No one to message yet — you can message someone once you have a booking together.
              </div>
            ) : (
              <ul className="contact-picker-list">
                {contacts.map((c) => {
                  const fullName = `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim() || c.email;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="contact-picker-item"
                        onClick={() => startConversation(c.id)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                          <ChatAvatar url={c.avatar_url} name={fullName} size="sm" />
                          <span style={{ fontWeight: 600, color: '#151E17', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {fullName}
                          </span>
                        </span>
                        <span className="contact-picker-role">
                          {getRoleDisplayName(c.role, c.learner_type)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setShowContactPicker(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {/* Quick Action: Book Session Modal directly from Thread Header */}
      {bookingProvider && (
        <BookingCalendarModal
          provider={bookingProvider}
          bookingType="session"
          onClose={() => setBookingProvider(null)}
        />
      )}

      {/* Quick Action: Share Folders/Files Modal directly from Thread Header (for Tutors & Coaches) */}
      {sharingStudent && user && (
        <StudentResourceAccessModal
          student={sharingStudent}
          providerId={user.id}
          onClose={() => setSharingStudent(null)}
        />
      )}
    </div>
  );
}
