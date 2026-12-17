import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { mezzoLogoDataUrl } from '../lib/branding';
import { useCompanyLogo } from '../components/CompanyLogo';
import {
  ReportDraft, SavedReport, assessmentFields, calculateReport, emptyReport,
  reportPayload, sameReport, toDraft, validateReport,
} from '../lib/reportCards';

type SchoolOption = { id: string; name: string };
type Notice = { type: 'error' | 'success' | 'info'; text: string };

const headers = [
  'Student Name', 'Class', 'Class Group', 'Student Ref',
  'Classwork 1', 'Classwork 2', 'Classwork 3', 'Classwork 4',
  'Homework 1', 'Homework 2', 'Homework 3', 'Homework 4',
  'Class Test 1', 'Class Test 2', 'Exam Score', 'Teacher Comment',
  'Continuous Raw /120', 'Continuous /50', 'Exam /50', 'Final /100', 'Grade',
];
const marks = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const cleanName = (value: string) => value.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 70);

function downloadTemplate() {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([headers]);
  sheet['!cols'] = headers.map((header, i) => ({ wch: i <= 3 ? 24 : i === 15 ? 35 : 18 }));
  for (let row = 2; row <= 101; row += 1) {
    const make = (column: string, formula: string) => { sheet[`${column}${row}`] = { t: 'n', f: formula }; };
    make('Q', `IF(COUNT(E${row}:N${row})<10,"",SUM(E${row}:N${row}))`);
    make('R', `IF(Q${row}="","",ROUND(Q${row}/120*50,2))`);
    make('S', `IF(O${row}="","",ROUND(O${row}/2,2))`);
    make('T', `IF(OR(R${row}="",S${row}=""),"",ROUND(R${row}+S${row},2))`);
    sheet[`U${row}`] = { t: 's', f: `IF(T${row}="","",IF(T${row}>=80,"A",IF(T${row}>=70,"B",IF(T${row}>=60,"C",IF(T${row}>=50,"D","E")))))` };
  }
  sheet['!ref'] = 'A1:U101';
  XLSX.utils.book_append_sheet(book, sheet, 'Scores');
  const instructions = [
    ['MEZZO MATHS — REPORT CARD EXCEL TEMPLATE'],
    ['1. Select School, Academic Year and Term on the Report Cards page before importing.'],
    ['2. Each row represents one student. The subject is fixed as Mezzo Maths in the portal.'],
    ['3. Fill Student Name and Class, optional Class Group and Student Ref, then scores E-O and optional Teacher Comment P.'],
    ['4. Classwork 1-4: each 0-10. Homework 1-4: each 0-10. Class Test 1-2: each 0-20.'],
    ['5. Exam Score is 0-100. Enter zero for missed assessments, not blanks.'],
    ['6. Columns Q-U are automatic calculated previews; do not type in or change those columns.'],
    ['7. Continuous assessment is 120 raw marks scaled to 50; exam is scaled from 100 to 50.'],
    ['8. Final marks = Continuous/50 + Exam/50. Grades: A 80+, B 70+, C 60+, D 50+, E below 50.'],
    ['9. Save as .xlsx, upload to the Report Cards page, review the preview, then click Save Imported Records.'],
    ['10. Maximum 100 students per uploaded file. Keep students’ information private.'],
  ];
  const guide = XLSX.utils.aoa_to_sheet(instructions);
  guide['!cols'] = [{ wch: 115 }];
  XLSX.utils.book_append_sheet(book, guide, 'Instructions');
  XLSX.writeFile(book, 'Mezzo_Maths_Report_Card_Template.xlsx');
}



/**
 * Report layout based on the supplied assessment-result table:
 * assessment rows on the left; grade, final score and weights on the right.
 * The sample's 40/60 weighting and example scores are NOT used, because
 * Mezzo Maths reports use the approved 50/50 assessment/exam split.
 */
