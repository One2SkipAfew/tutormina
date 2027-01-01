// ============================================
// TutorMina Schools — Type Definitions
// ============================================

export type SchRole = 'super_admin' | 'admin' | 'teacher' | 'coach' | 'parent' | 'student' | 'class_rep';
export type MemberTitle = 'super_admin' | 'admin' | 'teacher' | 'coach' | 'student' | 'parent';
export type SchoolPhase = 'primary' | 'high';
export type SchoolOwnership = 'public' | 'private';
export type SchoolApprovalStatus = 'pending' | 'approved' | 'declined';
export type GenderPolicy = 'boys_only' | 'girls_only' | 'mixed';
export type MixedClassPolicy = 'mixed_classes' | 'separate_classes';
export type CohortKind = 'class' | 'team';
export type TeamGender = 'boys' | 'girls' | 'mixed';
export type Period = 'week' | 'month' | 'term' | 'biannual' | 'annual';
export type LandmarkHorizon = 'week' | 'month' | 'term' | 'quarter' | 'semi_annual' | 'year';
export type LandmarkType = 'benchmark' | 'deadline' | 'submission' | 'test' | 'exam' | 'practical';
export type AssessmentKind = 'test' | 'assessment' | 'assignment' | 'project' | 'exam' | 'practical';
export type Audience = 'school' | 'staff' | 'parents' | 'grade' | 'cohort' | 'student';

/**
 * Which dashboard a person is looking at.
 * - 'leader': Super Admin & Admin
 * - 'teacher': Teacher
 * - 'coach': Coach
 * - 'parent': Unified Student & Parent view (title recorded in profile & DB as 'student' or 'parent')
 */
export type ViewMode = 'leader' | 'teacher' | 'coach' | 'parent';

export interface AddressLines {
  street?: string;
  suburb?: string;
  city?: string;
  code?: string;
}

export interface OrganogramPerson {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  /** When true, an Admin login is created for this person (needs an email). */
  admin_login?: boolean;
}

/** A role added to the organogram beyond the built-in ones. */
export interface OrganogramRole extends OrganogramPerson {
  id: string;
  title: string;
  category: 'leadership' | 'admin';
}

export interface SchoolOrganogram {
  principal?: OrganogramPerson;
  vice_principal?: OrganogramPerson;
  school_manager?: OrganogramPerson;
  finance_manager?: OrganogramPerson;
  hr_manager?: OrganogramPerson;
  extra_roles?: OrganogramRole[];
}

export interface PrimaryContactInfo {
  first_name?: string;
  last_name?: string;
  id_passport?: string;
  email?: string;
  phone?: string;
  photo_url?: string | null;
}

export interface School {
  id: string;
  name: string;
  trading_name: string | null;
  school_phase: SchoolPhase;
  ownership_type: SchoolOwnership;
  emis_or_reg_number: string | null;
  email: string | null;
  phone: string | null;
  office_phone: string | null;
  admin_phone: string | null;
  address: string | null;
  street_address: AddressLines;
  postal_same_as_street: boolean;
  postal_address: AddressLines;
  registration_cert_path: string | null;
  primary_contact: PrimaryContactInfo;
  approval_status: SchoolApprovalStatus;
  approval_reason: string | null;
  onboarding_completed: boolean;
  motto: string | null;
  logo_url: string | null;
  primary_color_rgb: string | null;
  secondary_color_rgb: string | null;
  font_family: string | null;
  identity_notes: string | null;
  identity_doc_path: string | null;
  gender_policy: GenderPolicy | null;
  mixed_class_policy: MixedClassPolicy | null;
  organogram: SchoolOrganogram;
  academic_year: number;
  created_by: string | null;
  created_at: string;
}

export interface Member {
  id: string;
  school_id: string;
  user_id: string;
  full_name: string;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  member_title: MemberTitle | null;
  id_passport: string | null;
  avatar_url: string | null;
  username: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
}

export interface AccountCredentials {
  full_name: string;
  username: string;
  password: string;
  email?: string | null;
  phone?: string | null;
  roleLabel: string;
  isReset?: boolean;
}

export interface ScheduleSlot {
  day: string;
  start_time: string;
  end_time: string;
  venue?: string;
}

export interface Cohort {
  id: string;
  school_id: string;
  kind: CohortKind;
  name: string;
  grade: string | null;
  class_label: string | null;
  subject: string | null;
  sport: string | null;
  age_group: string | null;
  gender: TeamGender | null;
  teacher_id: string | null;
  schedules: ScheduleSlot[];
}

