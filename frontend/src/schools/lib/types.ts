// ============================================
// TutorMina Schools — Type Definitions
// ============================================

export type SchRole = 'super_admin' | 'admin' | 'teacher' | 'coach' | 'parent';
export type CohortKind = 'class' | 'team';
export type TeamGender = 'boys' | 'girls' | 'mixed';
export type Period = 'week' | 'month' | 'term' | 'biannual' | 'annual';
export type AssessmentKind = 'test' | 'assessment' | 'assignment' | 'project' | 'exam' | 'practical';
export type Audience = 'school' | 'staff' | 'parents' | 'grade' | 'cohort' | 'student';

/** Which dashboard a person is looking at. Admins and super admins share the "leader" view. */
export type ViewMode = 'leader' | 'teacher' | 'coach' | 'parent';

export interface School {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  motto: string | null;
  logo_url: string | null;
  academic_year: number;
  created_at: string;
}

export interface Member {
  id: string;
  school_id: string;
  user_id: string;
  full_name: string;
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

export interface Cohort {
  id: string;
  school_id: string;
  kind: CohortKind;
  name: string;
  grade: string | null;
  class_label: string | null;
  sport: string | null;
  age_group: string | null;
  gender: TeamGender | null;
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
  last_name: string;
  grade: string | null;
  student_number: string | null;
  date_of_birth: string | null;
  gender: string | null;
  notes: string | null;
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
