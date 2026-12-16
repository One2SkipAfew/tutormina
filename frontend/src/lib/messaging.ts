import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import type { Conversation, Message, Notification, Profile } from '../types/lms';

// ============ CONTACTS ============

export async function getMessageableContacts(): Promise<Profile[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const [asCustomer, asProvider, admins] = await Promise.all([
    supabase
      .from('bookings')
      .select('provider:profiles!bookings_provider_id_fkey(*)')
      .eq('customer_id', user.id),
    supabase
      .from('bookings')
      .select('customer:profiles!bookings_customer_id_fkey(*)')
      .eq('provider_id', user.id),
    supabase
      .from('profiles')
      .select('*')
      .eq('role', 'admin'),
  ]);

  if (asCustomer.error) throw asCustomer.error;
  if (asProvider.error) throw asProvider.error;
  if (admins.error) throw admins.error;

  const contacts = new Map<string, Profile>();
  for (const row of asCustomer.data ?? []) {
    const p = row.provider as unknown as Profile | null;
    if (p) contacts.set(p.id, p);
  }
  for (const row of asProvider.data ?? []) {
    const p = row.customer as unknown as Profile | null;
    if (p) contacts.set(p.id, p);
  }
  for (const p of admins.data ?? []) {
    if (p.id !== user.id) contacts.set(p.id, p as Profile);
  }
  contacts.delete(user.id);

  const contactList = Array.from(contacts.values());
  const providerContactIds = contactList
    .filter((c) => c.role === 'tutor' || c.role === 'coach')
    .map((c) => c.id);

  if (providerContactIds.length > 0) {
    const { data: provDetails } = await supabase
      .from('provider_details')
      .select('profile_id, avatar_url')
      .in('profile_id', providerContactIds);

    const avatarMap = new Map<string, string>();
    (provDetails ?? []).forEach((pd: { profile_id: string; avatar_url: string | null }) => {
      if (pd.avatar_url) avatarMap.set(pd.profile_id, pd.avatar_url);
    });

    return contactList.map((c) => ({
      ...c,
      avatar_url: avatarMap.get(c.id) || c.avatar_url || null,
    }));
  }

  return contactList;
}

// ============ CONVERSATIONS ============

export async function getOrCreateConversation(otherUserId: string): Promise<Conversation> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const [participant_one_id, participant_two_id] =
    user.id < otherUserId ? [user.id, otherUserId] : [otherUserId, user.id];

  const { data: existing, error: selectError } = await supabase
    .from('conversations')
    .select('*')
    .eq('participant_one_id', participant_one_id)
    .eq('participant_two_id', participant_two_id)
    .maybeSingle();

  if (selectError) throw selectError;
  if (existing) return existing;

  const { data: created, error: insertError } = await supabase
    .from('conversations')
    .insert({ participant_one_id, participant_two_id })
    .select()
    .single();

  if (insertError) {
    // Race: another tab/request created it first - just fetch it.
    if (insertError.code === '23505') {
      const { data: retried, error: retryError } = await supabase
        .from('conversations')
        .select('*')
        .eq('participant_one_id', participant_one_id)
        .eq('participant_two_id', participant_two_id)
        .single();
      if (retryError) throw retryError;
      return retried;
    }
    throw insertError;
  }

  return created;
}

