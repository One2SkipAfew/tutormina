import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import { getMyBookingsAsCustomer, respondToProposedTime, cancelBooking, updateMeetingLink, type BookingWithProvider } from '../../lib/bookings';
import { getOrCreateConversation, sendMessage } from '../../lib/messaging';
import { provisionVideoRoom } from '../../lib/videoRooms';
import type { Profile, ProviderDetails } from '../../types/lms';
import BookingCalendarModal from '../../components/directory/BookingCalendarModal';
import { Calendar, Video, Link, MessageSquare, Edit2, Compass } from 'lucide-react';
import { useModal } from '../../contexts/NotificationContext';

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  pending: { bg: '#FFDCC3', color: '#2F1500' },
  confirmed: { bg: '#E2EFE6', color: '#143520' },
  completed: { bg: '#DCF5DC', color: '#0A3810' },
  cancelled: { bg: '#FFDAD6', color: '#93000A' },
  reschedule_proposed: { bg: '#DBE1FF', color: '#00174B' },
};

export default function MyBookings() {
  const navigate = useNavigate();
  const [bookings, setBookings] = useState<BookingWithProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const { showModal } = useModal();

  const [editingProvider, setEditingProvider] = useState<(Profile & { provider_details?: ProviderDetails }) | null>(null);
  const [editingBooking, setEditingBooking] = useState<BookingWithProvider | null>(null);

  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const [addingLinkFor, setAddingLinkFor] = useState<string | null>(null);
  const [linkInput, setLinkInput] = useState('');
  const [startingSessionFor, setStartingSessionFor] = useState<string | null>(null);

  const [retryTick, setRetryTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBookings(await getMyBookingsAsCustomer());
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Load Failed',
        message: err instanceof Error ? err.message : 'Failed to load bookings',
        buttons: [
          { label: 'Retry', variant: 'outline', onClick: () => setRetryTick((t) => t + 1) },
          { label: 'Go to Dashboard', variant: 'primary', onClick: () => navigate('/dashboard') },
        ],
      });
    } finally {
      setLoading(false);
    }
  }, [navigate, showModal]);

  useEffect(() => {
    void load();
  }, [load, retryTick]);

  const handleRespond = async (bookingId: string, accept: boolean) => {
    await respondToProposedTime(bookingId, accept);
    load();
  };

  const handleMessage = async (providerId: string) => {
    const conversation = await getOrCreateConversation(providerId);
    navigate(`/dashboard/messages?c=${conversation.id}`);
  };

  const handleOpenEdit = async (booking: BookingWithProvider) => {
    const { data } = await supabase
      .from('profiles')
      .select('*, provider_details(*)')
      .eq('id', booking.provider_id)
      .single();
    if (data) {
      const details = Array.isArray(data.provider_details) ? data.provider_details[0] : data.provider_details;
      setEditingProvider({ ...data, provider_details: details });
      setEditingBooking(booking);
    }
  };

  const handleConfirmCancel = async (booking: BookingWithProvider) => {
    await cancelBooking(booking.id, cancelReason);
    try {
      const conversation = await getOrCreateConversation(booking.provider_id);
      const summary = `${new Date(booking.session_date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
      await sendMessage(
        conversation.id,
        `Booking cancelled: ${summary}${cancelReason.trim() ? `\nReason: ${cancelReason.trim()}` : ''}`
      );
    } catch {
      // Non-fatal - the cancellation itself already succeeded.
    }
    setCancelingId(null);
    setCancelReason('');
    load();
  };

  const handleStartSession = async (booking: BookingWithProvider) => {
    if (booking.video_room_id) {
      navigate(`/dashboard/video-room/${booking.video_room_id}`);
      return;
    }
    setStartingSessionFor(booking.id);
    try {
      const room = await provisionVideoRoom(booking.id);
      setBookings((prev) => prev.map((b) => (b.id === booking.id ? { ...b, video_room_id: room.id } : b)));
      navigate(`/dashboard/video-room/${room.id}`);
    } catch (err) {
      showModal({
        type: 'error',
        title: 'Could Not Start Session',
        message: err instanceof Error ? err.message : 'Failed to prepare the video room.',
        buttons: [
          { label: 'Try Again', variant: 'primary', onClick: () => handleStartSession(booking) },
          { label: 'Close', variant: 'outline', onClick: 'dismiss' },
        ],
      });
    } finally {
      setStartingSessionFor(null);
    }
  };

  const handleSaveLink = async (bookingId: string) => {
    await updateMeetingLink(bookingId, linkInput.trim());
    setAddingLinkFor(null);
    setLinkInput('');
    load();
  };

  const now = new Date();
  const upcoming = bookings.filter((b) => new Date(b.session_date) >= now && b.status !== 'cancelled' && b.status !== 'completed');
  const past = bookings.filter((b) => new Date(b.session_date) < now || b.status === 'cancelled' || b.status === 'completed');

  const renderBooking = (b: BookingWithProvider) => {
    const style = STATUS_STYLE[b.status] ?? STATUS_STYLE.pending;
    const isUpcomingActive = new Date(b.session_date) >= now && (b.status === 'pending' || b.status === 'confirmed');
    const isCoach = b.provider_role === 'coach';

    return (
      <div
        key={b.id}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '0.95rem 1.15rem',
          border: '1px solid #D5D2C8',
          borderRadius: '10px',
          marginBottom: '0.75rem',
          background: '#F4F1EA',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', minWidth: 0, flex: '1 1 240px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '50%',
                background: '#E2EFE6',
                flexShrink: 0,
                backgroundImage: b.provider_avatar_url ? `url(${b.provider_avatar_url})` : 'none',
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                color: '#265336',
                border: '1.5px solid #D5D2C8',
              }}
            >
              {!b.provider_avatar_url && b.provider_name.split(' ').map((n) => n[0]).join('').toUpperCase()}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.2rem' }}>
                <span style={{ fontWeight: 700, color: '#151E17', fontSize: '0.95rem' }}>{b.provider_name}</span>
                <span
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    padding: '0.18rem 0.55rem',
                    borderRadius: '999px',
                    background: isCoach ? '#FFEDE6' : '#E2EFE6',
                    color: isCoach ? '#6B1A00' : '#143520',
                  }}
                >
                  {isCoach ? 'Coach · Client' : 'Tutor · Student'}
                </span>
              </div>
              <div style={{ fontSize: '0.78rem', color: '#454E46', fontFamily: 'var(--font-mono)' }}>
                {new Date(b.session_date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} &middot; {b.duration_minutes} min
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '0.74rem',
                padding: '0.28rem 0.72rem',
                borderRadius: '999px',
                fontWeight: 600,
                textTransform: 'capitalize',
                background: style.bg,
                color: style.color,
              }}
            >
              {b.status === 'reschedule_proposed' ? 'New time proposed' : b.status}
            </span>

            {cancelingId !== b.id && (
              <>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => handleMessage(b.provider_id)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderColor: '#265336' }}
                >
                  <MessageSquare size={13} />
                  Message
                </button>
                {isUpcomingActive && (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleOpenEdit(b)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Edit2 size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ color: '#93000A', borderColor: '#FFDAD6', background: '#FFFFFF' }}
                      onClick={() => setCancelingId(b.id)}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {b.status === 'cancelled' && b.cancellation_reason && (
          <div style={{ fontSize: '0.8rem', color: '#93000A', background: '#FFDAD6', borderRadius: '8px', padding: '0.6rem 0.8rem' }}>
            Cancellation reason: {b.cancellation_reason}
          </div>
        )}

        {b.status === 'reschedule_proposed' && b.proposed_session_date && (
          <div style={{ background: '#DBE1FF', borderRadius: '8px', padding: '0.75rem 1rem' }}>
            <div style={{ fontSize: '0.85rem', color: '#00174B', marginBottom: '0.6rem' }}>
              {b.provider_name} proposed a new time:{' '}
              <strong>{new Date(b.proposed_session_date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</strong>
              {b.proposed_duration_minutes ? ` (${b.proposed_duration_minutes} min)` : ''}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => handleRespond(b.id, true)}>
                Accept
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => handleRespond(b.id, false)}>
                Decline
              </button>
            </div>
          </div>
        )}

        {b.status === 'confirmed' && (
          b.use_video_room ? (
            b.video_room_id ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                onClick={() => navigate(`/dashboard/video-room/${b.video_room_id}`)}
              >
                <Video size={15} /> Join Video Room
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                disabled={startingSessionFor === b.id}
                onClick={() => handleStartSession(b)}
              >
                <Video size={15} /> {startingSessionFor === b.id ? 'Preparing room...' : 'Start Session'}
              </button>
            )
          ) : b.meeting_link ? (
            <a
              href={b.meeting_link}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm"
              style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <Link size={15} /> Join Call
            </a>
          ) : addingLinkFor === b.id ? (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="Paste Zoom / Google Meet / Teams link"
                style={{
                  flex: 1,
                  padding: '0.5rem 0.7rem',
                  borderRadius: '8px',
                  border: '1px solid #D5D2C8',
                  background: '#FFFFFF',
                  fontFamily: 'inherit',
                  fontSize: '0.85rem',
                }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSaveLink(b.id)}>
                Save
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setAddingLinkFor(null)}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                setAddingLinkFor(b.id);
                setLinkInput('');
              }}
            >
              + Add meeting link
            </button>
          )
        )}

        {cancelingId === b.id && (
          <div style={{ background: '#FFDAD6', borderRadius: '8px', padding: '0.75rem 0.85rem' }}>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.4rem', color: '#93000A' }}>
              Let {b.provider_name} know why, if you&apos;d like (optional)
            </label>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              rows={2}
              style={{
                width: '100%',
                padding: '0.5rem 0.65rem',
                borderRadius: '8px',
                border: '1px solid #f3b3ac',
                background: '#FFFFFF',
                fontFamily: 'inherit',
                fontSize: '0.85rem',
                resize: 'vertical',
                marginBottom: '0.6rem',
              }}
            />
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ background: '#93000A', borderColor: '#93000A' }}
                onClick={() => handleConfirmCancel(b)}
              >
                Confirm Cancellation
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setCancelingId(null);
                  setCancelReason('');
                }}
              >
                Never mind
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="animate-slide-up">
      <div
        className="dashboard-page-header"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}
      >
        <div>
          <h1 className="dashboard-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Calendar size={26} color="#265336" /> My Bookings
          </h1>
          <p className="dashboard-page-subtitle">
            Your upcoming and past sessions with tutors (as Student) and coaches (as Client).
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => navigate('/directory')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
        >
          <Compass size={16} />
          Browse the Directory
        </button>
      </div>

      {loading ? (
        <div className="content-panel">
          <div className="content-panel-body" style={{ color: '#454E46' }}>Loading bookings...</div>
        </div>
      ) : (
        <>
          <div className="content-panel" style={{ marginBottom: '1.5rem' }}>
            <div className="content-panel-header">
              <h3 className="content-panel-title">Upcoming</h3>
              <span style={{ fontSize: '0.8rem', color: '#717971', fontFamily: 'var(--font-mono)' }}>
                {upcoming.length} scheduled
              </span>
            </div>
            <div className="content-panel-body">
              {upcoming.length === 0 ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.75rem',
                    padding: '0.25rem 0',
                  }}
                >
                  <span style={{ color: '#454E46', fontSize: '0.9rem' }}>
                    No upcoming sessions. Ready to schedule your next tutoring or coaching session?
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/directory')}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: '#C03B0E',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Find a Tutor or Coach →
                  </button>
                </div>
              ) : (
                upcoming.map(renderBooking)
              )}
            </div>
          </div>

          {past.length > 0 && (
            <div className="content-panel">
              <div className="content-panel-header">
                <h3 className="content-panel-title">Past</h3>
                <span style={{ fontSize: '0.8rem', color: '#717971', fontFamily: 'var(--font-mono)' }}>
                  {past.length} {past.length === 1 ? 'session' : 'sessions'}
                </span>
              </div>
              <div className="content-panel-body">{past.map(renderBooking)}</div>
            </div>
          )}
        </>
      )}

      {editingProvider && editingBooking && (
        <BookingCalendarModal
          provider={editingProvider}
          editingBooking={editingBooking}
          onUpdated={load}
          onClose={() => {
            setEditingProvider(null);
            setEditingBooking(null);
          }}
        />
      )}
    </div>
  );
}
