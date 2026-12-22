-- Mezzo Staff Portal: staff meeting attendance with GPS and server timestamps.
-- Run once in the correct Staff Portal Supabase SQL editor.
-- Existing video meetings and school attendance records remain unchanged.
CREATE SCHEMA IF NOT EXISTS mezzo_private;
REVOKE ALL ON SCHEMA mezzo_private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.staff_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 200),
  description text,
  location_name text NOT NULL CHECK (length(trim(location_name)) BETWEEN 2 AND 240),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_m integer NOT NULL DEFAULT 150 CHECK (radius_m BETWEEN 25 AND 2000),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_meeting_times CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS public.staff_meeting_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES public.staff_meetings(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m double precision NOT NULL CHECK (accuracy_m > 0 AND accuracy_m <= 250),
  distance_m integer NOT NULL DEFAULT 0 CHECK (distance_m >= 0),
  UNIQUE (meeting_id, staff_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_meetings_start ON public.staff_meetings(starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_meeting_checkins_meeting_time ON public.staff_meeting_checkins(meeting_id, checked_in_at);

ALTER TABLE public.staff_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_meeting_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_meetings_read" ON public.staff_meetings;
CREATE POLICY "staff_meetings_read" ON public.staff_meetings
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "staff_meetings_admin_insert" ON public.staff_meetings;
CREATE POLICY "staff_meetings_admin_insert" ON public.staff_meetings
  FOR INSERT TO authenticated WITH CHECK (public.is_admin() AND created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "staff_meetings_admin_update" ON public.staff_meetings;
CREATE POLICY "staff_meetings_admin_update" ON public.staff_meetings
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "staff_meeting_checkins_read" ON public.staff_meeting_checkins;
CREATE POLICY "staff_meeting_checkins_read" ON public.staff_meeting_checkins
  FOR SELECT TO authenticated USING (staff_id = (SELECT auth.uid()) OR public.is_admin());
DROP POLICY IF EXISTS "staff_meeting_checkins_insert" ON public.staff_meeting_checkins;
CREATE POLICY "staff_meeting_checkins_insert" ON public.staff_meeting_checkins
  FOR INSERT TO authenticated WITH CHECK (staff_id = (SELECT auth.uid()));

-- These explicit grants make Data API access work under opt-in grant settings.
-- Client cannot edit/remove check-ins. Database trigger controls timestamps, distance and eligibility.
REVOKE ALL ON public.staff_meetings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.staff_meeting_checkins FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.staff_meetings TO authenticated;
GRANT SELECT, INSERT ON public.staff_meeting_checkins TO authenticated;

CREATE OR REPLACE FUNCTION mezzo_private.validate_meeting_checkin()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_meeting public.staff_meetings%ROWTYPE;
  v_a double precision;
  v_user uuid;
BEGIN
  v_user := auth.uid();
  IF v_user IS NULL OR new.staff_id IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'You must sign in as the staff member checking in.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_user AND COALESCE(p.status, 'active') = 'active'
  ) THEN
    RAISE EXCEPTION 'Your staff account is not active.';
  END IF;

  SELECT * INTO v_meeting FROM public.staff_meetings WHERE id = new.meeting_id;
  IF NOT FOUND OR NOT v_meeting.active THEN
    RAISE EXCEPTION 'This meeting is unavailable or closed.';
  END IF;
  IF now() < v_meeting.starts_at OR now() > v_meeting.ends_at THEN
    RAISE EXCEPTION 'Meeting check-in is not open at this time.';
  END IF;
  IF new.latitude IS NULL OR new.longitude IS NULL
    OR NOT (new.latitude BETWEEN -90 AND 90 AND new.longitude BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'A valid device GPS location is required.';
  END IF;
  IF new.accuracy_m IS NULL OR new.accuracy_m <= 0 OR new.accuracy_m > 250 THEN
    RAISE EXCEPTION 'GPS accuracy is too low. Move to an open space and try again.';
  END IF;

  v_a := power(sin(radians(new.latitude - v_meeting.latitude) / 2), 2)
    + cos(radians(v_meeting.latitude)) * cos(radians(new.latitude))
    * power(sin(radians(new.longitude - v_meeting.longitude) / 2), 2);
  new.distance_m := round(6371000.0 * 2 * asin(sqrt(LEAST(1.0, GREATEST(0.0, v_a)))))::integer;
  IF new.distance_m > v_meeting.radius_m THEN
    RAISE EXCEPTION 'You are % metres from the venue. Check-in requires being within % metres.',
      new.distance_m, v_meeting.radius_m;
  END IF;

  -- Never trust timestamps or computed distances supplied by the browser.
  new.checked_in_at := now();
  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION mezzo_private.validate_meeting_checkin() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS validate_staff_meeting_checkin ON public.staff_meeting_checkins;
CREATE TRIGGER validate_staff_meeting_checkin
  BEFORE INSERT ON public.staff_meeting_checkins
  FOR EACH ROW EXECUTE FUNCTION mezzo_private.validate_meeting_checkin();

-- Tell PostgREST to pick up the new tables and policies promptly.
NOTIFY pgrst, 'reload schema';

-- Verify installation without creating attendance records.
SELECT
  to_regclass('public.staff_meetings') IS NOT NULL AS meeting_table_ready,
  to_regclass('public.staff_meeting_checkins') IS NOT NULL AS checkin_table_ready,
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'validate_staff_meeting_checkin' AND NOT tgisinternal
  ) AS location_and_time_check_ready;
