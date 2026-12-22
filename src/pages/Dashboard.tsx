import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Comment, CompanyPost, Profile } from '../types';
import { StatusMessage } from '../components/StatusMessage';
import { QuickAttendance } from '../components/QuickAttendance';
import { TopUsers } from '../components/TopUsers';
import { FloatingTeacherPost } from '../components/FloatingTeacherPost';
import { PostShareButtons } from '../components/PostShareButtons';
import { DeductionSummary } from '../components/DeductionSummary';

const WEEKLY_REPORT_POINTS = 20;
interface ScoreRow { staff_id: string; name: string; present: number; absent: number; reports: number; attendancePoints: number; reportPoints: number; score: number; }
function initials(name?: string | null, email?: string | null) { const source = name || email || 'Staff'; return source.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'S'; }

export function Dashboard() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [posts, setPosts] = useState<CompanyPost[]>([]);
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [newComment, setNewComment] = useState<Record<string, string>>({});
  const [scoreboard, setScoreboard] = useState<ScoreRow[]>([]);
  const [salaryDate, setSalaryDate] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [term, setTerm] = useState('Term 1');
  const [hasTimetable, setHasTimetable] = useState(true);
  const [message, setMessage] = useState('');

  async function loadPosts() {
    const { data, error } = await supabase.from('company_posts').select('*, profiles(full_name,email)').is('archived_at', null).order('created_at', { ascending: false }).limit(30);
    if (error) setMessage(error.message); else setPosts((data || []) as CompanyPost[]);
  }
  async function loadComments(postIds: string[]) {
    if (!postIds.length) { setComments({}); return; }
    const { data } = await supabase.from('post_comments').select('*, profiles(full_name,email)').in('post_id', postIds).order('created_at', { ascending: true });
    const grouped: Record<string, Comment[]> = {};
    (data || []).forEach((comment: any) => { grouped[comment.post_id] ||= []; grouped[comment.post_id].push(comment as Comment); });
    setComments(grouped);
  }
  async function loadScoreboard() {
    const since = new Date();
    since.setDate(since.getDate() - 6);
    const date = since.toISOString().slice(0, 10);
    const [{ data: profiles }, { data: attendance }, { data: reports }] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, status, role').neq('status', 'left').neq('role', 'admin'),
      supabase.from('attendance').select('staff_id, work_date, status').gte('work_date', date),
      supabase.from('weekly_reports').select('staff_id, week_ending').gte('week_ending', date),
    ]);
    const rows = ((profiles || []) as Profile[]).filter((person) => person.role !== 'admin').map((person) => {
      const records = (attendance || []).filter((row: any) => row.staff_id === person.id);
      const present = new Set(records.filter((row: any) => row.status !== 'absent').map((row: any) => row.work_date)).size;
      const absent = records.filter((row: any) => row.status === 'absent').length;
      const reportWeeks = new Set((reports || []).filter((row: any) => row.staff_id === person.id).map((row: any) => row.week_ending)).size;
      const attendancePoints = present * 10 - absent * 3;
      const reportPoints = reportWeeks * WEEKLY_REPORT_POINTS;
      return { staff_id: person.id, name: person.full_name || person.email || 'Staff', present, absent, reports: reportWeeks, attendancePoints, reportPoints, score: attendancePoints + reportPoints };
    }).sort((a, b) => b.score - a.score || b.reportPoints - a.reportPoints || b.present - a.present);
    setScoreboard(rows);
  }
  async function loadSettings() {
    const { data } = await supabase.from('company_settings').select('key,value').in('key', ['salary_pay_date', 'current_academic_year', 'current_term']);
    const settings = Object.fromEntries((data || []).map((row: any) => [row.key, row.value]));
    setSalaryDate(settings.salary_pay_date || ''); setAcademicYear(settings.current_academic_year || '2026/2027'); setTerm(settings.current_term || 'Term 1');
  }
  async function loadTimetableStatus() {
    if (!profile?.id || isAdmin) { setHasTimetable(true); return; }
    const { count, error } = await supabase.from('staff_timetables').select('id', { count: 'exact', head: true }).eq('staff_id', profile.id);
    if (!error) setHasTimetable(Number(count || 0) > 0);
  }
  useEffect(() => { loadPosts(); loadScoreboard(); loadSettings(); }, []);
  useEffect(() => { loadTimetableStatus(); }, [profile?.id, isAdmin]);
  useEffect(() => { loadComments(posts.map((post) => post.id)); }, [posts]);
  useEffect(() => {
    const channel = supabase.channel('company-dashboard-feed').on('postgres_changes', { event: '*', schema: 'public', table: 'company_posts' }, loadPosts).on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, loadPosts).on('postgres_changes', { event: '*', schema: 'public', table: 'weekly_reports' }, loadScoreboard).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);
  async function submitComment(event: FormEvent, postId: string) {
    event.preventDefault();
    const body = newComment[postId]?.trim();
    if (!body || !profile) return;
    const { error } = await supabase.from('post_comments').insert({ post_id: postId, body, author_id: profile.id });
    if (error) setMessage(error.message); else { setNewComment((prev) => ({ ...prev, [postId]: '' })); await loadPosts(); }
  }

  return <section>
    <div className="page-header"><div><h1>Company Dashboard</h1><p>Updates, announcements, attendance and staff comments.</p></div></div>
    <StatusMessage message={message} type="error" />
    <div className="panel">
      <div className="section-title-row">
        <div>
          <h2>Staff Meeting Attendance</h2>
          <p className="hint">Attending a staff meeting? Open the meeting check-in page. On iPhone, enable Safari's Precise Location and use the Refresh Meetings button if the meeting is not visible.</p>
        </div>
        <Link to="/meeting-attendance" className="primary">Open Meeting Check-In</Link>
      </div>
    </div>

    {!isAdmin && !hasTimetable && <div className="status warning timetable-warning"><strong>Timetable needed.</strong><br />Please update your weekly school timetable. Your first week is deduction-free, but after that, attendance deductions can be created from your timetable days. <Link to="/timetable">Update timetable now</Link>.</div>}

    <h2>Latest Updates</h2>
    <div className="feed dashboard-updates-first">
      {posts.length === 0 && <div className="empty">No company updates posted yet.</div>}
      {posts.map((post) => <article id={`post-${post.id}`} key={post.id} className={`post priority-${post.priority}`}><div className="post-head"><div><strong>{post.title}</strong><span>{new Date(post.created_at).toLocaleString()}</span></div><em>{post.priority}</em></div><p>{post.body}</p>{post.image_url && <div className="post-image-card"><img src={post.image_url} alt={post.title} /><a className="download-link" href={post.image_url} download={`${post.title.replace(/[^a-z0-9]+/gi, '-')}.jpg`}>Download JPG</a></div>}<PostShareButtons post={post} /><div className="comments">{(comments[post.id] || []).map((comment) => <div key={comment.id} className="comment"><strong>{comment.profiles?.full_name || 'Staff'}:</strong> {comment.body}</div>)}<form className="comment-form" onSubmit={(event) => submitComment(event, post.id)}><input placeholder="Write a comment..." value={newComment[post.id] || ''} onChange={(e) => setNewComment((prev) => ({ ...prev, [post.id]: e.target.value }))} /><button>Comment</button></form></div></article>)}
    </div>

    <div className="grid two">{!isAdmin && <QuickAttendance />}<div className="panel dashboard-profile-card">{profile?.photo_url ? <img className="staff-avatar" src={profile.photo_url} alt="Staff profile" /> : <div className="staff-avatar placeholder">{initials(profile?.full_name, profile?.email)}</div>}<div><h2>Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}</h2><p className="muted">{profile?.position || 'Staff'} · {profile?.department || 'Department not set'}</p><p><strong>Academic Year:</strong> {academicYear} · {term}<br /><strong>Staff No:</strong> {profile?.staff_no || 'Not set'}<br /><strong>Salary Pay Date:</strong> {salaryDate ? new Date(salaryDate).toLocaleDateString() : 'Not announced'}</p>{isAdmin && <p className="status info">Admin accounts are exempted from attendance check-in and salary deductions.</p>}</div></div></div>
    {!isAdmin && <DeductionSummary profile={profile} />}
    <TopUsers />
    <div className="panel"><h2>Weekly Staff Points</h2><p className="hint">Point rule: +10 for each present attendance day, -3 for absence, and +{WEEKLY_REPORT_POINTS} for each weekly report submitted. Admin accounts are not included.</p><div className="table-card compact-table"><table><thead><tr><th>Rank</th><th>Staff</th><th>Present Days</th><th>Absent</th><th>Reports</th><th>Report Points</th><th>Total Score</th></tr></thead><tbody>{scoreboard.map((row, index) => <tr key={row.staff_id}><td>{index + 1}</td><td>{row.name}</td><td>{row.present}</td><td>{row.absent}</td><td>{row.reports}</td><td><strong>{row.reportPoints}</strong></td><td><strong>{row.score}</strong></td></tr>)}</tbody></table></div></div>
    <FloatingTeacherPost profile={profile} onPosted={loadPosts} />
  </section>;
}