export interface RoleAssignment {
  id: string;
  school_id: string;
  user_id: string;
  role: SchRole;
  cohort_id: string | null;
  grade: string | null;
  sport: string | null;
  subject: string | null;
}

export interface Student {
  id: string;
  school_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  age: number | null;
  sex: string | null;
  grade: string | null;
  student_number: string | null;
  date_of_birth: string | null;
  gender: string | null;
  notes: string | null;
  user_id: string | null;
  parent_first_name: string | null;
  parent_last_name: string | null;
  parent_phone: string | null;
  parent_email: string | null;
  parent_user_id: string | null;
  account_holder_title: 'student' | 'parent';
  is_student_rep?: boolean;
  is_parent_rep?: boolean;
}

export interface Guardian {
  id: string;
  school_id: string;
  student_id: string;
  user_id: string;
  relationship: string | null;
}

export interface Invite {
  id: string;
  school_id: string;
  email: string;
  full_name: string;
  role: SchRole;
  cohort_id: string | null;
  grade: string | null;
  sport: string | null;
  subject: string | null;
  student_id: string | null;
  relationship: string | null;
  accepted_at: string | null;
  created_at: string;
}

export interface Landmark {
  id: string;
  school_id: string;
  cohort_id: string;
  teacher_id: string;
  subject: string;
  horizon: LandmarkHorizon;
  landmark_type: LandmarkType;
  title: string;
  start_date: string | null;
  due_date: string | null;
  notes: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  reminder_opt_in: boolean;
  reminder_days_before: number;
  reminder_last_sent_at: string | null;
  assign_all: boolean;
  created_at: string;
}

export interface LandmarkAssignment {
  id: string;
  landmark_id: string;
  student_id: string;
  status: 'upcoming' | 'in_progress' | 'completed';
  result_score: number | null;
  max_score: number | null;
  result_text: string | null;
  result_file_path: string | null;
  result_file_name: string | null;
  released: boolean;
  updated_at: string;
}

export interface HighlightAnnotation {
  id: string;
  quote: string;
  color: string;
  note?: string;
}

export interface SpreadsheetSheetData {
  name: string;
  rows: string[][];
  highlightedRows?: number[];
}

export interface StagingMaterial {
  id: string;
  school_id: string;
  owner_id: string;
  cohort_id: string | null;
  title: string;
  source_kind: 'text' | 'pdf' | 'word' | 'excel' | 'image_ocr' | 'audio_stt';
  original_file_name: string | null;
  original_file_path: string | null;
  content_text: string;
  highlights: HighlightAnnotation[];
  teacher_notes: string;
  spreadsheet_data: { sheets: SpreadsheetSheetData[] } | null;
  ai_summary: string | null;
  ai_insights: string[];
  ai_topics: string[];
  shared_resource_id: string | null;
  updated_at: string;
  created_at: string;
}

export interface Course {
  id: string;
  school_id: string;
  cohort_id: string;
  subject: string;
  description: string | null;
  teacher_id: string | null;
  year: number;
}

export interface CoursePlan {
  id: string;
  course_id: string;
  period: Period;
  label: string;
  term: number | null;
  start_date: string | null;
  end_date: string | null;
  topics: string | null;
  objectives: string | null;
}

export interface Assessment {
  id: string;
  course_id: string;
  title: string;
  kind: AssessmentKind;
  period: Period;
  term: number;
  due_date: string | null;
  max_score: number;
  weight: number;
  description: string | null;
  released: boolean;
}

export interface Result {
  id: string;
  assessment_id: string;
  student_id: string;
  score: number | null;
  comment: string | null;
}

export interface ReportCard {
  id: string;
  school_id: string;
  student_id: string;
  year: number;
  period_key: string;
  teacher_comment: string | null;
  principal_comment: string | null;
  days_absent: number | null;
  subject_comments: Record<string, string>;
  published: boolean;
  published_at: string | null;
}

export interface Resource {
  id: string;
  school_id: string;
  title: string;
  body: string | null;
  category: string;
  file_path: string | null;
  file_name: string | null;
  mime_type?: string | null;
  link_url: string | null;
  audience: Audience;
  audience_grade: string | null;
  audience_cohort_id: string | null;
  audience_student_id: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  school_id: string;
  subject: string;
  student_id: string | null;
  created_by: string | null;
  created_at: string;
  last_message_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export interface LiveClass {
  id: string;
  school_id: string;
  cohort_id: string | null;
  title: string;
  description: string | null;
  starts_at: string;
  duration_minutes: number;
  host_id: string;
  status: 'scheduled' | 'live' | 'ended';
}
