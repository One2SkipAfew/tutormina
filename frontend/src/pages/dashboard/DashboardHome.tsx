import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { LearnerType, UserRole } from '../../types/lms';
import { getAdminDashboardStats, getRecentAdminActivity, type AdminActivityItem } from '../../lib/admin';

import { getMyStudents } from '../../lib/students';
import { getMyBookingsAsCustomer } from '../../lib/bookings';
import { getLearningStreak } from '../../lib/learningZone';
import { getFiles } from '../../lib/sharedDrive';
import { supabase } from '../../lib/supabaseClient';
import SessionCompletionPrompt from '../../components/shared/SessionCompletionPrompt';

import { Users, BookOpen, Calendar, Clock, MessageCircle, Target, Trophy, UploadCloud, HardDrive, Sparkles, ClipboardCheck, User, Eye, GraduationCap, Handshake, Shield, CheckCircle, XCircle, PauseCircle, Ban, Trash2, Folder, MessageSquare, Bell } from 'lucide-react';

interface StatItem {
  icon: React.ReactNode;
  value: string;
  label: string;
  to?: string;
}

interface QuickAction {
  icon: React.ReactNode;
  label: string;
  description: string;
  to: string;
}

export interface ActivityItem {
  id: string;
  type: 'booking' | 'resource' | 'client' | 'message' | 'notification';
  title: string;
  description: string;
  timestamp: string;
  link: string;
  isUnread?: boolean;
}

function getStatsForRole(role: UserRole): StatItem[] {
  if (role === 'tutor') {
    return [
      { icon: <Users size={24} />, value: '—', label: 'Active Students', to: '/dashboard/students' },
      { icon: <BookOpen size={24} />, value: '—', label: 'Resources Shared', to: '/dashboard/shared-drive' },
      { icon: <Calendar size={24} />, value: '—', label: 'Upcoming Sessions', to: '/dashboard/calendar' },
      { icon: <Clock size={24} />, value: '—', label: 'Session Hours', to: '/dashboard/calendar' },
    ];
  }
  if (role === 'coach') {
    return [
      { icon: <Users size={24} />, value: '—', label: 'Active Clients', to: '/dashboard/students' },
      { icon: <BookOpen size={24} />, value: '—', label: 'Resources Shared', to: '/dashboard/shared-drive' },
      { icon: <Calendar size={24} />, value: '—', label: 'Upcoming Sessions', to: '/dashboard/calendar' },
      { icon: <MessageCircle size={24} />, value: '—', label: 'Session Hours', to: '/dashboard/calendar' },
    ];
  }
  // Student
  return [
    { icon: <BookOpen size={24} />, value: '—', label: 'Resources Available', to: '/dashboard/shared-drive' },
    { icon: <Calendar size={24} />, value: '—', label: 'Upcoming Sessions', to: '/dashboard/bookings' },
    { icon: <Target size={24} />, value: '—', label: 'Learning Streak', to: '/dashboard/learning-zone' },
    { icon: <Trophy size={24} />, value: '—', label: 'Completed Sessions', to: '/dashboard/learning-zone' },
  ];
}

async function getProviderStats(providerId: string, role: UserRole): Promise<StatItem[]> {
  const nowIso = new Date().toISOString();

  const [{ students }, resourcesCount, upcomingCount, sessionRows] = await Promise.all([
    getMyStudents(),
    supabase.from('shared_files').select('*', { count: 'exact', head: true }).eq('uploaded_by', providerId).then((r) => r.count ?? 0),
    supabase.from('bookings').select('*', { count: 'exact', head: true }).eq('provider_id', providerId).gte('session_date', nowIso).neq('status', 'cancelled').then((r) => r.count ?? 0),
    supabase.from('bookings').select('duration_minutes').eq('provider_id', providerId).in('status', ['confirmed', 'completed']).then((r) => r.data ?? []),
  ]);

  const sessionHours = Math.round(sessionRows.reduce((sum, b) => sum + (b.duration_minutes ?? 0), 0) / 60);

  if (role === 'coach') {
    return [
      { icon: <Users size={24} />, value: String(students.length), label: 'Active Clients', to: '/dashboard/students' },
      { icon: <BookOpen size={24} />, value: String(resourcesCount), label: 'Resources Shared', to: '/dashboard/shared-drive' },
      { icon: <Calendar size={24} />, value: String(upcomingCount), label: 'Upcoming Sessions', to: '/dashboard/calendar' },
      { icon: <MessageCircle size={24} />, value: String(sessionHours), label: 'Session Hours', to: '/dashboard/calendar' },
    ];
  }
  return [
    { icon: <Users size={24} />, value: String(students.length), label: 'Active Students', to: '/dashboard/students' },
    { icon: <BookOpen size={24} />, value: String(resourcesCount), label: 'Resources Shared', to: '/dashboard/shared-drive' },
    { icon: <Calendar size={24} />, value: String(upcomingCount), label: 'Upcoming Sessions', to: '/dashboard/calendar' },
    { icon: <Clock size={24} />, value: String(sessionHours), label: 'Session Hours', to: '/dashboard/calendar' },
  ];
}