export async function getConversations(): Promise<Conversation[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: conversations, error } = await supabase
    .from('conversations')
    .select('*')
    .or(`participant_one_id.eq.${user.id},participant_two_id.eq.${user.id}`)
    .order('last_message_at', { ascending: false, nullsFirst: false });

  if (error) throw error;
  if (!conversations || conversations.length === 0) return [];

  const otherIds = conversations.map((c) =>
    c.participant_one_id === user.id ? c.participant_two_id : c.participant_one_id
  );

  const uniqueOtherIds = Array.from(new Set(otherIds));

  const [
    { data: profiles, error: profilesError },
    { data: lastMessages, error: messagesError },
    { data: providerDetailsData },
    { data: studentDetailsData },
    { data: bookingsData },
  ] = await Promise.all([
    supabase.from('profiles').select('*').in('id', uniqueOtherIds),
    supabase
      .from('messages')
      .select('conversation_id, body, sender_id, read_at, created_at')
      .in('conversation_id', conversations.map((c) => c.id))
      .order('created_at', { ascending: false }),
    supabase
      .from('provider_details')
      .select('profile_id, avatar_url, qualifications, specialties')
      .in('profile_id', uniqueOtherIds),
    supabase
      .from('student_details')
      .select('profile_id, grade, school_name, course_of_study, institution_name, occupation')
      .in('profile_id', uniqueOtherIds),
    supabase
      .from('bookings')
      .select('customer_id, provider_id, session_date, status')
      .or(`customer_id.eq.${user.id},provider_id.eq.${user.id}`)
      .neq('status', 'cancelled')
      .order('session_date', { ascending: false }),
  ]);

  if (profilesError) throw profilesError;
  if (messagesError) throw messagesError;

  const profileById = new Map((profiles ?? []).map((p) => [p.id, p as Profile]));

  type MiniProviderDetail = {
    profile_id: string;
    avatar_url: string | null;
    qualifications: string | null;
    specialties: string[] | null;
  };
  const providerDetailsById = new Map<string, MiniProviderDetail>(
    ((providerDetailsData ?? []) as MiniProviderDetail[]).map((pd) => [pd.profile_id, pd])
  );

  type MiniStudentDetail = {
    profile_id: string;
    grade: string | null;
    school_name: string | null;
    course_of_study: string | null;
    institution_name: string | null;
    occupation: string | null;
  };
  const studentDetailsById = new Map<string, MiniStudentDetail>(
    ((studentDetailsData ?? []) as MiniStudentDetail[]).map((sd) => [sd.profile_id, sd])
  );

  // Compute next upcoming or most recent session per counterparty
  const nowMs = Date.now();
  const bookingsByOther = new Map<string, { lastPast?: string; nextUpcoming?: string }>();
  ((bookingsData ?? []) as { customer_id: string; provider_id: string; session_date: string; status: string }[]).forEach((b) => {
    const counterparty = b.customer_id === user.id ? b.provider_id : b.customer_id;
    if (!counterparty || counterparty === user.id) return;
    const entry = bookingsByOther.get(counterparty) ?? {};
    const t = new Date(b.session_date).getTime();
    if (t >= nowMs && (b.status === 'confirmed' || b.status === 'pending')) {
      // bookingsData is ordered DESC, so keep overwriting to end up with the soonest upcoming date
      entry.nextUpcoming = b.session_date;
    } else if (!entry.lastPast) {
      entry.lastPast = b.session_date;
    }
    bookingsByOther.set(counterparty, entry);
  });

  const formatShortSessionDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  const previewByConversation = new Map<string, string>();
  const latestMsgTimeByConversation = new Map<string, string>();
  const unreadByConversation = new Map<string, number>();
  for (const m of (lastMessages ?? []) as { conversation_id: string; body: string; sender_id: string; read_at: string | null; created_at: string }[]) {
    if (!previewByConversation.has(m.conversation_id)) {
      previewByConversation.set(m.conversation_id, m.body);
      latestMsgTimeByConversation.set(m.conversation_id, m.created_at);
    }
    if (m.sender_id !== user.id && !m.read_at) {
      unreadByConversation.set(m.conversation_id, (unreadByConversation.get(m.conversation_id) ?? 0) + 1);
    }
  }

  return conversations.map((c) => {
    const otherId = c.participant_one_id === user.id ? c.participant_two_id : c.participant_one_id;
    const other = profileById.get(otherId);
    const provDetail = providerDetailsById.get(otherId);
    const studDetail = studentDetailsById.get(otherId);
    const sessionInfo = bookingsByOther.get(otherId);

    const avatarUrl = provDetail?.avatar_url || other?.avatar_url || null;

    // Build rich summary subtitle (e.g. "ICF / COMENSA Certified · Last session 11 Dec 2026")
    const summaryParts: string[] = [];
    if (other?.role === 'coach' || other?.role === 'tutor') {
      if (provDetail?.qualifications?.trim()) {
        summaryParts.push(provDetail.qualifications.trim());
      } else if (provDetail?.specialties && provDetail.specialties.length > 0) {
        summaryParts.push(provDetail.specialties.slice(0, 2).join(', '));
      } else {
        summaryParts.push(other.role === 'coach' ? 'Certified Coach' : 'Vetted Tutor');
      }
    } else if (other?.role === 'customer') {
      if (studDetail?.grade) {
        summaryParts.push(`Grade ${studDetail.grade}${studDetail.school_name ? ` (${studDetail.school_name})` : ''}`);
      } else if (studDetail?.course_of_study || studDetail?.institution_name) {
        summaryParts.push([studDetail.course_of_study, studDetail.institution_name].filter(Boolean).join(' · '));
      } else if (studDetail?.occupation) {
        summaryParts.push(studDetail.occupation);
      }
    } else if (other?.role === 'admin') {
      summaryParts.push('TutorMina Support Team');
    }

    if (sessionInfo?.lastPast) {
      summaryParts.push(`Last session ${formatShortSessionDate(sessionInfo.lastPast)}`);
    } else if (sessionInfo?.nextUpcoming) {
      summaryParts.push(`Next session ${formatShortSessionDate(sessionInfo.nextUpcoming)}`);
    }

    const fullName = other ? `${other.first_name ?? ''} ${other.last_name ?? ''}`.trim() || 'Unknown' : 'Unknown';

    return {
      ...c,
      last_message_at: c.last_message_at || latestMsgTimeByConversation.get(c.id) || c.created_at,
      other_participant_id: otherId,
      other_participant_name: fullName,
      other_participant_first_name: other?.first_name ?? '',
      other_participant_last_name: other?.last_name ?? '',
      other_participant_role: other?.role,
      other_participant_learner_type: other?.learner_type ?? null,
      other_participant_avatar_url: avatarUrl,
      other_participant_subtitle: summaryParts.join(' · '),
      last_message_preview: previewByConversation.get(c.id),
      unread_count: unreadByConversation.get(c.id) ?? 0,
    } as Conversation;
  });
}

