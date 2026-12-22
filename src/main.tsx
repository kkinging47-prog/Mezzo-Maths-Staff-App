import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { ProtectedRoute } from './components/ProtectedRoute';
import { FinanceProtected } from './components/FinanceProtected';
import { Layout } from './components/Layout';
import { AppInstallPrompt } from './components/AppInstallPrompt';
import { RealtimeNotifications } from './components/RealtimeNotifications';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Attendance } from './pages/Attendance';
import { ProfilePage } from './pages/ProfilePage';
import { WeeklyReport } from './pages/WeeklyReport';
import { Documents } from './pages/Documents';
import { Meetings } from './pages/Meetings';
import { MeetingAttendance } from './pages/MeetingAttendance';
import { Timetable } from './pages/Timetable';
import { SupervisorReport } from './pages/SupervisorReport';
import { Marketing } from './pages/Marketing';
import { Messages } from './pages/Messages';
import { Queries } from './pages/Queries';
import { Handbook } from './pages/Handbook';
import { Deductions } from './pages/Deductions';
import { Loans } from './pages/Loans';
import { CreditUnion } from './pages/CreditUnion';
import { PayrollAdmin } from './pages/PayrollAdmin';
import { FinanceAdmin } from './pages/FinanceAdmin';
import { FinanceAccess } from './pages/FinanceAccess';
import { FileAnalyzer } from './pages/FileAnalyzer';
import { SchoolSettings } from './pages/SchoolSettings';
import { WorkbookOrders } from './pages/WorkbookOrders';
import { StaffDetails } from './pages/StaffDetails';
import { BirthdayCards } from './pages/BirthdayCards';
import { ReportSummary } from './pages/ReportSummary';
import { ReportCards } from './pages/ReportCards';
import { AdminDocuments } from './pages/AdminDocuments';
import { AdminSettings } from './pages/AdminSettings';
import { Admin } from './pages/Admin';
import { BulkSms } from './pages/BulkSms';
import './styles.css';
import './extra.css';
import './responsive-fixes.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <AppInstallPrompt />
        <RealtimeNotifications />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/attendance" element={<Attendance />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/reports" element={<WeeklyReport />} />
            <Route path="/report-cards" element={<ReportCards />} />
            <Route path="/timetable" element={<Timetable />} />
            <Route path="/supervisor-report" element={<SupervisorReport />} />
            <Route path="/marketing" element={<Marketing />} />
            <Route path="/messages" element={<Messages />} />
            <Route path="/queries" element={<Queries />} />
            <Route path="/handbook" element={<Handbook />} />
            <Route path="/deductions" element={<Deductions />} />
            <Route path="/loans" element={<Loans />} />
            <Route path="/credit-union" element={<CreditUnion />} />
            <Route path="/payroll" element={<ProtectedRoute adminOnly><PayrollAdmin /></ProtectedRoute>} />
            <Route path="/finance-admin" element={<FinanceProtected><FinanceAdmin /></FinanceProtected>} />
            <Route path="/finance-access" element={<ProtectedRoute adminOnly><FinanceAccess /></ProtectedRoute>} />
            <Route path="/file-analyzer" element={<ProtectedRoute adminOnly><FileAnalyzer /></ProtectedRoute>} />
            <Route path="/school-settings" element={<ProtectedRoute adminOnly><SchoolSettings /></ProtectedRoute>} />
            <Route path="/staff-details" element={<ProtectedRoute adminOnly><StaffDetails /></ProtectedRoute>} />
            <Route path="/birthday-cards" element={<ProtectedRoute adminOnly><BirthdayCards /></ProtectedRoute>} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/meetings" element={<Meetings />} />
            <Route path="/meeting-attendance" element={<MeetingAttendance />} />
            <Route path="/workbooks" element={<WorkbookOrders />} />
            <Route path="/report-summary" element={<ProtectedRoute adminOnly><ReportSummary /></ProtectedRoute>} />
            <Route path="/admin-documents" element={<ProtectedRoute adminOnly><AdminDocuments /></ProtectedRoute>} />
            <Route path="/admin-settings" element={<ProtectedRoute adminOnly><AdminSettings /></ProtectedRoute>} />
            <Route path="/bulk-sms" element={<ProtectedRoute adminOnly><BulkSms /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute adminOnly><Admin /></ProtectedRoute>} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