function drawAssessmentResultTable(doc: jsPDF, row: ReportDraft, result: NonNullable<ReturnType<typeof calculateReport>>) {
  const left = 16;
  const right = 194;
  const split = 127;
  const scoreCol = 96;
  const maxCol = 113;
  const top = 113;
  const primaryHeight = 8;
  const secondaryHeight = 8;
  const bodyTop = top + primaryHeight + secondaryHeight;
  const rowHeight = 6.75;
  const bottom = bodyTop + 16 * rowHeight;
  const blue: [number, number, number] = [18, 53, 111];
  const slate: [number, number, number] = [60, 77, 99];
  const sky: [number, number, number] = [91, 155, 204];

  // Dark title band, exactly two major sections as in the supplied example.
  doc.setFillColor(...slate);
  doc.rect(left, top, right - left, primaryHeight, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
  doc.text('Assessment Scores', left + 3, top + 5.5);
  doc.text('Overall Result', (split + right) / 2, top + 5.5, { align: 'center' });

  // Blue column headers and right-side summary header.
  doc.setFillColor(...sky);
  doc.rect(left, top + primaryHeight, right - left, secondaryHeight, 'F');
  doc.setTextColor(255, 255, 255); doc.setFontSize(8);
  doc.text('Assessment', (left + scoreCol) / 2, bodyTop - 2.5, { align: 'center' });
  doc.text('Score', (scoreCol + maxCol) / 2, bodyTop - 2.5, { align: 'center' });
  doc.text('Max', (maxCol + split) / 2, bodyTop - 2.5, { align: 'center' });
  doc.text('Summary', (split + right) / 2, bodyTop - 2.5, { align: 'center' });

  const entries: [string, string, string][] = [
    ...row.class_scores.map((value, i) => ['Classwork ' + (i + 1), marksNumber(value), '10']),
    ...row.homework_scores.map((value, i) => ['Homework ' + (i + 1), marksNumber(value), '10']),
    ...row.test_scores.map((value, i) => ['Class Test ' + (i + 1), marksNumber(value), '20']),
    ['Class Score (Raw)', marks(result.raw), '120'],
    ['Class Score (Weighted)', marks(result.classOutOf50), '50'],
    ['Exam Score (Raw)', marks(Number(row.exam_score)), '100'],
    ['Exam Score (Weighted)', marks(result.examOutOf50), '50'],
    ['Final Total', marks(result.total), '100'],
    ['Grade', result.grade, '-'],
  ];

  entries.forEach(([label, score, maximum], i) => {
    const y = bodyTop + i * rowHeight;
    if (i >= 10) {
      doc.setFillColor(i === 14 ? 222 : 239, i === 14 ? 239 : 246, i === 14 ? 250 : 252);
      doc.rect(left, y, split - left, rowHeight, 'F');
    } else if (i % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(left, y, split - left, rowHeight, 'F');
    }
    doc.setTextColor(i >= 10 ? 28 : 60, i >= 10 ? 58 : 74, i >= 10 ? 98 : 93);
    doc.setFont('helvetica', i >= 10 ? 'bold' : 'normal'); doc.setFontSize(i >= 10 ? 8.3 : 8);
    doc.text(label, left + 2.5, y + 4.6);
    doc.text(score, (scoreCol + maxCol) / 2, y + 4.6, { align: 'center' });
    doc.text(maximum, (maxCol + split) / 2, y + 4.6, { align: 'center' });
  });

  // Right summary: cream grade, mint total, three compact weighted result rows.
  doc.setFillColor(255, 244, 207);
  doc.rect(split, bodyTop, right - split, 41, 'F');
  doc.setTextColor(...slate); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
  doc.text('FINAL GRADE', (split + right) / 2, bodyTop + 11, { align: 'center' });
  doc.setTextColor(...blue); doc.setFontSize(27);
  doc.text(result.grade, (split + right) / 2, bodyTop + 30, { align: 'center' });

  doc.setFillColor(225, 243, 241);
  doc.rect(split, bodyTop + 41, right - split, 31, 'F');
  doc.setTextColor(35, 104, 110); doc.setFontSize(9);
  doc.text('FINAL TOTAL', (split + right) / 2, bodyTop + 50, { align: 'center' });
  doc.setTextColor(9, 122, 118); doc.setFontSize(19);
  doc.text(marks(result.total) + ' / 100', (split + right) / 2, bodyTop + 64, { align: 'center' });

  const subRows = [
    ['Class Weight', '0.50', '50%'],
    ['Exam Weight', '0.50', '50%'],
    ['Final Total (%)', marks(result.total), '%'],
  ];
  subRows.forEach(([title, value, suffix], i) => {
    const y = bodyTop + 72 + i * 12;
    doc.setFillColor(i % 2 === 0 ? 244 : 253, i % 2 === 0 ? 247 : 253, i % 2 === 0 ? 250 : 253);
    doc.rect(split, y, right - split, 12, 'F');
    doc.setTextColor(...slate);
    doc.setFont('helvetica', i === 2 ? 'bold' : 'normal'); doc.setFontSize(8);
    doc.text(title, split + 2, y + 7.5);
    doc.text(value, 180, y + 7.5, { align: 'right' });
    doc.text(suffix, 191.5, y + 7.5, { align: 'right' });
  });

  // Draw one consistent table grid over all coloured cells.
  doc.setDrawColor(76, 90, 105);
  doc.setLineWidth(0.25);
  doc.rect(left, top, right - left, bottom - top);
  doc.line(split, top, split, bottom);
  doc.line(left, top + primaryHeight, right, top + primaryHeight);
  doc.line(left, bodyTop, right, bodyTop);
  doc.line(scoreCol, top + primaryHeight, scoreCol, bottom);
  doc.line(maxCol, top + primaryHeight, maxCol, bottom);
  for (let i = 1; i < entries.length; i++) {
    const y = bodyTop + i * rowHeight;
    doc.line(left, y, split, y);
  }
  for (const y of [bodyTop + 41, bodyTop + 72, bodyTop + 84, bodyTop + 96]) {
    doc.line(split, y, right, y);
  }
  doc.line(183, bodyTop + 72, 183, bottom);
}

async function pdfForReports(rows: ReportDraft[], schoolName: string, logoUrl: string, teacherName: string) {
  if (!rows.length) return;
  let logo = mezzoLogoDataUrl;
  if (logoUrl && logoUrl.startsWith('data:image/')) logo = logoUrl;
  else if (logoUrl) {
    logo = await new Promise<string>(resolve => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth || image.width;
          canvas.height = image.naturalHeight || image.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(mezzoLogoDataUrl);
          ctx.fillStyle = 'white';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(image, 0, 0);
          resolve(canvas.toDataURL('image/jpeg', 0.9));
        } catch { resolve(mezzoLogoDataUrl); }
      };
      image.onerror = () => resolve(mezzoLogoDataUrl);
      image.src = logoUrl;
    });
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  rows.forEach((row, index) => {
    if (index) doc.addPage();
    const result = calculateReport(row);
    if (!result) return;
    doc.setFillColor(18, 53, 111);
    doc.rect(0, 0, 210, 44, 'F');
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(16, 7, 32, 31, 3, 3, 'F');
    try { doc.addImage(logo, logo.startsWith('data:image/png') ? 'PNG' : 'JPEG', 18, 9, 28, 27); }
    catch { try { doc.addImage(mezzoLogoDataUrl, 'JPEG', 18, 9, 28, 27); } catch {} }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    doc.text('MEZZO HOUSE LIMITED', 55, 17);
    doc.setFontSize(11); doc.text('MEZZO MATHS STUDENT REPORT', 55, 26);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text('Academic performance  |  Accra, Ghana', 55, 33);
    doc.setFontSize(7.5);
    doc.text(doc.splitTextToSize('Prepared by: ' + (teacherName || 'Mezzo Maths Tutor'), 137)[0], 55, 40);

    const field = (label: string, value: string, x: number, y: number) => {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(93, 108, 128);
      doc.text(label.toUpperCase(), x, y);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(25, 36, 58);
      doc.text(doc.splitTextToSize(value || '-', x === 16 ? 87 : 77).slice(0, 2), x, y + 5);
    };
    field('School', schoolName, 16, 53);
    field('Student name', row.student_name, 111, 53);
    field('Year / Class', row.class_name, 16, 68);
    // Not every school has class groups. Skip the field completely when blank.
    // Saved historical reports may also omit the class_group property.
    if (row.class_group?.trim()) {
      field('Class group', row.class_group.trim(), 111, 68);
    }
    if (row.student_ref?.trim()) {
      field('Student reference', row.student_ref.trim(), 16, 83);
    }
    field('Subject', 'Mezzo Maths', 111, 83);
    field('Academic year', row.academic_year, 16, 98);
    field('Term', row.term, 111, 98);
    doc.setDrawColor(215, 226, 241);
    doc.line(16, 109, 194, 109);

    drawAssessmentResultTable(doc, row, result);

    doc.setDrawColor(215, 226, 241);
    doc.roundedRect(16, 241, 178, 22, 2, 2);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(18, 53, 111);
    doc.text('TEACHER COMMENT', 20, 247);
    const comments = doc.splitTextToSize(row.remarks.trim() || 'No comment recorded.', 167);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(38, 52, 69);
    doc.text(comments.slice(0, 3), 20, 252);

    doc.setDrawColor(75, 86, 103);
    doc.line(16, 277, 69, 277);
    doc.line(79, 277, 132, 277);
    doc.line(142, 277, 194, 277);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(75, 86, 103);
    doc.text('Teacher signature', 42.5, 282, { align: 'center' });
    doc.text('Parent signature', 105.5, 282, { align: 'center' });
    doc.text('Date', 168, 282, { align: 'center' });
    doc.setFontSize(7); doc.setTextColor(93, 108, 128);
    doc.text('A: 80-100    B: 70-79.99    C: 60-69.99    D: 50-59.99    E: below 50', 105, 291, { align: 'center' });

    if (comments.length > 3) {
      const remaining = comments.slice(3);
      for (let i = 0; i < remaining.length; i += 35) {
        doc.addPage();
        doc.setTextColor(18, 53, 111); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
        doc.text('Teacher comment continued: ' + row.student_name, 16, 23);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(38, 52, 69);
        doc.text(remaining.slice(i, i + 35), 16, 40);
      }
    }
  });
  const safe = rows.length === 1 ? cleanName(rows[0].student_name) : 'Batch_' + rows.length + '_students';
  doc.save('Mezzo_Maths_Report_Card_' + safe + '.pdf');
}