// ============ MESSAGES ============

export async function getMessages(conversationId: string): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*, profiles!messages_sender_id_fkey(first_name, last_name)')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error) throw error;

  return (data ?? []).map((m: Record<string, unknown>) => {
    const profile = m.profiles as { first_name: string; last_name: string } | null;
    return {
      ...m,
      sender_name: profile ? `${profile.first_name} ${profile.last_name}` : 'Unknown',
    } as Message;
  });
}

export async function sendMessage(conversationId: string, body: string): Promise<Message> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const trimmed = body.trim();
  if (!trimmed) throw new Error('Message cannot be empty');

  const { data, error } = await supabase
    .from('messages')
    .insert({ conversation_id: conversationId, sender_id: user.id, body: trimmed })
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Fired whenever unread state changes, so chrome outside the current page (the sidebar badges
 * in DashboardLayout) can refresh immediately instead of waiting for its 30s poll.
 */
export const UNREAD_CHANGED_EVENT = 'tutormina:unread-changed';

/**
 * Mark every message the other participant sent in this conversation as read.
 * Backed by the "Recipients can mark messages read" policy (00036) — a user can only ever
 * stamp read_at on messages they received, never on ones they sent.
 */
export async function markConversationRead(conversationId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  const { data, error } = await supabase
    .from('messages')
    .update({ read_at: new Date().toISOString() })
    .eq('conversation_id', conversationId)
    .neq('sender_id', user.id)
    .is('read_at', null)
    .select('id');

  if (error) {
    console.error('Failed to mark conversation read:', error);
    return;
  }

  if (data && data.length > 0) {
    window.dispatchEvent(new CustomEvent(UNREAD_CHANGED_EVENT));
  }
}

export function subscribeToConversation(
  conversationId: string,
  onInsert: (message: Message) => void
): RealtimeChannel {
  return supabase
    .channel(`messages:${conversationId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
      (payload) => onInsert(payload.new as Message)
    )
    .subscribe();
}

// ============ NOTIFICATIONS ============

export async function getNotifications(unreadOnly = false): Promise<Notification[]> {
  let query = supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (unreadOnly) query = query.eq('is_read', false);

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function getUnreadNotificationCount(): Promise<number> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;

  const { count, error } = await supabase
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('is_read', false);

  if (error) throw error;
  return count ?? 0;
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', notificationId);
  if (error) throw error;
}

export async function markAllNotificationsRead(): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('notifications').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
}

export function subscribeToNotifications(
  userId: string,
  onInsert: (notification: Notification) => void
): RealtimeChannel {
  return supabase
    .channel(`notifications:${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => onInsert(payload.new as Notification)
    )
    .subscribe();
}

export async function getTotalUnreadMessageCount(): Promise<number> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;
  
  const { data: conversations, error: convError } = await supabase
    .from('conversations')
    .select('id')
    .or(`participant_one_id.eq.${user.id},participant_two_id.eq.${user.id}`);
    
  if (convError || !conversations?.length) return 0;
  
  const convIds = conversations.map(c => c.id);
  
  const { count, error } = await supabase
    .from('messages')
    .select('*', { count: 'exact', head: true })
    .in('conversation_id', convIds)
    .neq('sender_id', user.id)
    .is('read_at', null);
    
  if (error) {
    console.error('Error fetching unread messages count:', error);
    return 0;
  }
  return count ?? 0;
}
