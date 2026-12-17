-- Additional Mezzo Maths report-card metadata from the school report sample.
-- Run AFTER update-2026-12-01-report-cards.sql in the Staff Portal project.
-- Safe to re-run; preserves all existing scores and reports.

alter table public.student_report_cards
  add column if not exists class_group text,
  add column if not exists student_ref text;

-- Reports newly created by the app have a fixed subject of Mezzo Maths.
alter table public.student_report_cards
  alter column subject set default 'Mezzo Maths';

-- Optional class group and reference are displayed in the PDF and imported from Excel.
-- No school-generated reference is invented; blank values stay blank.


-- Ask Supabase PostgREST to refresh its schema cache after adding columns.
notify pgrst, 'reload schema';

-- Confirm both optional columns are available:
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'student_report_cards'
  and column_name in ('class_group', 'student_ref')
order by column_name;
