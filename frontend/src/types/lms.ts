// ============================================
// TutorMina LMS — Type Definitions
// ============================================

export type UserRole = 'customer' | 'tutor' | 'coach' | 'admin';
// For role = 'customer' only: coaching customers are "Clients", tutoring customers are "Students".
export type LearnerType = 'student' | 'client';
export type UserStatus = 'pending' | 'approved' | 'declined' | 'suspended' | 'blocked' | 'deleted';
export type CoachType = 'behavioural' | 'executive';
export type TutorLevel = 'primary' | 'high_school' | 'university';
export type FileType = 'document' | 'video' | 'past_paper' | 'notes' | 'course_material' | 'recording' | 'other';
export type FileVisibility = 'public' | 'students_only' | 'tutors_coaches_only' | 'private';

export interface Profile {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: UserRole;
  status: UserStatus;
  status_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  avatar_url: string | null;
  learner_type?: LearnerType | null;
  created_at: string;
  updated_at: string;
}

export interface ProviderDetails {
  profile_id: string;
  bio: string | null;
  qualifications: string | null;
  qualifications_file_url: string | null;
  avatar_url: string | null;
  location: string | null;
  travel_radius_km: number | null;
  contact_preference: string | null;
  phone_number: string | null;
  is_tutor: boolean;
  tutor_level: TutorLevel | null;
  is_coach: boolean;
  coach_type: CoachType | null;
  offers_super_revision: boolean;
  offers_diverse_needs: boolean;
  offers_in_person: boolean;
  offers_virtual: boolean;
  rating: number | null;
  review_count: number;
  years_of_experience: number | null;
  specialties: string[] | null;
  completed_sessions: number;
  application_submitted_at: string | null;
  rate_amount: number | null;
  rate_currency: 'USD' | 'EUR' | 'ZAR';
  rate_visible: boolean;
  social_instagram: string | null;
  social_linkedin: string | null;
  social_twitter: string | null;
  social_facebook: string | null;
  social_tiktok: string | null;
  created_at: string;
}

export type StudentType = 'scholar' | 'student' | 'professional';

export interface StudentDetails {
  profile_id: string;
  student_type: StudentType | null;
  age: number | null;
  location: string | null;
  school_name: string | null;
  grade: string | null;
  teacher_name: string | null;
  institution_name: string | null;
  course_of_study: string | null;
  year_of_study: string | null;
  subjects: string[] | null;
  current_results: string | null;
  occupation: string | null;
  employer: string | null;
  years_experience: number | null;
  goals: string | null;
  document_url: string | null;
  document_extracted_summary: string | null;
  created_at: string;
  updated_at: string;
}

export type LearningEventType =
  | 'benchmark'
  | 'deadline'
  | 'submission'
  | 'test'
  | 'exam'
  | 'meeting_session'
  | 'review';

export interface LearningEvent {
  id: string;
  student_id: string;
  event_type: LearningEventType;
  title: string;
  description: string | null;
  event_date: string | null;
  status: 'upcoming' | 'completed';
  result_text: string | null;
  result_notes?: string | null;
  result_file_url: string | null;
  created_by?: string | null;
  created_at: string;
  // Virtual display fields enriched on read
  creator_name?: string;
  creator_role?: UserRole;
  student_name?: string;
}

export interface WorkExperience {
  id: string;
  profile_id: string;
  company: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  description: string | null;
  created_at: string;
}

export interface ProfessionalReference {
  id: string;
  profile_id: string;
  reference_name: string;
  relationship: string | null;
  contact_info: string | null;
  comment: string | null;
  created_at: string;
}

export interface Folder {
  id: string;
  owner_id: string;
  parent_folder_id: string | null;
  name: string;
  description: string | null;
  color: string | null;
  folder_type: FileType | null;
  created_at: string;
  updated_at: string;
  // Virtual fields (computed in queries)
  file_count?: number;
  subfolder_count?: number;
  owner_name?: string;
  owner_role?: UserRole;
}

