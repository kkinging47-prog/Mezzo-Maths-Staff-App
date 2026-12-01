-- Mezzo Maths Staff Portal: Student Report Card Generator
-- Run in the SAME Supabase project used by staff.mezzomaths.org.
-- This creates report-card storage and limits staff to assigned schools.
-- No existing attendance, payroll, student or finance tables are modified.

create table if not exists public.student_report_cards (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id),
  school_id uuid not null references public.schools(id),
  student_name text not null,
  class_name text not null,
  subject text not null default 'Mathematics',
  academic_year text not null,
  term text not null,
  class_scores numeric(6,2)[] not null,
  homework_scores numeric(6,2)[] not null,
  test_scores numeric(6,2)[] not null,
  exam_score numeric(6,2) not null,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_report_cards_student_name_check check (length(trim(student_name)) between 1 and 180),
  constraint student_report_cards_class_check check (length(trim(class_name)) between 1 and 100),
  constraint student_report_cards_subject_check check (length(trim(subject)) between 1 and 100),
  constraint student_report_cards_year_check check (length(trim(academic_year)) between 1 and 30),
  constraint student_report_cards_term_check check (term in ('Term 1','Term 2','Term 3')),
  constraint student_report_cards_class_scores_check check (
    cardinality(class_scores) = 4
    and class_scores[1] between 0 and 10 and class_scores[2] between 0 and 10
    and class_scores[3] between 0 and 10 and class_scores[4] between 0 and 10
  ),
  constraint student_report_cards_homework_scores_check check (
    cardinality(homework_scores) = 4
    and homework_scores[1] between 0 and 10 and homework_scores[2] between 0 and 10
    and homework_scores[3] between 0 and 10 and homework_scores[4] between 0 and 10
  ),
  constraint student_report_cards_test_scores_check check (
    cardinality(test_scores) = 2
    and test_scores[1] between 0 and 20 and test_scores[2] between 0 and 20
  ),
  constraint student_report_cards_exam_check check (exam_score between 0 and 100)
);

create index if not exists idx_student_report_cards_school_term
  on public.student_report_cards (school_id, academic_year, term, updated_at desc);
create index if not exists idx_student_report_cards_author
  on public.student_report_cards (created_by, updated_at desc);

alter table public.student_report_cards enable row level security;
grant select, insert, update on public.student_report_cards to authenticated;

-- Teachers may see their own reports. Administrators may see all reports.
drop policy if exists "student_report_cards_select" on public.student_report_cards;
create policy "student_report_cards_select"
on public.student_report_cards for select to authenticated
using (
  created_by = (select auth.uid())
  or exists (select 1 from public.profiles p
             where p.id = (select auth.uid()) and p.role = 'admin')
);

-- Teachers may save a report only for a school to which they are assigned.
drop policy if exists "student_report_cards_insert" on public.student_report_cards;
create policy "student_report_cards_insert"
on public.student_report_cards for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (
    exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
    or exists (select 1 from public.staff_school_assignments a
               where a.staff_id = (select auth.uid()) and a.school_id = student_report_cards.school_id)
  )
);

-- Staff may revise their own reports; admins can correct any report.
drop policy if exists "student_report_cards_update" on public.student_report_cards;
create policy "student_report_cards_update"
on public.student_report_cards for update to authenticated
using (
  created_by = (select auth.uid())
  or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
)
with check (
  (
    created_by = (select auth.uid())
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
  )
  and (
    exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
    or exists (select 1 from public.staff_school_assignments a
               where a.staff_id = (select auth.uid()) and a.school_id = student_report_cards.school_id)
  )
);

-- Security: no delete policy for ordinary staff. Records should be corrected rather than destroyed.
-- Verification (run separately if needed):
-- select column_name, data_type from information_schema.columns
-- where table_schema = 'public' and table_name = 'student_report_cards';
