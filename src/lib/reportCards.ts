export const assessmentFields = [
  { key: 'class_scores', title: 'Classwork', count: 4, max: 10 },
  { key: 'homework_scores', title: 'Homework', count: 4, max: 10 },
  { key: 'test_scores', title: 'Class Tests', count: 2, max: 20 },
] as const;

export type DraftScores = {
  class_scores: string[];
  homework_scores: string[];
  test_scores: string[];
  exam_score: string;
};

export type ReportDraft = DraftScores & {
  id?: string;
  school_id: string;
  student_name: string;
  class_name: string;
  class_group: string;
  student_ref: string;
  subject: string;
  academic_year: string;
  term: string;
  remarks: string;
};

export type SavedReport = {
  id: string;
  created_by: string;
  school_id: string;
  student_name: string;
  class_name: string;
  class_group?: string | null;
  student_ref?: string | null;
  subject: string;
  academic_year: string;
  term: string;
  class_scores: number[];
  homework_scores: number[];
  test_scores: number[];
  exam_score: number;
  remarks: string | null;
  created_at?: string;
  updated_at?: string;
};

export function emptyReport(schoolId = '', year = '2026/2027', term = 'Term 1'): ReportDraft {
  return {
    school_id: schoolId, academic_year: year, term,
    student_name: '', class_name: '', class_group: '', student_ref: '', subject: 'Mezzo Maths', remarks: '',
    class_scores: Array(4).fill(''), homework_scores: Array(4).fill(''),
    test_scores: Array(2).fill(''), exam_score: '',
  };
}

export function toDraft(row: SavedReport): ReportDraft {
  return {
    id: row.id, school_id: row.school_id, student_name: row.student_name,
    class_name: row.class_name, class_group: row.class_group || '', student_ref: row.student_ref || '',
    subject: 'Mezzo Maths', academic_year: row.academic_year,
    term: row.term, remarks: row.remarks || '',
    class_scores: (row.class_scores || []).map(String),
    homework_scores: (row.homework_scores || []).map(String),
    test_scores: (row.test_scores || []).map(String),
    exam_score: String(row.exam_score),
  };
}

export function isValidNumber(value: string | number | null | undefined, maximum: number) {
  if (value === null || value === undefined || String(value).trim() === '') return false;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= maximum;
}

export function validateReport(row: ReportDraft): string | null {
  if (!row.school_id) return 'Select the school first.';
  if (!row.student_name.trim()) return 'Enter the student name.';
  if (!row.class_name.trim()) return 'Enter the class.';
  if (row.subject.trim() !== 'Mezzo Maths') return 'This generator is for Mezzo Maths reports only.';
  if (!row.academic_year.trim() || !row.term.trim()) return 'Enter academic year and term.';
  for (const group of assessmentFields) {
    const values = row[group.key];
    if (values.length !== group.count || values.some(value => !isValidNumber(value, group.max))) {
      return `Fill every ${group.title} score with a value between 0 and ${group.max}.`;
    }
  }
  if (!isValidNumber(row.exam_score, 100)) return 'Enter an examination mark from 0 to 100.';
  return null;
}

export function calculateReport(row: DraftScores) {
  const all = [
    ...row.class_scores.map(Number),
    ...row.homework_scores.map(Number),
    ...row.test_scores.map(Number),
  ];
  const valid = assessmentFields.every(group =>
    row[group.key].length === group.count &&
    row[group.key].every(value => isValidNumber(value, group.max))
  ) && isValidNumber(row.exam_score, 100);
  if (!valid) return null;
  const raw = all.reduce((sum, value) => sum + value, 0);
  const classOutOf50 = Math.round(raw / 120 * 5000) / 100;
  const examOutOf50 = Math.round(Number(row.exam_score) / 100 * 5000) / 100;
  const total = Math.round((classOutOf50 + examOutOf50) * 100) / 100;
  return { raw, classOutOf50, examOutOf50, total,
    grade: total >= 80 ? 'A' : total >= 70 ? 'B' : total >= 60 ? 'C' : total >= 50 ? 'D' : 'E' };
}

export function reportPayload(row: ReportDraft, creator: string) {
  return {
    created_by: creator,
    school_id: row.school_id,
    student_name: row.student_name.trim(),
    class_name: row.class_name.trim(),
    class_group: row.class_group?.trim() || null,
    student_ref: row.student_ref?.trim() || null,
    subject: 'Mezzo Maths',
    academic_year: row.academic_year.trim(),
    term: row.term.trim(),
    class_scores: row.class_scores.map(Number),
    homework_scores: row.homework_scores.map(Number),
    test_scores: row.test_scores.map(Number),
    exam_score: Number(row.exam_score),
    remarks: row.remarks.trim() || null,
  };
}

export function sameReport(a: ReportDraft | SavedReport, b: ReportDraft | SavedReport) {
  const normal = (text: string) => String(text || '').trim().toLowerCase();
  const subject = (value: string) => normal(value) === 'mathematics' ? 'mezzo maths' : normal(value);
  return a.school_id === b.school_id && normal(a.student_name) === normal(b.student_name) &&
    normal(a.class_name) === normal(b.class_name) && subject(a.subject) === subject(b.subject) &&
    normal(a.academic_year) === normal(b.academic_year) && normal(a.term) === normal(b.term);
}