export interface SharedFile {
  id: string;
  uploaded_by: string;
  folder_id: string | null;
  title: string;
  description: string | null;
  file_type: FileType;
  storage_path: string;
  file_url: string | null;
  file_size_bytes: number | null;
  duration_seconds: number | null;
  mime_type: string | null;
  visibility: FileVisibility;
  shared_with_id: string | null;
  ai_summary: string | null;
  ai_insights: string[] | null;
  ai_key_topics: string[] | null;
  ai_processed_at: string | null;
  created_at: string;
  updated_at: string;
  // Virtual fields (from joins)
  uploader_name?: string;
  uploader_role?: UserRole;
}

export interface FileAccessLog {
  id: string;
  file_id: string;
  user_id: string;
  accessed_at: string;
}

export interface ResourceAlert {
  id: string;
  user_id: string;
  triggered_by: string;
  file_id: string | null;
  folder_id: string | null;
  alert_type: 'file_added' | 'file_updated' | 'folder_created';
  message: string;
  is_read: boolean;
  created_at: string;
  // Virtual fields
  triggered_by_name?: string;
}

export interface StudentResourceAccess {
  id: string;
  student_id: string;
  provider_id: string;
  file_id: string | null;
  folder_id: string | null;
  grant_all: boolean;
  created_at: string;
}

export interface Booking {
  id: string;
  customer_id: string;
  provider_id: string;
  session_date: string;
  duration_minutes: number;
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'reschedule_proposed';
  booking_type: 'session' | 'intro_call';
  meeting_link: string | null;
  payment_reference: string | null;
  student_topic: string | null;
  student_note: string | null;
  proposed_session_date: string | null;
  proposed_duration_minutes: number | null;
  cancellation_reason: string | null;
  use_video_room: boolean;
  video_room_id: string | null;
  created_at: string;
}

export type SessionRecordingCaptureMethod = 'upload' | 'extension_capture';
export type SessionRecordingPlatform = 'google_meet' | 'microsoft_teams' | 'zoom' | 'other';
export type SessionRecordingStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface SessionRecording {
  id: string;
  booking_id: string | null;
  owner_id: string;
  title: string | null;
  capture_method: SessionRecordingCaptureMethod;
  platform: SessionRecordingPlatform | null;
  video_path: string | null;
  audio_path: string | null;
  consent_confirmed: boolean;
  status: SessionRecordingStatus;
  transcript_text: string | null;
  duration_seconds: number | null;
  created_at: string;
  completed_at: string | null;
}

export interface SessionRecordingClaim {
  id: string;
  session_recording_id: string;
  claim_text: string;
  speaker: string | null;
  category: string | null;
  verdict: 'TRUE' | 'FALSE' | 'MISLEADING' | 'UNVERIFIABLE';
  confidence_score: number;
  explanation: string | null;
  key_evidence: string | null;
  source_urls: string[] | null;
  used_web_search: boolean;
  created_at: string;
}

export type VideoRoomStatus = 'waiting' | 'active' | 'ended';

export interface VideoRoom {
  id: string;
  booking_id: string | null;
  host_id: string;
  room_name: string;
  daily_room_url: string | null;
  daily_room_name: string | null;
  provider_daily_room_id: string | null;
  status: VideoRoomStatus;
  started_at: string | null;
  ended_at: string | null;
  recording_url: string | null;
  created_at: string;
}

export interface SessionTranscript {
  id: string;
  video_room_id: string | null;
  booking_id: string | null;
  speaker_id: string | null;
  speaker_label: string | null;
  text: string;
  start_time: number;
  end_time: number;
  is_final: boolean;
  created_at: string;
}

export interface SessionSummary {
  id: string;
  video_room_id: string | null;
  booking_id: string | null;
  created_by: string | null;
  summary_text: string;
  key_topics: string[] | null;
  insights: string[] | null;
  action_items: string[] | null;
  duration_seconds: number | null;
  transcript_word_count: number | null;
  created_at: string;
}

