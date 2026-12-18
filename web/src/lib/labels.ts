import type { Enums } from './supabase'

export type Role = Enums<'app_role'>
export type OrgType = Enums<'org_type'>
export type PersonKind = Enums<'person_kind'>
export type AttendanceStatus = Enums<'attendance_status'>

export const ROLE_LABELS: Record<Role, string> = {
  org_admin: "Administrateur d'établissement",
  director: 'Directeur',
  hr_manager: 'Responsable RH',
  teacher: 'Enseignant',
  professor: 'Professeur',
  supervisor: 'Surveillant',
  employee: 'Employé',
  student: 'Étudiant',
  pupil: 'Élève',
}

/** Rôles proposés selon le type d'organisation. */
export const ROLES_BY_ORG: Record<OrgType, Role[]> = {
  school: ['org_admin', 'director', 'teacher', 'supervisor', 'pupil'],
  university: ['org_admin', 'director', 'professor', 'supervisor', 'student'],
  company: ['org_admin', 'director', 'hr_manager', 'supervisor', 'employee'],
}

export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  school: 'École / établissement scolaire',
  university: 'Université / institut supérieur',
  company: 'Entreprise / organisation',
}

export const KIND_LABELS: Record<PersonKind, string> = {
  pupil: 'Élève',
  student: 'Étudiant',
  teacher: 'Enseignant',
  professor: 'Professeur',
  employee: 'Employé',
  staff: 'Personnel',
}

export const KINDS_BY_ORG: Record<OrgType, PersonKind[]> = {
  school: ['pupil', 'teacher', 'staff'],
  university: ['student', 'professor', 'staff'],
  company: ['employee', 'staff'],
}

export type UnitKind =
  | 'cycle' | 'class' | 'section' | 'option'
  | 'faculty' | 'department' | 'promotion' | 'course'
  | 'service'

export const UNIT_LABELS: Record<UnitKind, string> = {
  cycle: 'Cycle',
  class: 'Classe',
  section: 'Section',
  option: 'Option',
  faculty: 'Faculté',
  department: 'Département',
  promotion: 'Promotion',
  course: 'Cours',
  service: 'Service',
}

/** Types d'unités par organisation, du plus général au plus précis. */
export const UNITS_BY_ORG: Record<OrgType, UnitKind[]> = {
  school: ['cycle', 'option', 'class', 'section'],
  university: ['faculty', 'department', 'promotion', 'course'],
  company: ['department', 'service'],
}

/** Vocabulaire adapté au type d'organisation. */
export const VOCAB: Record<OrgType, { members: string; member: string; units: string; staff: string }> = {
  school: { members: 'Élèves', member: 'élève', units: 'Classes & sections', staff: 'Enseignants' },
  university: { members: 'Étudiants', member: 'étudiant', units: 'Facultés & promotions', staff: 'Professeurs' },
  company: { members: 'Employés', member: 'employé', units: 'Départements & services', staff: 'Responsables' },
}

export const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Présent',
  late: 'Retard',
  absent: 'Absent',
  excused: 'Excusé',
  leave: 'Congé',
}

export const STATUS_COLORS: Record<AttendanceStatus, string> = {
  present: 'bg-emerald-100 text-emerald-700',
  late: 'bg-amber-100 text-amber-700',
  absent: 'bg-rose-100 text-rose-700',
  excused: 'bg-sky-100 text-sky-700',
  leave: 'bg-violet-100 text-violet-700',
}

export const METHOD_LABELS = { qr: 'QR code', matricule: 'Matricule', badge: 'Badge', manual: 'Manuel' } as const

export const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

// ---------------------------------------------------------------------
// Permissions côté interface (le contrôle réel est fait par la base : RLS + RPC)
// ---------------------------------------------------------------------
const MANAGERS: Role[] = ['org_admin', 'director', 'hr_manager']
const STAFF: Role[] = [...MANAGERS, 'teacher', 'professor', 'supervisor']

export const can = {
  manageMembers: (r?: Role) => !!r && MANAGERS.includes(r),
  manageStructure: (r?: Role) => !!r && MANAGERS.includes(r),
  manageUsers: (r?: Role) => !!r && MANAGERS.includes(r),
  viewOrgData: (r?: Role) => !!r && STAFF.includes(r),
  scan: (r?: Role) => !!r && STAFF.includes(r),
  editAttendance: (r?: Role) => !!r && STAFF.includes(r), // appel en classe possible par les enseignants
  reviewRequests: (r?: Role) => !!r && [...MANAGERS, 'supervisor'].includes(r),
  settings: (r?: Role) => r === 'org_admin',
  auditLog: (r?: Role) => r === 'org_admin' || r === 'director',
  deleteMembers: (r?: Role) => r === 'org_admin' || r === 'director',
  isSelfService: (r?: Role) => !!r && ['employee', 'student', 'pupil'].includes(r),
}