function marksNumber(value: string) { return marks(Number(value)); }

// When the optional metadata migration has not been run, PostgREST rejects
// even a NULL value for an unknown column. Retry without only the missing
// optional column, rather than losing the student's assessment scores.
type OptionalReportColumn = 'class_group' | 'student_ref';

function missingOptionalReportColumn(error: { code?: string; message?: string } | null): OptionalReportColumn | null {
  if (!error) return null;
  const message = String(error.message || '');
  if (error.code !== 'PGRST204' && !/schema cache/i.test(message)) return null;
  for (const key of ['class_group', 'student_ref'] as const) {
    if (message.includes("'" + key + "'")) return key;
  }
  return null;
}

async function writeReportCard(
  input: ReturnType<typeof reportPayload> | ReturnType<typeof reportPayload>[],
  updateId?: string,
): Promise<OptionalReportColumn[]> {
  const excluded = new Set<OptionalReportColumn>();
  const cleanse = (value: ReturnType<typeof reportPayload>): Record<string, unknown> => {
    const row: Record<string, unknown> = { ...value };
    excluded.forEach(column => { delete row[column]; });
    return row;
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    let error: { code?: string; message: string } | null = null;
    if (updateId) {
      if (Array.isArray(input)) throw new Error('Cannot update multiple report cards with a single report ID.');
      const { created_by: _creator, ...changes } = cleanse(input);
      const result = await supabase.from('student_report_cards')
        .update({ ...changes, updated_at: new Date().toISOString() }).eq('id', updateId);
      error = result.error;
    } else {
      const value = Array.isArray(input) ? input.map(cleanse) : cleanse(input);
      const result = await supabase.from('student_report_cards').insert(value);
      error = result.error;
    }
    if (!error) return Array.from(excluded);
    const missing = missingOptionalReportColumn(error);
    if (!missing || excluded.has(missing)) throw error;
    excluded.add(missing);
  }
  throw new Error('Report card save failed after checking optional fields.');
}