export type FactCheckVerdict = 'TRUE' | 'FALSE' | 'MISLEADING' | 'UNVERIFIABLE';

export interface FactCheckRecord {
  id: string;
  video_room_id: string | null;
  booking_id: string | null;
  claim_text: string;
  speaker_label: string | null;
  category: string | null;
  verdict: FactCheckVerdict;
  confidence_score: number;
  explanation: string | null;
  key_evidence: string | null;
  source_urls: string[] | null;
  used_web_search: boolean;
  checked_against_resources: boolean;
  created_at: string;
}

export interface LiveSession {
  id: string;
  user_id: string;
  title: string;
  transcript_text: string | null;
  ai_notes: string | null;
  meeting_package: string | null;
  audio_path: string | null;
  duration_seconds: number;
  created_at: string;
}

export type AvailabilityFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface AvailabilityRule {
  id: string;
  provider_id: string;
  frequency: AvailabilityFrequency;
  days_of_week: number[] | null; // weekly only, 0 = Sunday .. 6 = Saturday
  day_of_month: number | null; // monthly/quarterly/yearly
  month_of_year: number | null; // yearly only, 1-12
  start_time: string; // "HH:MM:SS"
  end_time: string;
  starts_on: string; // date
  ends_on: string | null; // date
  is_active: boolean;
  created_at: string;
}

export interface AvailabilityException {
  id: string;
  provider_id: string;
  specific_date: string; // date
  is_available: boolean;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  participant_one_id: string;
  participant_two_id: string;
  last_message_at: string | null;
  created_at: string;
  // Virtual fields (computed in queries)
  other_participant_id?: string;
  other_participant_name?: string;
  other_participant_first_name?: string;
  other_participant_last_name?: string;
  other_participant_role?: UserRole;
  other_participant_learner_type?: LearnerType | null;
  other_participant_avatar_url?: string | null;
  other_participant_subtitle?: string;
  last_message_preview?: string;
  unread_count?: number;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
  // Virtual fields
  sender_name?: string;
}

// Every value the DB notification triggers actually emit. Keep in sync with:
//   handle_new_message (00009), handle_profile_status_change (00010),
//   handle_booking_status_change (00012/00017), handle_new_booking_request (00017/00036),
//   handle_resource_access_granted + handle_direct_file_share (00036).
export type NotificationType =
  | 'new_message'
  | 'file_added'
  | 'file_updated'
  | 'folder_created'
  | 'booking_update'
  | 'new_booking_request'
  | 'booking_confirmed'
  | 'booking_cancelled'
  | 'booking_reschedule_proposed'
  | 'application_approved'
  | 'application_declined'
  | 'account_suspended'
  | 'account_blocked'
  | 'account_deleted'
  | 'account_reactivated';

export interface Notification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string | null;
  body: string | null;
  link: string | null;
  related_id: string | null;
  is_read: boolean;
  created_at: string;
}

// Utility
export function getZoneColor(role: UserRole): string {
  switch (role) {
    case 'tutor': return 'tutor';
    case 'coach': return 'coach';
    case 'customer': return 'student';
    case 'admin': return 'admin';
    default: return 'student';
  }
}

/** "Client" for coaching customers, "Student" for tutoring customers. */
export function getLearnerLabel(learnerType?: LearnerType | null, plural = false): string {
  const base = learnerType === 'client' ? 'Client' : 'Student';
  return plural ? `${base}s` : base;
}

/** What a provider calls the people who book them: coaches have Clients, tutors have Students. */
export function getProviderAudienceLabel(providerRole: UserRole | null | undefined, plural = false): string {
  return getLearnerLabel(providerRole === 'coach' ? 'client' : 'student', plural);
}

