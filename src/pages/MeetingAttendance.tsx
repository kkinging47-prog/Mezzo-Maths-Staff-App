import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { distanceInMeters, getCurrentPosition } from '../lib/location';
import { downloadCsv } from '../lib/images';

interface StaffMeeting {
  id: string;
  title: string;
  description: string | null;
  location_name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  starts_at: string;
  ends_at: string;
  active: boolean;
  created_at: string;
}
interface MeetingCheckin {
  staff_id: string;
  meeting_id: string;
  checked_in_at: string;
  distance_m: number;
}
interface StaffMember {
  id: string;
  full_name: string | null;
  staff_no: string | null;
  position: string | null;
  email: string | null;
  role: string;
}
const ghFormTime = (addHours = 0) => new Date(Date.now() + addHours * 3600000).toISOString().slice(0, 16);
const newMeetingForm = () => ({
  title: '', description: '', location_name: '',
  latitude: '', longitude: '', radius_m: '150',
  starts_at: ghFormTime(), ends_at: ghFormTime(4),
});
function timeGhana(timestamp: string) {
  return new Intl.DateTimeFormat('en-GH', {
    timeZone: 'Africa/Accra', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(timestamp));
}
function meetingState(meeting: StaffMeeting) {
  const now = Date.now();
  return !meeting.active ? 'Closed' : now < new Date(meeting.starts_at).getTime()
    ? 'Not started' : now > new Date(meeting.ends_at).getTime() ? 'Ended' : 'Open for check-in';
}
function toGhanaTimestamp(value: string) {
  // The administrator's date/time inputs explicitly use Ghana time (GMT/UTC).
  return new Date(value + ':00Z').toISOString();
}

export function MeetingAttendance() {
  const { profile } = useAuth();
  const admin = profile?.role === 'admin';
  const [meetings, setMeetings] = useState<StaffMeeting[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [checkins, setCheckins] = useState<MeetingCheckin[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [form, setForm] = useState(newMeetingForm);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [setupMissing, setSetupMissing] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  const [gpsResult, setGpsResult] = useState<{ accuracy: number; distance: number } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  const selected = useMemo(() => meetings.find(m => m.id === selectedId) || null, [meetings, selectedId]);
  const checkinByStaff = useMemo(() => new Map(checkins.map(row => [row.staff_id, row])), [checkins]);
  const myCheckin = profile?.id ? checkinByStaff.get(profile.id) : undefined;
  const presentCount = admin ? staff.filter(person => checkinByStaff.has(person.id)).length : 0;
  const missingCount = admin ? Math.max(0, staff.length - presentCount) : 0;

  async function loadMeetings(chooseId?: string) {
    if (!profile) return;
    setLoading(true);
    try {
      // Keep closed and past meetings visible to staff so a previously scheduled
      // meeting doesn't silently vanish from their phone.
      const { data, error } = await supabase.from('staff_meetings')
        .select('*').order('starts_at', { ascending: false }).limit(100);
      if (error) throw error;
      const rows = (data || []) as StaffMeeting[];
      setMeetings(rows);
      setSelectedId(current => {
        const wanted = chooseId || current;
        return rows.some(row => row.id === wanted) ? wanted : (rows[0]?.id || '');
      });
      setSetupMissing(false);
      setErrorMessage('');
    } catch (error: any) {
      const missing = error?.code === '42P01' || error?.code === 'PGRST205'
        || error?.code === 'PGRST204' || String(error?.message || '').includes('staff_meetings');
      setSetupMissing(missing);
      setErrorMessage(missing
        ? 'Meeting Attendance needs its database setup. An administrator must run the meeting attendance SQL in the correct Supabase project before check-in works.'
        : error?.message || 'Could not load meetings.');
    } finally {
      setLoading(false);
    }
  }

  async function loadRegister(meetingId = selectedId) {
    if (!profile || !meetingId || setupMissing) {
      setCheckins([]);
      setStaff([]);
      return;
    }
    setRegisterLoading(true);
    try {
      const [checkinResult, staffResult] = await Promise.all([
        supabase.from('staff_meeting_checkins')
          .select('staff_id, meeting_id, checked_in_at, distance_m')
          .eq('meeting_id', meetingId).order('checked_in_at', { ascending: true }),
        admin ? supabase.from('profiles')
          .select('id,full_name,staff_no,email,position,role')
          .or('status.is.null,status.neq.left').order('full_name')
          : Promise.resolve({ data: [] as StaffMember[], error: null }),
      ]);
      if (checkinResult.error) throw checkinResult.error;
      if (staffResult.error) throw staffResult.error;
      setCheckins((checkinResult.data || []) as MeetingCheckin[]);
      setStaff((staffResult.data || []) as StaffMember[]);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Could not load the meeting attendance register.');
      setCheckins([]);
      setStaff([]);
    } finally {
      setRegisterLoading(false);
    }
  }

  useEffect(() => { loadMeetings(); }, [profile?.id, admin]);
  // iPhone users often return to a Home Screen web app without mounting it again.
  // Refresh from Supabase when the app becomes visible, online or focused.
  useEffect(() => {
    if (!profile?.id) return;
    const onVisible = () => { if (document.visibilityState === 'visible') void loadMeetings(); };
    const onFocus = () => { if (document.visibilityState === 'visible') void loadMeetings(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    const channel = supabase.channel('staff-meeting-attendance-refresh')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_meetings' }, () => { void loadMeetings(); })
      .subscribe();
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [profile?.id, admin]);
  useEffect(() => { loadRegister(selectedId); }, [selectedId, profile?.id, admin, setupMissing]);

  async function captureVenueGps() {
    setBusy(true);
    setErrorMessage('');
    try {
      const pos = await getCurrentPosition();
      setForm(prev => ({
        ...prev,
        latitude: pos.latitude.toFixed(7),
        longitude: pos.longitude.toFixed(7),
      }));
      setLocationNotice('Venue GPS captured. Estimated accuracy: ' + Math.round(pos.accuracy) + 'm. Check it before saving.');
    } catch (error: any) {
      setErrorMessage(error?.message || 'Unable to capture the meeting location.');
    } finally { setBusy(false); }
  }

  async function createMeeting(event: FormEvent) {
    event.preventDefault();
    if (!admin || !profile) return;
    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const radius = Number(form.radius_m);
    if (!form.latitude.trim() || !form.longitude.trim() ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      setErrorMessage('Set a valid meeting GPS location using the capture button or enter the latitude and longitude.');
      return;
    }
    if (!Number.isInteger(radius) || radius < 25 || radius > 2000) {
      setErrorMessage('The allowed check-in radius must be between 25 and 2,000 metres.');
      return;
    }
    const startsAt = toGhanaTimestamp(form.starts_at);
    const endsAt = toGhanaTimestamp(form.ends_at);
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setErrorMessage('The check-in closing time must be after the opening time.');
      return;
    }
    setBusy(true);
    setErrorMessage('');
    setMessage('');
    try {
      const { data, error } = await supabase.from('staff_meetings').insert({
        title: form.title.trim(),
        description: form.description.trim() || null,
        location_name: form.location_name.trim(),
        latitude, longitude, radius_m: radius,
        starts_at: startsAt, ends_at: endsAt,
        active: true, created_by: profile.id,
      }).select('id').single();
      if (error) throw error;
      setMessage('Meeting created. Staff can check in using their portal accounts during the scheduled window.');
      setForm(newMeetingForm());
      setLocationNotice('');
      await loadMeetings(data?.id);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Unable to create meeting.');
    } finally { setBusy(false); }
  }

  async function testMeetingGps() {
    if (!selected || !profile) return;
    setGpsBusy(true);
    setGpsResult(null);
    setErrorMessage('');
    try {
      const pos = await getCurrentPosition();
      const distance = distanceInMeters(pos.latitude, pos.longitude, selected.latitude, selected.longitude);
      setGpsResult({ accuracy: Math.round(pos.accuracy), distance });
      if (pos.accuracy > 250) {
        setErrorMessage('GPS accuracy is about ' + Math.round(pos.accuracy)
          + 'm, which is too imprecise to verify this check-in. On iPhone, enable Precise Location for Safari Websites, then move near a window or outdoors and try again.');
      } else if (distance > selected.radius_m) {
        setErrorMessage('Your phone reports you are ' + distance + 'm from the saved meeting venue (allowed ' +
          selected.radius_m + 'm). Ask the administrator to verify the venue GPS pin if you are physically there.');
      } else {
        setMessage('Your phone GPS is ready: estimated accuracy ' + Math.round(pos.accuracy) +
          'm, about ' + distance + 'm from the venue. Tap Check In to record your arrival.');
      }
    } catch (error: any) {
      setErrorMessage(error?.message || 'Location cannot be obtained. Check phone and website location permissions.');
    } finally { setGpsBusy(false); }
  }

  async function checkIn() {
    if (!selected || !profile || myCheckin) return;
    setBusy(true);
    setMessage('');
    setErrorMessage('');
    try {
      const gps = await getCurrentPosition();
      const distance = distanceInMeters(gps.latitude, gps.longitude, selected.latitude, selected.longitude);
      setGpsResult({ accuracy: Math.round(gps.accuracy), distance });
      if (gps.accuracy > 250) {
        throw new Error('Your device reports GPS accuracy of about ' + Math.round(gps.accuracy) +
          'm; the attendance database requires 250m or better. Enable Precise Location for Safari Websites and retry near a window or outdoors.');
      }
      if (distance > selected.radius_m) {
        throw new Error('Your GPS position is about ' + distance + 'm from the saved venue, outside its ' +
          selected.radius_m + 'm radius. If you are at the meeting, ask the administrator to verify the venue location and radius.');
      }
      const { data, error } = await supabase.from('staff_meeting_checkins').insert({
        meeting_id: selected.id,
        staff_id: profile.id,
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy_m: gps.accuracy,
      }).select('checked_in_at, distance_m').single();
      if (error) {
        if (error.code === '23505') {
          setMessage('Your attendance was already recorded for this meeting.');
          await loadRegister(selected.id);
          return;
        }
        throw error;
      }
      setMessage('Check-in successful. Recorded at ' + timeGhana(data.checked_in_at) +
        ' Ghana time (' + data.distance_m + 'm from venue).');
      await loadRegister(selected.id);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Check-in failed. Confirm GPS permission and try again.');
    } finally { setBusy(false); }
  }

  async function setMeetingActive(active: boolean) {
    if (!admin || !selected) return;
    if (!active && !window.confirm('Close check-in for "' + selected.title + '"? Existing attendance records will be kept.')) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const { error } = await supabase.from('staff_meetings')
        .update({ active }).eq('id', selected.id);
      if (error) throw error;
      setMessage(active ? 'Meeting reopened within its scheduled time window.' : 'Meeting closed. Attendance records remain saved.');
      await loadMeetings(selected.id);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Could not update meeting.');
    } finally { setBusy(false); }
  }

  async function extendMeetingCheckin() {
    if (!admin || !selected) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const newEnd = new Date(Math.max(Date.now(), new Date(selected.ends_at).getTime()) + 60 * 60 * 1000).toISOString();
      const { error } = await supabase.from('staff_meetings')
        .update({ ends_at: newEnd, active: true }).eq('id', selected.id);
      if (error) throw error;
      setMessage('Check-in extended until ' + timeGhana(newEnd) + ' Ghana time. Ask staff to tap Refresh.');
      await loadMeetings(selected.id);
    } catch (error: any) {
      setErrorMessage(error?.message || 'Unable to extend meeting check-in.');
    } finally { setBusy(false); }
  }

  function exportMeetingCsv() {
    if (!admin || !selected) return;
    const rows = staff.map(person => {
      const attendance = checkinByStaff.get(person.id);
      return {
        meeting: selected.title,
        venue: selected.location_name,
        meeting_start_ghana: timeGhana(selected.starts_at),
        staff: person.full_name || person.email || person.id,
        staff_number: person.staff_no || '',
        position: person.position || '',
        attendance: attendance ? 'Checked in' : 'Not checked in',
        checkin_ghana_time: attendance ? timeGhana(attendance.checked_in_at) : '',
        distance_from_venue_m: attendance ? attendance.distance_m : '',
      };
    });
    downloadCsv('mezzo-meeting-attendance-' + selected.starts_at.slice(0, 10) + '.csv', rows);
  }

  return <section>
    <div className="page-header">
      <div>
        <h1>Meeting Attendance</h1>
        <p>Staff check in at the meeting venue using their own login and phone GPS. Date and check-in time are saved automatically.</p>
      </div>
      <div className="button-row">
        <button type="button" className="secondary" disabled={loading || registerLoading || busy}
          onClick={async () => { await loadMeetings(); await loadRegister(); }}>Refresh Meetings</button>
        <button type="button" className="small-button" onClick={() => window.location.reload()}>Reload Latest App</button>
      </div>
    </div>

    {message && <div className="status success" role="status">{message}</div>}
    {errorMessage && <div className="status error" role="alert">{errorMessage}</div>}
    <div className="status info">
      <strong>On iPhone:</strong> Open this page in Safari, sign in, and allow location access.
      In Settings → Privacy &amp; Security → Location Services → Safari Websites, allow location while using
      and turn on Precise Location. If the home-screen shortcut does not show Meeting Attendance,
      open <strong>staff.mezzomaths.org/meeting-attendance</strong> directly in Safari and reload the app.
    </div>}

    {admin && <form className="panel form-grid" onSubmit={createMeeting}>
      <h2>Create an In-Person Staff Meeting</h2>
      <p className="hint">Use the GPS button while standing at the meeting venue, or enter its coordinates. All times below are Ghana time (GMT). The check-in window is the opening and closing time you set.</p>
      <div className="grid two">
        <label>Meeting title<input required maxLength={200} value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Staff General Meeting" /></label>
        <label>Venue / location name<input required maxLength={240} value={form.location_name}
          onChange={e => setForm({ ...form, location_name: e.target.value })} placeholder="Mezzo Maths Office, Accra" /></label>
        <label>Check-in opens (Ghana time)<input required type="datetime-local" value={form.starts_at}
          onChange={e => setForm({ ...form, starts_at: e.target.value })} /></label>
        <label>Check-in closes (Ghana time)<input required type="datetime-local" value={form.ends_at}
          onChange={e => setForm({ ...form, ends_at: e.target.value })} /></label>
        <label>Venue latitude<input required inputMode="decimal" value={form.latitude}
          onChange={e => setForm({ ...form, latitude: e.target.value })} placeholder="5.6037" /></label>
        <label>Venue longitude<input required inputMode="decimal" value={form.longitude}
          onChange={e => setForm({ ...form, longitude: e.target.value })} placeholder="-0.1870" /></label>
        <label>Allowed radius (metres)<input required type="number" min={25} max={2000} step={1}
          value={form.radius_m} onChange={e => setForm({ ...form, radius_m: e.target.value })} /></label>
      </div>
      <button type="button" className="secondary" disabled={busy} onClick={captureVenueGps}>Use My Current GPS as Meeting Venue</button>
      {locationNotice && <p className="status info">{locationNotice}</p>}
      <label>Optional meeting details<textarea value={form.description}
        onChange={e => setForm({ ...form, description: e.target.value })} /></label>
      <button className="primary" disabled={busy || setupMissing}>{busy ? 'Saving...' : 'Create Meeting & Enable Check-In'}</button>
    </form>}

    <div className="panel form-grid">
      <h2>{admin ? 'Manage Meeting Attendance' : 'Check In to a Meeting'}</h2>
      {loading && <p className="hint">Loading meetings...</p>}
      {!loading && meetings.length === 0 && !setupMissing && <div className="status info">
        No meeting records are visible to this account. Tap Refresh Meetings to check again.
        If the administrator can see a meeting but staff cannot, ask the administrator to verify the meeting's
        database access policy.
      </div>}}
      {meetings.length > 0 && <>
        <label>Select meeting
          <select value={selectedId} onChange={event => { setSelectedId(event.target.value); setMessage(''); setErrorMessage(''); }}>
            {meetings.map(meeting => <option key={meeting.id} value={meeting.id}>
              {meeting.title} — {timeGhana(meeting.starts_at)}{meeting.active ? '' : ' (Closed)'}
            </option>)}
          </select>
        </label>
        {selected && <>
          <div className="approval-card">
            <strong>{selected.title}</strong>
            <span><strong>Venue:</strong> {selected.location_name}</span>
            <span><strong>Opens:</strong> {timeGhana(selected.starts_at)}</span>
            <span><strong>Closes:</strong> {timeGhana(selected.ends_at)}</span>
            <span><strong>Location radius:</strong> {selected.radius_m} metres</span>
            <span><strong>Status:</strong> {meetingState(selected)}</span>
            {selected.description && <span>{selected.description}</span>}
          </div>
          {selected && meetingState(selected) !== 'Open for check-in' && !myCheckin &&
            <div className="status info">This meeting is visible, but check-in is {meetingState(selected).toLowerCase()}.
              {admin ? ' You can reopen the meeting or extend its check-in window below.' :
              ' Ask the meeting administrator to reopen or extend check-in if attendance is still being taken.'}
            </div>}
          {myCheckin ? <p className="status success">
            Your attendance was recorded at <strong>{timeGhana(myCheckin.checked_in_at)}</strong> Ghana time,
            {myCheckin.distance_m}m from the venue.
          </p> : <p className="hint">Sign in with your personal staff account and enable location access. Your device must be inside the meeting radius when you check in.</p>}
          {!myCheckin && <div className="button-row">
            <button type="button" className="secondary" disabled={gpsBusy || busy}
              onClick={testMeetingGps}>{gpsBusy ? 'Checking GPS...' : 'Test My GPS & Location'}</button>
          </div>}
          {gpsResult && <p className="hint">Device accuracy: approximately {gpsResult.accuracy}m.
            Distance to saved venue: approximately {gpsResult.distance}m (allowed radius: {selected.radius_m}m).</p>}
          <button className="primary" type="button" disabled={busy || gpsBusy || !!myCheckin || meetingState(selected) !== 'Open for check-in'}
            onClick={checkIn}>{busy ? 'Checking GPS and saving attendance...' : myCheckin ? 'Attendance Already Recorded' : 'Check In — Record My Arrival'}</button>
          {admin && <div className="button-row">
            <button type="button" className="secondary" disabled={busy} onClick={() => setMeetingActive(!selected.active)}>
              {selected.active ? 'Close This Meeting' : 'Reopen Meeting'}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={extendMeetingCheckin}>
              Extend Check-In by 1 Hour
            </button>
          </div>
        </>}
      </>}
    </div>

    {admin && selected && <div className="panel">
      <div className="section-title-row">
        <div><h2>Staff Attendance Register</h2>
          <p className="hint">Staff who checked in appear with their server-recorded arrival time. Staff with no check-in are listed separately.</p>
        </div>
        <button className="primary" type="button" disabled={registerLoading} onClick={exportMeetingCsv}>Download CSV</button>
      </div>
      <div className="grid three">
        <div className="metric-card"><span>Expected Staff</span><strong>{staff.length}</strong></div>
        <div className="metric-card"><span>Checked In</span><strong>{presentCount}</strong></div>
        <div className="metric-card"><span>Not Checked In</span><strong>{missingCount}</strong></div>
      </div>
      {registerLoading && <p className="hint">Loading attendance register...</p>}
      <div className="table-card compact-table"><table>
        <thead><tr><th>Staff</th><th>Staff No.</th><th>Position</th><th>Status</th><th>Arrival (Ghana time)</th><th>Distance</th></tr></thead>
        <tbody>{staff.map(person => {
          const attendance = checkinByStaff.get(person.id);
          return <tr key={person.id}>
            <td>{person.full_name || person.email || 'Staff'}</td>
            <td>{person.staff_no || '-'}</td>
            <td>{person.position || '-'}</td>
            <td><span className={'pill ' + (attendance ? 'approved' : '')}>{attendance ? 'Checked in' : 'Not checked in'}</span></td>
            <td>{attendance ? timeGhana(attendance.checked_in_at) : '-'}</td>
            <td>{attendance ? attendance.distance_m + 'm' : '-'}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <p className="hint">GPS presence helps verify arrival but cannot entirely prevent spoofed device location. Only one check-in is saved per staff member per meeting.</p>
    </div>}
  </section>;
}