async function getCustomerStats(): Promise<StatItem[]> {
  const bookings = await getMyBookingsAsCustomer();
  const now = new Date();
  const upcoming = bookings.filter((b) => new Date(b.session_date) >= now && b.status !== 'cancelled').length;
  const completed = bookings.filter((b) => b.status === 'completed').length;
  const [accessibleFiles, streak] = await Promise.all([
    // Use getFiles() so the count goes through the same RLS policies as SharedDrive.
    // The raw .count() query ignores have_booking_together() and would show a higher
    // number than what the student can actually access.
    getFiles(),
    getLearningStreak(),
  ]);
  const resourcesCount = accessibleFiles.length;

  return [
    { icon: <BookOpen size={24} />, value: String(resourcesCount ?? 0), label: 'Resources Available', to: '/dashboard/shared-drive' },
    { icon: <Calendar size={24} />, value: String(upcoming), label: 'Upcoming Sessions', to: '/dashboard/bookings' },
    { icon: <Target size={24} />, value: String(streak), label: 'Learning Streak', to: '/dashboard/learning-zone' },
    { icon: <Trophy size={24} />, value: String(completed), label: 'Completed Sessions', to: '/dashboard/learning-zone' },
  ];
}

async function getAggregatedActivity(userId: string, role: UserRole): Promise<ActivityItem[]> {
  const [
    { data: bookings },
    { data: resources },
    { data: conversations },
    { data: notifications }
  ] = await Promise.all([
    // 1. Bookings
    supabase
      .from('bookings')
      .select('id, created_at, customer:profiles!bookings_customer_id_fkey(first_name, last_name), provider:profiles!bookings_provider_id_fkey(first_name, last_name)')
      .or(`customer_id.eq.${userId},provider_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(10),
    // 2. Resources
    (role === 'tutor' || role === 'coach')
      ? supabase.from('shared_files').select('id, created_at, title').eq('uploaded_by', userId).order('created_at', { ascending: false }).limit(10)
      : supabase.from('shared_files').select('id, created_at, title').in('visibility', ['public', 'students_only']).order('created_at', { ascending: false }).limit(10),
    // 3. Conversations
    supabase
      .from('conversations')
      .select('id, last_message_at, participant_one:profiles!conversations_participant_one_id_fkey(first_name, last_name), participant_two:profiles!conversations_participant_two_id_fkey(first_name, last_name)')
      .or(`participant_one_id.eq.${userId},participant_two_id.eq.${userId}`)
      .not('last_message_at', 'is', null)
      .order('last_message_at', { ascending: false })
      .limit(10),
    // 4. Notifications
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10)
  ]);

  const items: ActivityItem[] = [];

  bookings?.forEach(b => {
    const isProvider = role === 'tutor' || role === 'coach';
    const otherParty = isProvider ? b.customer : b.provider;
    const name = (Array.isArray(otherParty) ? otherParty[0] : otherParty) as
      | { first_name?: string | null; last_name?: string | null }
      | null
      | undefined;
    const fullName = `${name?.first_name ?? ''} ${name?.last_name ?? ''}`.trim() || 'Unknown';
    
    items.push({
      id: `booking-${b.id}`,
      type: isProvider ? 'client' : 'booking',
      title: isProvider ? `New session booked by ${fullName}` : `You booked a session with ${fullName}`,
      description: 'Check your calendar for details.',
      timestamp: b.created_at,
      link: isProvider ? '/dashboard/calendar' : '/dashboard/bookings',
    });
  });

  resources?.forEach(r => {
    items.push({
      id: `resource-${r.id}`,
      type: 'resource',
      title: `Resource: ${r.title}`,
      description: role === 'customer' ? 'A new resource is available.' : 'You uploaded a new resource.',
      timestamp: r.created_at,
      link: '/dashboard/shared-drive',
    });
  });

  conversations?.forEach(c => {
    items.push({
      id: `msg-${c.id}`,
      type: 'message',
      title: `New messages`,
      description: 'You have recent activity in your inbox.',
      timestamp: c.last_message_at,
      link: '/dashboard/messages',
    });
  });

  notifications?.forEach(n => {
    items.push({
      id: `notif-${n.id}`,
      type: 'notification',
      title: n.title || 'Notification',
      description: n.body || '',
      timestamp: n.created_at,
      link: n.link || '#',
      isUnread: !n.is_read,
    });
  });

  items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  
  // Deduplicate by ID just in case
  const uniqueItems = Array.from(new Map(items.map(item => [item.id, item])).values());
  return uniqueItems.slice(0, 10);
}

function getQuickActionsForRole(role: UserRole): QuickAction[] {
  if (role === 'tutor') {
    return [
      { icon: <UploadCloud size={24} />, label: 'Upload Resources', description: 'Share notes, past papers, or course material', to: '/dashboard/resources' },
      { icon: <Target size={24} />, label: 'Learning Zone', description: 'Set student syllabuses, schedule reviews & track results', to: '/dashboard/learning-zone' },
      { icon: <HardDrive size={24} />, label: 'SharedDrive', description: 'Browse & share collaborative resources', to: '/dashboard/shared-drive' },
      { icon: <Users size={24} />, label: 'My Students', description: 'View and manage your students', to: '/dashboard/students' },
      { icon: <Eye size={24} />, label: 'Profile Visits', description: 'See who has viewed your profile', to: '/dashboard/profile-visits' },
      { icon: <Sparkles size={24} />, label: 'AI Insights', description: 'Summarise files & extract insights', to: '/dashboard/ai-insights' },
    ];
  }
  if (role === 'coach') {
    return [
      { icon: <UploadCloud size={24} />, label: 'Upload Resources', description: 'Share coaching materials & recordings', to: '/dashboard/resources' },
      { icon: <Target size={24} />, label: 'Learning Zone', description: 'Set client programmes, schedule reviews & track outcomes', to: '/dashboard/learning-zone' },
      { icon: <HardDrive size={24} />, label: 'SharedDrive', description: 'Browse & share collaborative resources', to: '/dashboard/shared-drive' },
      { icon: <Users size={24} />, label: 'My Clients', description: 'View and manage your coaching clients', to: '/dashboard/students' },
      { icon: <Eye size={24} />, label: 'Profile Visits', description: 'See who has viewed your profile', to: '/dashboard/profile-visits' },
      { icon: <Sparkles size={24} />, label: 'AI Insights', description: 'Summarise files & extract insights', to: '/dashboard/ai-insights' },
    ];
  }
  if (role === 'admin') {
    return [
      { icon: <ClipboardCheck size={24} />, label: 'Review Applications', description: 'Approve or decline pending professional applications', to: '/dashboard/admin/applications' },
      { icon: <Users size={24} />, label: 'Manage Accounts', description: 'Suspend, block, reactivate, or deactivate accounts', to: '/dashboard/admin/accounts' },
    ];
  }
  // Student
  return [
    { icon: <HardDrive size={24} />, label: 'SharedDrive', description: 'Access resources from your tutors & coaches', to: '/dashboard/shared-drive' },
    { icon: <Target size={24} />, label: 'Learning Zone', description: 'Plan your year, log results, submit work', to: '/dashboard/learning-zone' },
    { icon: <Sparkles size={24} />, label: 'AI Insights', description: 'Get summaries & insights from your materials', to: '/dashboard/ai-insights' },
    { icon: <User size={24} />, label: 'My Profile', description: 'Update your profile & preferences', to: '/dashboard/profile' },
  ];
}

function getWelcomeMessage(role: UserRole, name: string, isParentMode: boolean, learnerType?: LearnerType | null): { title: React.ReactNode; subtitle: string } {
  if (isParentMode) {
    return {
      title: <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}>Welcome back, {name} <Users size={28} /></span>,
      subtitle: "You're viewing in Parent Mode. Track your child's progress and access shared resources.",
    };
  }
  if (role === 'tutor') {
    return {
      title: <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}>Welcome back, {name} <BookOpen size={28} /></span>,
      subtitle: 'Manage your resources, connect with students, and leverage AI to enhance learning.',
    };
  }
  if (role === 'coach') {
    return {
      title: <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}>Welcome back, {name} <Handshake size={28} /></span>,
      subtitle: 'Manage your coaching materials, track client progress, and share insights.',
    };
  }
  if (role === 'admin') {
    return {
      title: <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}>Welcome back, {name} <Shield size={28} /></span>,
      subtitle: 'Review professional applications and oversee platform accounts.',
    };
  }
  if (learnerType === 'client') {
    return {
      title: <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}>Welcome back, {name}! <Handshake size={28} /></span>,
      subtitle: 'Access your coaching resources, track your sessions, and explore AI-powered tools.',
    };
  }
  return {
    title: <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}>Hey {name}! <GraduationCap size={28} /></span>,
    subtitle: 'Access your learning resources, track your sessions, and explore AI-powered study tools.',
  };
}

const ACTIVITY_COPY: Record<string, { icon: React.ReactNode; color: string; bg: string; label: (name: string, role: UserRole) => string }> = {
  approved: { icon: <CheckCircle size={20} />, color: '#10b981', bg: '#d1fae5', label: (name, role) => `Approved ${name}'s ${role === 'customer' ? 'account' : 'application'}` },
  declined: { icon: <XCircle size={20} />, color: '#f97316', bg: '#ffedd5', label: (name) => `Declined ${name}'s application` },
  suspended: { icon: <PauseCircle size={20} />, color: '#eab308', bg: '#fef08a', label: (name) => `Suspended ${name}'s account` },
  blocked: { icon: <Ban size={20} />, color: '#ef4444', bg: '#fee2e2', label: (name) => `Blocked ${name}'s account` },
  deleted: { icon: <Trash2 size={20} />, color: '#6b7280', bg: '#f3f4f6', label: (name) => `Deactivated ${name}'s account` },
};

const ACTIVITY_ICONS: Record<string, { icon: React.ReactNode; color: string; bg: string }> = {
  booking: { icon: <Calendar size={20} />, color: '#6366f1', bg: '#e0e7ff' },
  resource: { icon: <Folder size={20} />, color: '#10b981', bg: '#d1fae5' },
  client: { icon: <User size={20} />, color: '#0ea5e9', bg: '#e0f2fe' },
  message: { icon: <MessageSquare size={20} />, color: '#f59e0b', bg: '#fef3c7' },
  notification: { icon: <Bell size={20} />, color: '#f43f5e', bg: '#ffe4e6' },
};

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default function DashboardHome() {
  const navigate = useNavigate();
  const { profile, isParentMode } = useAuth();
  const role = profile?.role ?? 'customer';
  const firstName = profile?.first_name ?? 'there';

  const [adminStats, setAdminStats] = useState<StatItem[] | null>(null);
  const [recentActivity, setRecentActivity] = useState<AdminActivityItem[] | null>(null);
  const [liveStats, setLiveStats] = useState<StatItem[] | null>(null);
  const [aggregatedActivity, setAggregatedActivity] = useState<ActivityItem[] | null>(null);

  useEffect(() => {
    if (role !== 'admin') return;
    let cancelled = false;

    getAdminDashboardStats().then((s) => {
      if (cancelled) return;
      setAdminStats([
        { icon: <ClipboardCheck size={24} />, value: String(s.pendingApplications), label: 'Pending Applications', to: '/dashboard/admin/applications' },
        { icon: <Users size={24} />, value: String(s.totalAccounts), label: 'Total Accounts', to: '/dashboard/admin/accounts' },
        { icon: <Users size={24} />, value: String(s.approvedProfessionals), label: 'Approved Professionals', to: '/dashboard/admin/accounts' },
        { icon: <Users size={24} />, value: String(s.suspendedOrBlocked), label: 'Suspended / Blocked', to: '/dashboard/admin/accounts' },
      ]);
    });

    getRecentAdminActivity().then((items) => {
      if (!cancelled) setRecentActivity(items);
    });

    return () => { cancelled = true; };
  }, [role]);

  useEffect(() => {
    if (role === 'admin' || !profile) return;
    let cancelled = false;

    const statsPromise = role === 'tutor' || role === 'coach'
      ? getProviderStats(profile.id, role)
      : getCustomerStats();

    statsPromise.then((s) => { if (!cancelled) setLiveStats(s); }).catch(() => {});
    
    getAggregatedActivity(profile.id, role).then(items => {
      if (!cancelled) setAggregatedActivity(items);
    }).catch(err => console.error('Failed to get aggregated activity', err));

    return () => { cancelled = true; };
  }, [role, profile]);

  const stats = role === 'admin' ? (adminStats ?? getStatsForRole(role)) : (liveStats ?? getStatsForRole(role));
  const quickActions = getQuickActionsForRole(role);
  const welcome = getWelcomeMessage(role, firstName, isParentMode, profile?.learner_type);

  return (
    <div className="animate-slide-up">
      {role !== 'admin' && <SessionCompletionPrompt />}
      {/* Welcome Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '1.75rem' }}>
        <div className="dashboard-page-header" style={{ marginBottom: 0 }}>
          <h1 className="dashboard-page-title">{welcome.title}</h1>
          <p className="dashboard-page-subtitle">{welcome.subtitle}</p>
        </div>
        {role === 'customer' && (
          <button
            className="btn btn-primary"
            onClick={() => navigate('/directory')}
            style={{ padding: '0.7rem 1.4rem', fontSize: '0.9rem' }}
          >
            <Calendar size={17} /> Book a Session
          </button>
        )}
      </div>

      {/* Stats Grid */}
      <div className="stats-grid">
        {stats.map((stat, i) => {
          const cardPalette = [
            { bg: '#E2EFE6', color: '#143520', tag: 'Updated', tagColor: '#265336' },
            { bg: '#DBE1FF', color: '#00174B', tag: 'Schedule', tagColor: '#265336' },
            { bg: '#FFEDE6', color: '#6B1A00', tag: 'Weekly Goal', tagColor: '#C03B0E' },
            { bg: '#DCF5DC', color: '#0A3810', tag: 'On Track', tagColor: '#1B6D24' },
          ][i % 4];
          return (
            <div
              className="stat-card"
              key={i}
              role={stat.to ? 'button' : undefined}
              tabIndex={stat.to ? 0 : undefined}
              onClick={stat.to ? () => navigate(stat.to!) : undefined}
              onKeyDown={stat.to ? (e) => { if (e.key === 'Enter') navigate(stat.to!); } : undefined}
              style={stat.to ? { cursor: 'pointer' } : undefined}
            >
              <div className="stat-card-header">
                <div className="stat-card-icon" style={{ background: cardPalette.bg, color: cardPalette.color }}>
                  {stat.icon}
                </div>
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: cardPalette.tagColor }}>
                  {cardPalette.tag}
                </span>
              </div>
              <div className="stat-card-value">{stat.value}</div>
              <div className="stat-card-label">{stat.label}</div>
            </div>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="content-panel" style={{ marginBottom: '1.5rem' }}>
        <div className="content-panel-header">
          <h3 className="content-panel-title">Quick Actions</h3>
        </div>
        <div className="content-panel-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
            {quickActions.map((action, i) => {
              const isAi = action.to.includes('ai-insights');
              return (
                <a
                  key={i}
                  href={action.to}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem',
                    padding: '1rem',
                    borderRadius: '10px',
                    border: '1px solid var(--color-outline-variant)',
                    textDecoration: 'none',
                    color: 'inherit',
                    transition: 'border-color 0.15s, background-color 0.15s, transform 0.15s',
                    background: isAi ? 'var(--color-surface-low)' : '#FFFFFF',
                  }}
                  onMouseOver={e => {
                    (e.currentTarget as HTMLElement).style.borderColor = isAi ? '#C03B0E' : '#265336';
                    (e.currentTarget as HTMLElement).style.background = isAi ? '#FFEDE6' : '#E2EFE6';
                    (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)';
                  }}
                  onMouseOut={e => {
                    (e.currentTarget as HTMLElement).style.borderColor = 'var(--color-outline-variant)';
                    (e.currentTarget as HTMLElement).style.background = isAi ? 'var(--color-surface-low)' : '#FFFFFF';
                    (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: isAi ? '#C03B0E' : '#265336' }}>{action.icon}</span>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--color-text-main)' }}>
                      {action.label}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.45 }}>
                    {action.description}
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="content-panel">
        <div className="content-panel-header">
          <h3 className="content-panel-title">Recent Activity</h3>
        </div>
        <div className="content-panel-body">
          {role === 'admin' ? (
            !recentActivity || recentActivity.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-icon">📋</div>
                <div className="empty-state-title">No recent activity</div>
                <div className="empty-state-text">
                  Applications and accounts you approve, decline, or manage will appear here.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {recentActivity.map((item) => {
                  const copy = ACTIVITY_COPY[item.status];
                  return (
                    <div
                      key={`${item.id}-${item.reviewed_at}`}
                      style={{ 
                        display: 'flex', alignItems: 'center', gap: '0.85rem', 
                        padding: '0.75rem 1rem', 
                        borderLeft: `3px solid ${copy?.color || '#cbd5e1'}`,
                        borderBottom: '1px solid rgba(0,0,0,0.04)',
                        backgroundColor: '#ffffff'
                      }}
                    >
                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        width: 36, height: 36, borderRadius: 8,
                        backgroundColor: copy?.bg || '#f1f5f9',
                        color: copy?.color || '#64748b'
                      }}>
                        {copy?.icon ?? <span style={{width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center'}}>&bull;</span>}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: '0.9rem', color: '#1e293b', fontWeight: 500 }}>
                          {copy ? copy.label(`${item.first_name} ${item.last_name}`, item.role) : `Updated ${item.first_name} ${item.last_name}`}
                        </div>
                        {item.status_reason && (
                          <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '0.15rem' }}>{item.status_reason}</div>
                        )}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8', whiteSpace: 'nowrap', fontWeight: 500 }}>
                        {formatRelativeTime(item.reviewed_at)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : !aggregatedActivity || aggregatedActivity.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">📋</div>
              <div className="empty-state-title">No recent activity</div>
              <div className="empty-state-text">
                Your latest bookings, uploads, and messages will appear here.
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {aggregatedActivity.map((item) => {
                const iconData = ACTIVITY_ICONS[item.type] || { icon: <Bell size={18} />, color: '#143520', bg: '#E2EFE6' };
                return (
                  <a
                    key={item.id}
                    href={item.link}
                    style={{ 
                      display: 'flex', alignItems: 'center', gap: '0.85rem', 
                      padding: '0.85rem 1rem', 
                      border: '1px solid #D5D2C8',
                      borderRadius: '10px',
                      textDecoration: 'none', color: 'inherit',
                      backgroundColor: '#F4F1EA',
                      transition: 'background-color 0.2s ease, border-color 0.2s ease'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = '#EDE9DF';
                      e.currentTarget.style.borderColor = '#3E6B4C';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = '#F4F1EA';
                      e.currentTarget.style.borderColor = '#D5D2C8';
                    }}
                  >
                    <div style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: 38, height: 38, borderRadius: 9,
                      backgroundColor: iconData.bg,
                      color: iconData.color,
                      flexShrink: 0,
                    }}>
                      {iconData.icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.9rem', color: '#151E17', fontWeight: 600 }}>{item.title}</div>
                      {item.description && <div style={{ fontSize: '0.8rem', color: '#454E46', marginTop: '0.15rem' }}>{item.description}</div>}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#717971', whiteSpace: 'nowrap', fontWeight: 500, fontFamily: 'var(--font-mono)' }}>
                      {formatRelativeTime(item.timestamp)}
                    </div>
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