export function getZoneLabel(role: UserRole, learnerType?: LearnerType | null): string {
  switch (role) {
    case 'tutor': return 'Tutor Zone';
    case 'coach': return 'Coach Zone';
    case 'customer': return `${getLearnerLabel(learnerType)} Zone`;
    case 'admin': return 'Admin Zone';
    default: return 'Dashboard';
  }
}

export function getRoleDisplayName(role: UserRole, learnerType?: LearnerType | null): string {
  switch (role) {
    case 'tutor': return 'Tutor';
    case 'coach': return 'Coach';
    case 'customer': return getLearnerLabel(learnerType);
    case 'admin': return 'Admin';
    default: return role;
  }
}


export function getFileTypeIcon(fileType: FileType): string {
  switch (fileType) {
    case 'document': return '📄';
    case 'video': return '🎬';
    case 'past_paper': return '📝';
    case 'notes': return '📒';
    case 'course_material': return '📚';
    case 'recording': return '🎙️';
    case 'other': return '📎';
    default: return '📄';
  }
}

export function formatFileSize(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatDuration(seconds: number | null): string {
  if (!seconds) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

const CURRENCY_SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', ZAR: 'R' };

export function formatRate(amount: number | null, currency: string): string {
  if (amount == null) return '—';
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;
  return `${symbol}${amount.toFixed(0)}/hr`;
}

// File upload constraints
export const FILE_LIMITS = {
  MAX_FILE_SIZE_MB: 100,           // 100 MB max per file
  MAX_VIDEO_SIZE_MB: 500,          // 500 MB max for video
  MAX_VIDEO_DURATION_SECONDS: 7200, // 2 hours max
  ALLOWED_DOCUMENT_TYPES: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt', '.csv', '.md', '.rtf', '.epub'],
  ALLOWED_VIDEO_TYPES: ['.mp4', '.mov', '.avi', '.webm', '.mkv'],
  ALLOWED_IMAGE_TYPES: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'],
  ALLOWED_AUDIO_TYPES: ['.mp3', '.wav', '.m4a', '.ogg', '.flac'],
  ALLOWED_NOTES_TYPES: ['.txt', '.pdf', '.md', '.rtf', '.doc', '.docx', '.one', '.xps', '.wbz', '.wbd'],
  ALLOWED_PAST_PAPER_TYPES: ['.pdf', '.doc', '.docx', '.zip'],
  ALLOWED_COURSE_MATERIAL_TYPES: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.zip', '.txt', '.md'],
} as const;

export function getAllowedExtensionsForType(type: FileType | string): readonly string[] {
  switch (type) {
    case 'document': return [...FILE_LIMITS.ALLOWED_DOCUMENT_TYPES, ...FILE_LIMITS.ALLOWED_IMAGE_TYPES];
    case 'video': return FILE_LIMITS.ALLOWED_VIDEO_TYPES;
    case 'past_paper': return [...FILE_LIMITS.ALLOWED_PAST_PAPER_TYPES, ...FILE_LIMITS.ALLOWED_IMAGE_TYPES];
    case 'notes': return [...FILE_LIMITS.ALLOWED_NOTES_TYPES, ...FILE_LIMITS.ALLOWED_IMAGE_TYPES];
    case 'course_material': return [...FILE_LIMITS.ALLOWED_COURSE_MATERIAL_TYPES, ...FILE_LIMITS.ALLOWED_IMAGE_TYPES];
    case 'recording': return [...FILE_LIMITS.ALLOWED_VIDEO_TYPES, ...FILE_LIMITS.ALLOWED_AUDIO_TYPES];
    default: return [
      ...FILE_LIMITS.ALLOWED_DOCUMENT_TYPES,
      ...FILE_LIMITS.ALLOWED_VIDEO_TYPES,
      ...FILE_LIMITS.ALLOWED_IMAGE_TYPES,
      ...FILE_LIMITS.ALLOWED_AUDIO_TYPES,
      ...FILE_LIMITS.ALLOWED_NOTES_TYPES,
      '.zip'
    ];
  }
}