function missingMetadataWarning(columns: OptionalReportColumn[], rows: ReportDraft[]): string {
  const omitted = columns.filter(column => rows.some(row => Boolean(row[column]?.trim())));
  if (!omitted.length) return '';
  const names = omitted.map(column => column === 'class_group' ? 'Class Group' : 'Student Reference');
  return ' However, ' + names.join(' and ') + ' could not be stored because the database is missing optional columns. An administrator should run the Report Card Metadata SQL in Supabase.';
}

export function ReportCards() {
  const { profile } = useAuth();
  const companyLogo = useCompanyLogo();
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [schoolId, setSchoolId] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [term, setTerm] = useState('Term 1');
  const [draft, setDraft] = useState<ReportDraft>(emptyReport());
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [imported, setImported] = useState<ReportDraft[]>([]);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(true);

  const activeSchool = useMemo(() => schools.find(s => s.id === schoolId), [schools, schoolId]);
  const current = calculateReport(draft);
  const filtered = useMemo(() => saved.filter(row =>
    row.school_id === schoolId && row.academic_year === academicYear && row.term === term &&
    `${row.student_name} ${row.class_name} ${row.class_group || ''} ${row.student_ref || ''} ${row.subject}`.toLowerCase().includes(filter.toLowerCase())
  ), [saved, schoolId, academicYear, term, filter]);

  async function refreshSaved() {
    if (!profile) return;
    const { data, error } = await supabase.from('student_report_cards')
      .select('*').order('updated_at', { ascending: false }).limit(800);
    if (error) { setNotice({ type: 'error', text: `Could not load report cards: ${error.message}. Run the Report Cards database SQL setup first.` }); return; }
    setSaved((data || []) as SavedReport[]);
  }

  useEffect(() => {
    if (!profile?.id) return;
    let active = true;
    async function initial() {
      const isAdmin = profile?.role === 'admin';
      const query = isAdmin
        ? supabase.from('schools').select('id,name').order('name')
        : supabase.from('staff_school_assignments').select('schools(id,name)').eq('staff_id', profile!.id);
      const [{ data, error }, { data: settings }] = await Promise.all([
        query,
        supabase.from('company_settings').select('key,value').in('key', ['current_academic_year','current_term']),
      ]);
      if (!active) return;
      if (error) setNotice({ type: 'error', text: error.message });
      const rows: SchoolOption[] = isAdmin ? (data || []) as SchoolOption[] :
        (data || []).map((r: any) => Array.isArray(r.schools) ? r.schools[0] : r.schools).filter(Boolean);
      const year = settings?.find((r: any) => r.key === 'current_academic_year')?.value || '2026/2027';
      const termValue = settings?.find((r: any) => r.key === 'current_term')?.value || 'Term 1';
      setSchools(rows); setAcademicYear(year); setTerm(termValue);
      setSchoolId(prev => prev || rows[0]?.id || '');
      setDraft(prev => ({ ...prev, school_id: prev.school_id || rows[0]?.id || '', academic_year: year, term: termValue }));
    }
    initial();
    refreshSaved();
    return () => { active = false; };
  }, [profile?.id, profile?.role]);

  function changeScope(id: string, year: string, nextTerm: string) {
    setSchoolId(id); setAcademicYear(year); setTerm(nextTerm);
    setDraft(emptyReport(id, year, nextTerm));
    setImported([]); setShowForm(true);
  }

  function editScore(group: 'class_scores' | 'homework_scores' | 'test_scores', index: number, value: string) {
    setDraft(prev => ({ ...prev, [group]: prev[group].map((item, i) => i === index ? value : item) }));
  }

  async function saveManual(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    const validation = validateReport(draft);
    if (validation) { setNotice({ type: 'error', text: validation }); return; }
    setBusy(true);
    try {
      const payload = reportPayload(draft, profile.id);
      const duplicate = saved.find(row => sameReport(draft, row) && row.id !== draft.id);
      if (duplicate) throw new Error('A saved report already exists for this student, subject, class and term. Edit that saved report instead.');
      const excluded = await writeReportCard(payload, draft.id);
      setNotice({ type: 'success', text: (draft.id ? 'Student report updated.' : 'Student report saved.') + missingMetadataWarning(excluded, [draft]) });
      setDraft(emptyReport(schoolId, academicYear, term));
      await refreshSaved();
    } catch (error: any) {
      setNotice({ type: 'error', text: error.message || 'Unable to save this report.' });
    } finally { setBusy(false); }
  }

  async function loadExcel(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!schoolId) { setNotice({ type: 'error', text: 'Choose a school before uploading.' }); return; }
    setBusy(true);
    try {
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = book.Sheets['Scores'] || book.Sheets[book.SheetNames[0]];
      if (!sheet) throw new Error('The uploaded workbook has no score sheet.');
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
        .filter(row => String(row['Student Name'] ?? '').trim());
      if (!rows.length) throw new Error('No student records found. Fill the Scores tab of the downloaded template.');
      if (rows.length > 100) throw new Error('Upload up to 100 students per Excel file.');
      const pending: ReportDraft[] = [];
      for (let i = 0; i < rows.length; i += 1) {
        const item = rows[i];
        const score = (key: string) => String(item[key] ?? '').trim();
        const row: ReportDraft = {
          ...emptyReport(schoolId, academicYear, term),
          student_name: score('Student Name'),
          class_name: score('Class'),
          class_group: score('Class Group'),
          student_ref: score('Student Ref'),
          subject: 'Mezzo Maths',
          class_scores: Array.from({ length: 4 }, (_, n) => score(`Classwork ${n+1}`)),
          homework_scores: Array.from({ length: 4 }, (_, n) => score(`Homework ${n+1}`)),
          test_scores: Array.from({ length: 2 }, (_, n) => score(`Class Test ${n+1}`)),
          exam_score: score('Exam Score'),
          remarks: score('Teacher Comment') || score('Remarks'),
        };
        const validation = validateReport(row);
        if (validation) throw new Error(`Excel row ${i+2} (${row.student_name || 'unnamed student'}): ${validation}`);
        if (pending.some(other => sameReport(row, other))) throw new Error(`Excel row ${i+2}: duplicate student/subject/class in upload.`);
        pending.push(row);
      }
      setImported(pending);
      setNotice({ type: 'success', text: `${pending.length} valid records imported for preview. Review the scores and click Save Imported Records.` });
    } catch (error: any) {
      setImported([]); setNotice({ type: 'error', text: error.message || 'Cannot read Excel file.' });
    } finally { setBusy(false); }
  }

  async function saveImported() {
    if (!profile || !imported.length) return;
    setBusy(true);
    let finished = 0;
    try {
      // Existing reports are updated rather than duplicated on a repeat import.
      const newRows: ReturnType<typeof reportPayload>[] = [];
      const updates: { id: string; draft: ReportDraft }[] = [];
      for (const row of imported) {
        const found = saved.find(item => sameReport(row, item));
        if (found) updates.push({ id: found.id, draft: row });
        else newRows.push(reportPayload(row, profile.id));
      }
      const omitted = new Set<OptionalReportColumn>();
      for (let i = 0; i < newRows.length; i += 25) {
        const batch = newRows.slice(i, i + 25);
        const ignored = await writeReportCard(batch);
        ignored.forEach(column => omitted.add(column));
        finished += batch.length;
      }
      for (const record of updates) {
        const ignored = await writeReportCard(reportPayload(record.draft, profile.id), record.id);
        ignored.forEach(column => omitted.add(column));
        finished += 1;
      }
      setNotice({ type: 'success', text: `${finished} records saved (${updates.length} updated, ${newRows.length} new).` + missingMetadataWarning(Array.from(omitted), imported) });
      setImported([]); await refreshSaved();
    } catch (error: any) {
      setNotice({ type: 'error', text: `${finished} records saved before the error: ${error.message || 'Upload failed'}. Refresh records before retrying.` });
      await refreshSaved();
    } finally { setBusy(false); }
  }

  async function printRows(rows: (ReportDraft | SavedReport)[]) {
    const valid: ReportDraft[] = rows.map(row => {
      const draft = 'created_by' in row ? toDraft(row as SavedReport) : row as ReportDraft;
      // Accept older reports and manual entries that have no optional group.
      return { ...draft, class_group: draft.class_group ?? '', student_ref: draft.student_ref ?? '' };
    });
    const problem = valid.find(item => Boolean(validateReport(item)));
    if (problem) { setNotice({ type: 'error', text: validateReport(problem) || 'Invalid report.' }); return; }
    setBusy(true);
    try {
      await pdfForReports(valid, activeSchool?.name || 'School', companyLogo, profile?.full_name || 'Mezzo Maths Tutor');
    } catch (error: any) {
      setNotice({ type: 'error', text: error?.message || 'Could not generate PDF.' });
    } finally { setBusy(false); }
  }

  function startEdit(row: SavedReport) {
    setDraft(toDraft(row)); setImported([]); setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return <section className="report-cards-page">
    <div className="page-header"><div><h1>Report Card Generator</h1><p>Enter marks, upload an Excel sheet and prepare professional PDF report cards.</p></div>
      <button className="primary" type="button" onClick={downloadTemplate}>Download Excel Template</button></div>
    {notice && <div className={`status ${notice.type}`} role="alert">{notice.text}</div>}
    <div className="panel form-grid">
      <h2>School & term</h2>
      <div className="report-scope-grid">
        <label>School<select value={schoolId} onChange={e => changeScope(e.target.value, academicYear, term)}>
          {schools.map(school => <option value={school.id} key={school.id}>{school.name}</option>)}</select></label>
        <label>Academic Year<input value={academicYear} onChange={e => changeScope(schoolId, e.target.value, term)} /></label>
        <label>Term<select value={term} onChange={e => changeScope(schoolId, academicYear, e.target.value)}>
          <option>Term 1</option><option>Term 2</option><option>Term 3</option></select></label>
      </div>
      {!schools.length && <p className="status info">No school assigned. Ask your admin to assign a school before preparing report cards.</p>}
    </div>

    <div className="grid two report-methods">
      <div className="panel">
        <h2>Manual score entry</h2>
        <p className="hint">One Mezzo Maths report per student. All assessment slots are required; enter 0 when necessary.</p>
        <button className="primary" type="button" onClick={() => setShowForm(v => !v)}>{showForm ? 'Hide manual form' : 'Show manual form'}</button>
      </div>
      <div className="panel form-grid">
        <h2>Import from Excel</h2>
        <p className="hint">Download the updated template, complete the Scores sheet and upload the .xlsx file. Each row is one student taking Mezzo Maths.</p>
        <label>Upload completed workbook<input type="file" accept=".xlsx,.xls" onChange={loadExcel} disabled={busy || !schools.length} /></label>
        <span className="muted">Maximum 100 student rows per upload.</span>
      </div>
    </div>

    {showForm && <form className="panel form-grid" onSubmit={saveManual}>
      <div className="section-title-row"><h2>{draft.id ? 'Edit Report Card' : 'New Student Report Card'}</h2>
        {draft.id && <button type="button" className="secondary" onClick={() => setDraft(emptyReport(schoolId, academicYear, term))}>Cancel Edit</button>}</div>
      <div className="report-scope-grid">
        <label>Student Full Name<input required value={draft.student_name} onChange={e => setDraft({ ...draft, student_name: e.target.value })} placeholder="Student full name" /></label>
        <label>Year / Class<input required value={draft.class_name} onChange={e => setDraft({ ...draft, class_name: e.target.value })} placeholder="e.g. Year 3 or Primary 5" /></label>
        <label>Subject<input value="Mezzo Maths" disabled /></label>
        <label>Class Group (optional)<input value={draft.class_group ?? ''} onChange={e => setDraft({ ...draft, class_group: e.target.value })} placeholder="e.g. Marigold" /></label>
        <label>Student Ref (optional)<input value={draft.student_ref ?? ''} onChange={e => setDraft({ ...draft, student_ref: e.target.value })} placeholder="School ID, if available" /></label>
      </div>
      {assessmentFields.map(group => <div key={group.key} className="report-score-group">
        <h3>{group.title} <span className="hint">({group.count} scores, each out of {group.max})</span></h3>
        <div className="report-score-inputs">
          {Array.from({ length: group.count }, (_, i) =>
            <label key={i}>{group.title} {i+1}
              <input type="number" inputMode="decimal" step="0.01" min="0" max={group.max}
                required value={draft[group.key][i] || ''}
                onChange={e => editScore(group.key, i, e.target.value)} />
            </label>
          )}
        </div>
      </div>)}
      <div className="report-scope-grid">
        <label>Examination score (out of 100)<input required type="number" inputMode="decimal" step="0.01" min="0" max="100"
          value={draft.exam_score} onChange={e => setDraft({ ...draft, exam_score: e.target.value })} /></label>
        <label className="report-remarks">Teacher comment (optional)<textarea value={draft.remarks}
          onChange={e => setDraft({ ...draft, remarks: e.target.value })} placeholder="Comments on learning or progress" /></label>
      </div>
      <div className="report-totals">
        <div><span>Continuous raw</span><strong>{current ? `${marks(current.raw)} / 120` : '— / 120'}</strong></div>
        <div><span>Class score scaled</span><strong>{current ? `${marks(current.classOutOf50)} / 50` : '— / 50'}</strong></div>
        <div><span>Exam scaled</span><strong>{current ? `${marks(current.examOutOf50)} / 50` : '— / 50'}</strong></div>
        <div><span>Final score</span><strong>{current ? `${marks(current.total)} / 100` : '— / 100'}</strong></div>
        <div><span>Grade</span><strong>{current?.grade || '—'}</strong></div>
      </div>
      <div className="button-row">
        <button className="primary" disabled={busy || !schools.length}>{busy ? 'Saving...' : draft.id ? 'Update Report Card' : 'Save Report Card'}</button>
        <button type="button" className="secondary" disabled={!current || busy} onClick={() => printRows([draft])}>Preview / Download PDF</button>
        <button type="button" className="secondary" onClick={() => setDraft(emptyReport(schoolId, academicYear, term))}>Clear Form</button>
      </div>
    </form>}

    {imported.length > 0 && <div className="panel form-grid">
      <div className="section-title-row"><div><h2>Excel Upload Preview</h2><p className="hint">{imported.length} validated records. Existing matching records will be updated.</p></div>
        <div className="button-row"><button type="button" className="secondary" onClick={() => setImported([])}>Cancel Import</button>
          <button type="button" className="primary" disabled={busy} onClick={saveImported}>{busy ? 'Saving...' : `Save ${imported.length} Imported Records`}</button></div></div>
      <div className="table-card compact-table"><table><thead><tr><th>Student</th><th>Class</th><th>Class Group</th><th>Class /50</th><th>Exam /50</th><th>Final /100</th><th>Grade</th></tr></thead><tbody>
        {imported.map((row, i) => { const result = calculateReport(row)!; return <tr key={i}><td>{row.student_name}</td><td>{row.class_name}</td><td>{row.class_group || '—'}</td><td>{marks(result.classOutOf50)}</td><td>{marks(result.examOutOf50)}</td><td><strong>{marks(result.total)}</strong></td><td>{result.grade}</td></tr>; })}
      </tbody></table></div>
    </div>}

    <div className="panel form-grid">
      <div className="section-title-row"><div><h2>Saved Student Reports</h2><p className="hint">Search, edit, or generate a PDF for any saved student. Only your reports and administrator-accessible records are shown.</p></div>
        <button type="button" className="secondary" onClick={refreshSaved}>Refresh Records</button></div>
      <div className="report-scope-grid">
        <label>Search student / class / group / reference<input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search reports..." /></label>
        <div className="report-count"><span>Reports in selected term</span><strong>{filtered.length}</strong></div>
        <button type="button" className="primary" disabled={!filtered.length} onClick={() => printRows(filtered.slice(0, 100))}>Download {filtered.length > 100 ? 'First 100' : 'All'} as PDF</button>
      </div>
      <div className="table-card compact-table"><table><thead><tr><th>Student</th><th>Class</th><th>Class Group</th><th>Coursework /50</th><th>Exam /50</th><th>Final /100</th><th>Grade</th><th>Actions</th></tr></thead><tbody>
        {filtered.map(row => {
          const score = calculateReport(toDraft(row));
          return <tr key={row.id}><td><strong>{row.student_name}</strong></td><td>{row.class_name}</td><td>{row.class_group || '—'}</td>
            <td>{score ? marks(score.classOutOf50) : '-'}</td><td>{score ? marks(score.examOutOf50) : '-'}</td>
            <td><strong>{score ? marks(score.total) : '-'}</strong></td><td>{score?.grade || '-'}</td>
            <td><div className="button-row"><button className="secondary small-button" type="button" onClick={() => startEdit(row)}>Edit</button>
              <button className="primary small-button" type="button" onClick={() => printRows([row])}>PDF</button></div></td></tr>;
        })}
      </tbody></table></div>
      {!filtered.length && <div className="empty">No report cards found for this school, academic year and term.</div>}
    </div>
    <p className="hint">Grades: A = 80–100, B = 70–79.99, C = 60–69.99, D = 50–59.99, E = below 50. Report cards contain personal student data and should be shared only with authorised recipients.</p>
  </section>;
}
