import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Eye } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/NotificationContext';
import { getOrCreateConversation } from '../../lib/messaging';

interface ProfileVisitor {
  visitor_id: string;
  first_name: string | null;
  last_name: string | null;
  avatar_url: string | null;
  role: string;
  learner_type: string | null;
  last_visited_at: string;
  visit_count: number;
}

function displayName(v: ProfileVisitor): string {
  return `${v.first_name ?? ''} ${v.last_name ?? ''}`.trim() || 'TutorMina member';
}

function initials(v: ProfileVisitor): string {
  return `${v.first_name?.[0] ?? ''}${v.last_name?.[0] ?? ''}`.toUpperCase() || '?';
}

function formatVisit(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default function ProfileVisits() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [visitors, setVisitors] = useState<ProfileVisitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [messagingId, setMessagingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    // A database function (not a table join): it returns only the visitor's public details and
    // is limited to the signed-in tutor/coach's own visitors. Joining profiles directly returned
    // null for anyone the provider has no booking with, which used to crash this page.
    const { data, error } = await supabase.rpc('get_profile_visitors', { p_limit: 50 });
    if (error) {
      console.error('Failed to load profile visitors:', error);
      setLoadError('We could not load your profile visitors. Please try again.');
    } else {
      setVisitors((data ?? []) as ProfileVisitor[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (profile) void load();
  }, [profile, load]);

  const handleMessage = async (visitor: ProfileVisitor) => {
    setMessagingId(visitor.visitor_id);
    try {
      const conversation = await getOrCreateConversation(visitor.visitor_id);
      navigate(`/dashboard/messages?c=${conversation.id}&template=intro`);
    } catch (err) {
      console.error('Error starting conversation:', err);
      showToast('error', 'Could not start the conversation. Please try again.');
    } finally {
      setMessagingId(null);
    }
  };

  return (
    <div>
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Eye size={28} /> Profile Visits
        </h1>
        <p className="dashboard-page-subtitle">
          Signed-in members who viewed your profile. Reach out to offer a free intro call or to say hello.
        </p>
      </div>

      <div className="content-panel">
        <div className="content-panel-body">
          {loading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>Loading visits...</div>
          ) : loadError ? (
            <div style={{ padding: '2rem', textAlign: 'center' }}>
              <p style={{ color: '#93000A', marginBottom: '1rem' }}>{loadError}</p>
              <button className="btn btn-outline" onClick={() => void load()}>Try again</button>
            </div>
          ) : visitors.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon"><Eye size={40} /></div>
              <div className="empty-state-title">No profile visits yet</div>
              <div className="empty-state-text">
                When a signed-in member views your profile in the directory they will appear here.
                Visits from people who aren't signed in can't be identified, so they aren't shown.
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {visitors.map((v) => (
                <div key={v.visitor_id} className="student-row" style={{ border: '1px solid #D5D2C8', borderRadius: '10px', padding: '0.85rem 1rem' }}>
                  <div
                    aria-hidden="true"
                    style={{
                      width: 44, height: 44, borderRadius: '50%', flexShrink: 0,
                      background: '#E2EFE6', color: '#143520', fontWeight: 700,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      backgroundImage: v.avatar_url ? `url(${v.avatar_url})` : undefined,
                      backgroundSize: 'cover', backgroundPosition: 'center',
                    }}
                  >
                    {!v.avatar_url && initials(v)}
                  </div>
                  <div className="student-info">
                    <div style={{ fontWeight: 700 }}>{displayName(v)}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                      {v.learner_type === 'client' ? 'Client' : v.role === 'customer' ? 'Student' : 'Member'}
                      {' · '}last visited {formatVisit(v.last_visited_at)}
                      {v.visit_count > 1 ? ` · ${v.visit_count} visits` : ''}
                    </div>
                  </div>
                  <button
                    className="btn btn-outline btn-sm student-action"
                    onClick={() => void handleMessage(v)}
                    disabled={messagingId === v.visitor_id}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', borderColor: '#265336' }}
                  >
                    <MessageSquare size={14} />
                    {messagingId === v.visitor_id ? 'Opening…' : 'Send message'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
