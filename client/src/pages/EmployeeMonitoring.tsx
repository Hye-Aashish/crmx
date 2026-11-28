import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Users2,
  UserPlus,
  UserCheck,
  Clock,
  CheckCircle2,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  CheckSquare,
  AlertTriangle,
  Calendar,
  CalendarCheck,
  Search,
  Filter,
  RotateCcw,
  Download,
  FileSpreadsheet,
  FileText,
  Radio,
  ChevronDown,
  Check,
  Plus,
  X,
  ArrowRight,
  Sliders,
  Trash2
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  ActivityTimelineItem,
  AuthorizedEmployee,
  EmployeeMetric,
  EmployeeOverviewStats,
  FunnelStage,
  LeadSource,
  ScoreWeights,
  TaskItem
} from '../types';
import { EmployeeCharts } from '../components/EmployeeCharts';
import { EmployeeDetailModal } from '../components/EmployeeDetailModal';
import {
  exportEmployeeReportCsv,
  exportEmployeeReportExcel,
  exportEmployeeReportPdf
} from '../utils/exportReports';

const parseTs = (val?: string | null) => {
  if (!val) return null;
  const s = String(val).trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtDateTime = (val?: string | null) => {
  const d = parseTs(val);
  return d
    ? d.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    : 'Never';
};

const DEFAULT_WEIGHTS: ScoreWeights = {
  leadGenerated: 8,
  callConnected: 6,
  followupCompleted: 10,
  taskCompleted: 12,
  leadConverted: 35,
  overduePenalty: 8
};

interface EmployeeMonitoringProps {
  initialFilter?: 'calls';
}

export const EmployeeMonitoring: React.FC<EmployeeMonitoringProps> = ({ initialFilter }) => {
  const { user, hasPermission } = useAuth();
  const canExport = user?.role === 'admin' || hasPermission('export_reports');

  // Active sub-tab
  const [activeTab, setActiveTab] = useState<'overview' | 'charts' | 'timeline' | 'tasks'>(
    initialFilter === 'calls' ? 'timeline' : 'overview'
  );

  // Filter states
  const [range, setRange] = useState<string>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [empSearchQuery, setEmpSearchQuery] = useState<string>('');
  const [showEmpDropdown, setShowEmpDropdown] = useState<boolean>(false);
  const empDropdownRef = useRef<HTMLDivElement>(null);

  const [department, setDepartment] = useState<string>('');
  const [leadStatus, setLeadStatus] = useState<string>('');
  const [leadSource, setLeadSource] = useState<string>('');
  const [activityType, setActivityType] = useState<string>(initialFilter === 'calls' ? 'call' : '');
  const [taskStatus, setTaskStatus] = useState<string>('');

  useEffect(() => {
    if (initialFilter === 'calls') {
      setActiveTab('timeline');
      setActivityType('call');
    }
  }, [initialFilter]);
  const [callStatus, setCallStatus] = useState<string>('');
  const [followupStatus, setFollowupStatus] = useState<string>('');
  const [weights, setWeights] = useState<ScoreWeights>(DEFAULT_WEIGHTS);

  // Catalogs for filter dropdowns
  const [stages, setStages] = useState<FunnelStage[]>([]);
  const [sources, setSources] = useState<LeadSource[]>([]);

  // Dashboard payload
  const [loading, setLoading] = useState<boolean>(true);
  const [scope, setScope] = useState<{ isAdmin: boolean; isManager: boolean; canMonitorTeam: boolean }>({
    isAdmin: user?.role === 'admin',
    isManager: false,
    canMonitorTeam: user?.role === 'admin'
  });
  const [overview, setOverview] = useState<EmployeeOverviewStats | null>(null);
  const [employees, setEmployees] = useState<EmployeeMetric[]>([]);
  const [authorizedEmployees, setAuthorizedEmployees] = useState<AuthorizedEmployee[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [charts, setCharts] = useState<any>({
    employeeComparison: [],
    dailyTrend: [],
    monthlyTrend: [],
    activityBreakdown: []
  });

  // Real-time stream & online presence
  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [liveEvents, setLiveEvents] = useState<ActivityTimelineItem[]>([]);

  // Timeline tab state
  const [timeline, setTimeline] = useState<ActivityTimelineItem[]>([]);
  const [timelinePage, setTimelinePage] = useState<number>(1);
  const [timelineTotalPages, setTimelineTotalPages] = useState<number>(1);
  const [timelineTotal, setTimelineTotal] = useState<number>(0);
  const [timelineSearch, setTimelineSearch] = useState<string>('');

  // Tasks tab state
  const [tasksList, setTasksList] = useState<TaskItem[]>([]);
  const [showCreateTaskModal, setShowCreateTaskModal] = useState<boolean>(false);
  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    priority: 'Medium',
    due_date: '',
    assigned_to: user?.id || ''
  });

  // Detail profile drawer
  const [selectedDetailEmpId, setSelectedDetailEmpId] = useState<string | null>(null);

  // Export menu
  const [exporting, setExporting] = useState<string>('');
  const [showExportMenu, setShowExportMenu] = useState<boolean>(false);

  const filterParams = useMemo(() => {
    return {
      range,
      from: range === 'custom' ? customFrom : undefined,
      to: range === 'custom' ? customTo : undefined,
      employee_ids: selectedEmpIds.length > 0 ? selectedEmpIds.join(',') : undefined,
      department: department || undefined,
      lead_status: leadStatus || undefined,
      lead_source: leadSource || undefined,
      activity_type: activityType || undefined,
      task_status: taskStatus || undefined,
      call_status: callStatus || undefined,
      followup_status: followupStatus || undefined,
      w_lead_gen: weights.leadGenerated,
      w_call_conn: weights.callConnected,
      w_followup: weights.followupCompleted,
      w_task: weights.taskCompleted,
      w_convert: weights.leadConverted,
      w_overdue: weights.overduePenalty
    };
  }, [
    range,
    customFrom,
    customTo,
    selectedEmpIds,
    department,
    leadStatus,
    leadSource,
    activityType,
    taskStatus,
    callStatus,
    followupStatus,
    weights
  ]);

  useEffect(() => {
    Promise.all([api.getFunnelStages(), api.getSources()])
      .then(([stgRes, srcRes]) => {
        setStages(stgRes || []);
        setSources(srcRes || []);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (empDropdownRef.current && !empDropdownRef.current.contains(e.target as Node)) {
        setShowEmpDropdown(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const loadAnalytics = async () => {
    if (range === 'custom' && (!customFrom || !customTo)) return;
    setLoading(true);
    try {
      const res = await api.getEmployeeAnalytics(filterParams);
      setScope(res.scope);
      setOverview(res.overview);
      setEmployees(res.employees || []);
      setAuthorizedEmployees(res.authorizedEmployees || []);
      setDepartments(res.departments || []);
      setCharts(res.charts || { employeeComparison: [], dailyTrend: [], monthlyTrend: [], activityBreakdown: [] });
    } catch (err) {
      console.error('Failed to load employee analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadTimeline = async () => {
    if (range === 'custom' && (!customFrom || !customTo)) return;
    try {
      const res = await api.getActivityTimeline({
        ...filterParams,
        search: timelineSearch || undefined,
        page: timelinePage,
        limit: 20
      });
      setTimeline(res.data || []);
      setTimelineTotalPages(res.pagination?.totalPages || 1);
      setTimelineTotal(res.pagination?.total || 0);
    } catch (err) {
      console.error('Failed to load activity timeline:', err);
    }
  };

  const loadTasks = async () => {
    try {
      const rows = await api.getTasks({
        assigned_to: selectedEmpIds.length === 1 ? selectedEmpIds[0] : undefined,
        status: taskStatus || undefined
      });
      setTasksList(rows || []);
    } catch (err) {
      console.error('Failed to load tasks:', err);
    }
  };

  useEffect(() => {
    if (!newTask.assigned_to && (user?.id || authorizedEmployees.length > 0)) {
      setNewTask((prev) => ({
        ...prev,
        assigned_to: prev.assigned_to || user?.id || authorizedEmployees[0]?.id || ''
      }));
    }
  }, [user?.id, authorizedEmployees.length]);

  useEffect(() => {
    loadAnalytics();
  }, [filterParams]);

  useEffect(() => {
    loadTimeline();
  }, [filterParams, timelinePage, timelineSearch]);

  useEffect(() => {
    loadTasks();
  }, [selectedEmpIds, taskStatus]);

  const sseStateRef = useRef({
    timelinePage,
    selectedEmpIds,
    loadAnalytics,
    loadTimeline
  });
  sseStateRef.current = { timelinePage, selectedEmpIds, loadAnalytics, loadTimeline };

  // Real-time SSE live activity subscription (mount-only to avoid stale closures & reconnect churn)
  useEffect(() => {
    const unsubscribe = api.subscribeActivityStream(
      (eventName, payload) => {
        if (eventName === 'activity' && payload) {
          const { timelinePage: curPage, selectedEmpIds: curEmpIds, loadAnalytics: refreshAnalytics } =
            sseStateRef.current;
          setLiveEvents((prev) => [payload, ...prev.filter((p) => p.id !== payload.id)].slice(0, 12));
          setTimeline((prev) => {
            if (curPage !== 1) return prev;
            if (curEmpIds.length > 0 && !curEmpIds.includes(payload.userId)) return prev;
            return [payload, ...prev.filter((p) => p.id !== payload.id)].slice(0, 20);
          });
          refreshAnalytics();
        } else if (eventName === 'presence' && payload?.userId) {
          setAuthorizedEmployees((prev) =>
            prev.map((e) =>
              e.id === payload.userId ? { ...e, online: !!payload.online, lastSeenAt: payload.lastSeenAt } : e
            )
          );
          setEmployees((prev) =>
            prev.map((e) =>
              e.employeeId === payload.userId
                ? { ...e, isOnline: !!payload.online, lastSeenAt: payload.lastSeenAt }
                : e
            )
          );
        }
      },
      (connected) => setSseConnected(connected)
    );
    return unsubscribe;
  }, []);

  const handleResetFilters = () => {
    setRange('all');
    setCustomFrom('');
    setCustomTo('');
    setSelectedEmpIds([]);
    setDepartment('');
    setLeadStatus('');
    setLeadSource('');
    setActivityType('');
    setTaskStatus('');
    setCallStatus('');
    setFollowupStatus('');
    setTimelineSearch('');
    setTimelinePage(1);
  };

  const toggleEmployeeSelection = (id: string) => {
    setSelectedEmpIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setTimelinePage(1);
  };

  const handleExport = async (format: 'excel' | 'csv' | 'pdf') => {
    setExporting(format);
    setShowExportMenu(false);
    try {
      const data = await api.getEmployeeExport(filterParams);
      const summaryLabel = `${range.toUpperCase()} | Employees: ${
        selectedEmpIds.length > 0 ? selectedEmpIds.length : 'All'
      }${department ? ` | Dept: ${department}` : ''}`;

      if (format === 'excel') exportEmployeeReportExcel(data);
      else if (format === 'csv') exportEmployeeReportCsv(data);
      else exportEmployeeReportPdf(data, summaryLabel);
    } catch (err: any) {
      alert(err.message || 'Export failed');
    } finally {
      setExporting('');
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createTask(newTask);
      setShowCreateTaskModal(false);
      setNewTask({ title: '', description: '', priority: 'Medium', due_date: '', assigned_to: user?.id || '' });
      loadTasks();
      loadAnalytics();
      loadTimeline();
    } catch (err: any) {
      alert(err.message || 'Failed to create task');
    }
  };

  const handleToggleTaskStatus = async (task: TaskItem, nextStatus: string) => {
    try {
      await api.updateTask(task.id, { status: nextStatus });
      loadTasks();
      loadAnalytics();
      loadTimeline();
    } catch (err: any) {
      alert(err.message || 'Failed to update task');
    }
  };

  const handleDeleteTask = async (id: string) => {
    if (!window.confirm('Delete this task?')) return;
    try {
      await api.deleteTask(id);
      loadTasks();
      loadAnalytics();
    } catch (err: any) {
      alert(err.message || 'Failed to delete task');
    }
  };

  const filteredDropdownEmployees = authorizedEmployees.filter(
    (e) =>
      e.name.toLowerCase().includes(empSearchQuery.toLowerCase()) ||
      e.email.toLowerCase().includes(empSearchQuery.toLowerCase()) ||
      e.department.toLowerCase().includes(empSearchQuery.toLowerCase())
  );

  const onlineEmployees = authorizedEmployees.filter((e) => e.online);

  const kpiCards = [
    { label: 'Active Employees', val: overview?.totalActiveEmployees ?? 0, sub: `${overview?.onlineEmployeesNow ?? 0} online now`, icon: Users2, accent: 'border-emerald-200 bg-emerald-50/50 text-emerald-700' },
    { label: 'Leads Generated', val: overview?.totalLeadsGenerated ?? 0, sub: 'Created in CRM', icon: UserPlus, accent: 'border-emerald-200 bg-white text-emerald-700' },
    { label: 'Leads Assigned', val: overview?.totalLeadsAssigned ?? 0, sub: 'Owned by selection', icon: Users2, accent: 'border-slate-200 bg-white text-slate-700' },
    { label: 'Pending Leads', val: overview?.totalLeadsPending ?? 0, sub: 'Open pipeline', icon: Clock, accent: 'border-amber-200 bg-amber-50/40 text-amber-700' },
    { label: 'Followed Up', val: overview?.totalLeadsFollowedUp ?? 0, sub: 'Contacted leads', icon: CheckCircle2, accent: 'border-sky-200 bg-white text-sky-700' },
    { label: 'Leads Converted', val: overview?.totalLeadsConverted ?? 0, sub: 'Won customers', icon: UserCheck, accent: 'border-teal-200 bg-teal-50/40 text-teal-700' },
    { label: 'Calls Made', val: overview?.totalCallsMade ?? 0, sub: 'Total call logs', icon: PhoneCall, accent: 'border-sky-200 bg-white text-sky-700' },
    { label: 'Connected Calls', val: overview?.totalConnectedCalls ?? 0, sub: 'Answered calls', icon: PhoneIncoming, accent: 'border-emerald-200 bg-white text-emerald-700' },
    { label: 'Missed Calls', val: overview?.totalMissedCalls ?? 0, sub: 'No answer / busy', icon: PhoneMissed, accent: 'border-rose-200 bg-rose-50/40 text-rose-700' },
    { label: 'Tasks Completed', val: overview?.totalTasksCompleted ?? 0, sub: 'Tasks & follow-ups', icon: CheckSquare, accent: 'border-emerald-200 bg-white text-emerald-700' },
    { label: 'Pending Tasks', val: overview?.totalPendingTasks ?? 0, sub: 'Open tasks', icon: Clock, accent: 'border-amber-200 bg-white text-amber-700' },
    { label: 'Overdue Tasks', val: overview?.overdueTasks ?? 0, sub: 'Past due date', icon: AlertTriangle, accent: 'border-rose-200 bg-rose-50/40 text-rose-700' },
    { label: 'Meetings Scheduled', val: overview?.totalMeetingsScheduled ?? 0, sub: 'Demos & meetings', icon: Calendar, accent: 'border-indigo-200 bg-white text-indigo-700' },
    { label: 'Meetings Completed', val: overview?.totalMeetingsCompleted ?? 0, sub: 'Held meetings', icon: CalendarCheck, accent: 'border-emerald-200 bg-white text-emerald-700' }
  ];

  return (
    <div className="page-wrap space-y-5">
      {/* Header + Real-time Badge + Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="page-title">
              <span className="title-icon">
                <Activity className="w-5 h-5" />
              </span>
              <span className="leading-tight">
                {scope.canMonitorTeam ? 'Employee Activity & Performance Monitor' : 'My Activity & Performance'}
              </span>
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                sseConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
            >
              <Radio className={`w-3 h-3 ${sseConnected ? 'animate-pulse text-emerald-600' : ''}`} />
              {sseConnected ? 'Live Stream Active' : 'Connecting Live...'}
            </span>
          </div>
          <p className="page-subtitle sm:ml-[3.25rem]">
            {scope.canMonitorTeam
              ? 'Monitor all employees, compare 1 or multiple reps, inspect calls/tasks/leads, and export reports.'
              : 'Real-time overview of your generated leads, calls, tasks, follow-ups & activity log.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreateTaskModal(true)}
            className="btn-secondary text-xs py-2 px-3"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-600" />
            Assign Task
          </button>

          {canExport && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowExportMenu(!showExportMenu)}
                disabled={!!exporting}
                className="btn-primary text-xs py-2 px-3.5"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting ? `Exporting ${exporting.toUpperCase()}...` : 'Export Report'}
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {showExportMenu && (
                <div className="absolute right-0 mt-1.5 w-44 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-30 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => handleExport('excel')}
                    className="w-full px-3.5 py-2 text-left hover:bg-emerald-50 text-slate-700 flex items-center gap-2"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Export Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('csv')}
                    className="w-full px-3.5 py-2 text-left hover:bg-emerald-50 text-slate-700 flex items-center gap-2"
                  >
                    <FileText className="w-4 h-4 text-sky-600" /> Export CSV (.csv)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('pdf')}
                    className="w-full px-3.5 py-2 text-left hover:bg-emerald-50 text-slate-700 flex items-center gap-2"
                  >
                    <FileText className="w-4 h-4 text-rose-600" /> Export PDF (.pdf)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Real-Time Online Employees & Live Activity Ticker */}
      <div className="crm-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-emerald-200/70">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
            Online Now ({onlineEmployees.length}):
          </span>
          {onlineEmployees.length === 0 ? (
            <span className="text-xs text-slate-400">No active authenticated sessions right now</span>
          ) : (
            onlineEmployees.map((emp) => (
              <button
                key={emp.id}
                type="button"
                onClick={() => setSelectedDetailEmpId(emp.id)}
                title={emp.lastAction || 'Active in CRM'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-semibold text-emerald-900 transition-colors"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>{emp.name}</span>
                <span className="text-[10px] text-emerald-700 font-normal hidden sm:inline">
                  • {emp.lastSeenAt ? new Date(emp.lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Now'}
                </span>
              </button>
            ))
          )}
        </div>

        {liveEvents.length > 0 && (
          <div className="text-[11px] text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 truncate max-w-full lg:max-w-md">
            <span className="font-bold text-emerald-700">Live:</span> {liveEvents[0].description}{' '}
            <span className="text-slate-400">({fmtDateTime(liveEvents[0].timestamp)})</span>
          </div>
        )}
      </div>

      {/* Advanced Filters Bar */}
      <div className="filter-bar space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'this_month', label: 'This Month' },
              { id: 'last_month', label: 'Last Month' },
              { id: 'all', label: 'All Time' },
              { id: 'custom', label: 'Custom' }
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRange(item.id);
                  setTimelinePage(1);
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all ${
                  range === item.id
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleResetFilters}
            className="text-xs font-bold text-slate-600 hover:text-emerald-700 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-slate-100"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Filters
          </button>
        </div>

        {range === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200 text-xs">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">From Date</label>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">To Date</label>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2 text-xs">
          {/* Searchable Multi-Select Employee Filter */}
          {scope.canMonitorTeam && (
            <div className="relative xl:col-span-2" ref={empDropdownRef}>
              <button
                type="button"
                onClick={() => setShowEmpDropdown(!showEmpDropdown)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-left font-semibold text-slate-700 flex items-center justify-between gap-2 hover:border-emerald-400"
              >
                <span className="truncate flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {selectedEmpIds.length === 0
                    ? `All Employees (${authorizedEmployees.length})`
                    : selectedEmpIds.length === 1
                      ? authorizedEmployees.find((e) => e.id === selectedEmpIds[0])?.name || '1 Employee'
                      : `${selectedEmpIds.length} Employees Selected`}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {showEmpDropdown && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl shadow-2xl border border-slate-200 p-2.5 z-40 space-y-2 min-w-[260px]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={empSearchQuery}
                      onChange={(e) => setEmpSearchQuery(e.target.value)}
                      placeholder="Search employee name..."
                      className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-bold px-1">
                    <button
                      type="button"
                      onClick={() => setSelectedEmpIds([])}
                      className="text-emerald-700 hover:underline"
                    >
                      All Employees
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedEmpIds(authorizedEmployees.map((e) => e.id))}
                      className="text-slate-600 hover:underline"
                    >
                      Select All
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {filteredDropdownEmployees.map((emp) => {
                      const checked = selectedEmpIds.includes(emp.id);
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => toggleEmployeeSelection(emp.id)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                            checked ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${emp.online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                              {emp.name}
                            </div>
                            <div className="text-[10px] text-slate-400">{emp.department} • {emp.role}</div>
                          </div>
                          {checked && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={leadStatus}
            onChange={(e) => setLeadStatus(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Lead Status</option>
            <option value="pending">Pending / Active</option>
            <option value="converted">Converted</option>
            <option value="lost">Lost</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            value={leadSource}
            onChange={(e) => setLeadSource(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Sources</option>
            {sources.map((s) => (
              <option key={s.id} value={s.name}>{s.name}</option>
            ))}
          </select>

          <select
            value={activityType}
            onChange={(e) => setActivityType(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Activities</option>
            <option value="call">Calls</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="meeting">Meetings</option>
            <option value="email">Emails</option>
            <option value="note">Notes</option>
            <option value="stage_change">Stage Updates</option>
          </select>

          <select
            value={callStatus}
            onChange={(e) => setCallStatus(e.target.value)}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Calls</option>
            <option value="connected">Connected Calls</option>
            <option value="missed">Missed / Unanswered</option>
          </select>

          <select
            value={taskStatus || followupStatus}
            onChange={(e) => {
              setTaskStatus(e.target.value);
              setFollowupStatus(e.target.value);
            }}
            className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Tasks & Follow-ups</option>
            <option value="pending">Pending</option>
            <option value="completed">Completed</option>
            <option value="overdue">Overdue</option>
          </select>
        </div>
      </div>

      {/* 14 Dynamic KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7 gap-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className={`p-3.5 rounded-2xl border shadow-2xs transition-all ${card.accent}`}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 truncate">{card.label}</span>
                <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
              </div>
              <div className="font-display text-2xl font-black text-slate-900 mt-1.5">
                {loading ? '—' : card.val.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">{card.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-white border border-slate-200 rounded-2xl w-fit shadow-2xs">
        {[
          { id: 'overview', label: 'Employee Performance Table' },
          { id: 'charts', label: 'Comparison Charts & Productivity Score' },
          { id: 'timeline', label: `Activity Timeline & Audit Log (${timelineTotal})` },
          { id: 'tasks', label: `Tasks Management (${tasksList.length})` }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === t.id
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: EMPLOYEE PERFORMANCE TABLE */}
      {activeTab === 'overview' && (
        <div className="panel-flush">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Employee-Wise Performance Tracking</h2>
              <p className="text-xs text-slate-500">Click any employee row to inspect complete Lead, Call, Task & Audit details.</p>
            </div>
            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
              Showing {employees.length} employee(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="py-3 px-3">Employee</th>
                  <th className="py-3 px-3">ID</th>
                  <th className="py-3 px-3">Dept / Designation</th>
                  <th className="py-3 px-3 text-center">Gen</th>
                  <th className="py-3 px-3 text-center">Assigned</th>
                  <th className="py-3 px-3 text-center">Calls</th>
                  <th className="py-3 px-3 text-center">Connected</th>
                  <th className="py-3 px-3 text-center">Follow-ups</th>
                  <th className="py-3 px-3 text-center">Pending Leads</th>
                  <th className="py-3 px-3 text-center">Converted</th>
                  <th className="py-3 px-3 text-center">Tasks Done</th>
                  <th className="py-3 px-3 text-center">Pending Tasks</th>
                  <th className="py-3 px-3 text-center">Overdue</th>
                  <th className="py-3 px-3">Last Activity</th>
                  <th className="py-3 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={15} className="py-10 text-center text-slate-400">
                      Loading employee performance metrics...
                    </td>
                  </tr>
                ) : employees.length === 0 ? (
                  <tr>
                    <td colSpan={15} className="py-10 text-center text-slate-400">
                      No employees match current filters.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => (
                    <tr
                      key={emp.employeeId}
                      onClick={() => setSelectedDetailEmpId(emp.employeeId)}
                      className="cursor-pointer hover:bg-emerald-50/50 transition-colors"
                    >
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="relative shrink-0">
                            <img
                              src={emp.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emp.name}`}
                              alt={emp.name}
                              className="w-8 h-8 rounded-full border border-slate-200 object-cover"
                            />
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                                emp.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900">{emp.name}</div>
                            <div className="text-[10px] text-slate-400">Score: {emp.productivityScore} • {emp.conversionRate}% conv</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-emerald-700">{emp.employeeCode}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-800">{emp.department}</div>
                        <div className="text-[10px] text-slate-400">{emp.designation}</div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold">{emp.leadsGenerated}</td>
                      <td className="py-3 px-3 text-center font-mono">{emp.leadsAssigned}</td>
                      <td className="py-3 px-3 text-center font-mono text-sky-700 font-bold">{emp.callsMade}</td>
                      <td className="py-3 px-3 text-center font-mono text-emerald-700 font-bold">{emp.connectedCalls}</td>
                      <td className="py-3 px-3 text-center font-mono">{emp.followupsCompleted}</td>
                      <td className="py-3 px-3 text-center font-mono text-amber-700 font-bold">{emp.pendingLeads}</td>
                      <td className="py-3 px-3 text-center font-mono text-teal-700 font-bold">{emp.convertedLeads}</td>
                      <td className="py-3 px-3 text-center font-mono text-emerald-700 font-bold">{emp.tasksCompleted}</td>
                      <td className="py-3 px-3 text-center font-mono">{emp.pendingTasks}</td>
                      <td className="py-3 px-3 text-center font-mono">
                        <span className={emp.overdueTasks > 0 ? 'px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold' : ''}>
                          {emp.overdueTasks}
                        </span>
                      </td>
                      <td className="py-3 px-3 max-w-[200px]">
                        <div className="truncate text-slate-700">{emp.lastActivity}</div>
                        <div className="text-[10px] text-slate-400">{fmtDateTime(emp.lastActivityAt)}</div>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex flex-col items-center gap-0.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              emp.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {emp.status === 'active' ? 'Active' : 'Inactive'}
                          </span>
                          <span className={`text-[9px] font-semibold ${emp.isOnline ? 'text-emerald-600' : 'text-slate-400'}`}>
                            {emp.isOnline ? '● Online' : 'Offline'}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CHARTS & SCORING */}
      {activeTab === 'charts' && (
        <EmployeeCharts
          employees={employees}
          dailyTrend={charts.dailyTrend || []}
          monthlyTrend={charts.monthlyTrend || []}
          activityBreakdown={charts.activityBreakdown || []}
          weights={weights}
          onWeightsChange={setWeights}
          onSelectEmployee={(id) => setSelectedDetailEmpId(id)}
        />
      )}

      {/* TAB 3: CENTRALIZED ACTIVITY TIMELINE & AUDIT LOG */}
      {activeTab === 'timeline' && (
        <div className="crm-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Centralized Activity Timeline & Audit Log
              </h2>
              <p className="text-xs text-slate-500">
                Chronological feed of every employee action, previous → updated value diffs & exact timestamps.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={timelineSearch}
                onChange={(e) => {
                  setTimelineSearch(e.target.value);
                  setTimelinePage(1);
                }}
                placeholder="Search employee or action..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
              />
            </div>
          </div>

          {timeline.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
              No activities match current filters.
            </div>
          ) : (
            <div className="space-y-2.5">
              {timeline.map((item) => (
                <div key={item.id} className="p-3.5 rounded-xl border border-slate-200/80 bg-white hover:border-emerald-200 transition-colors text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => item.userId && setSelectedDetailEmpId(item.userId)}
                        className="font-bold text-slate-900 hover:text-emerald-700 hover:underline"
                      >
                        {item.employeeName}
                      </button>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px] font-bold">
                        {item.activityType}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400 uppercase">
                        {item.entityType}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-mono">{fmtDateTime(item.timestamp)}</span>
                  </div>

                  <div className="text-slate-700 font-medium">{item.description}</div>

                  {(item.previousData || item.updatedData) && (
                    <div className="flex flex-wrap items-center gap-2 text-[10px] bg-slate-50 p-2 rounded-lg border border-slate-100">
                      {item.previousData && (
                        <span className="text-rose-700 font-mono">Prev: {JSON.stringify(item.previousData)}</span>
                      )}
                      {item.previousData && item.updatedData && <ArrowRight className="w-3 h-3 text-slate-400" />}
                      {item.updatedData && (
                        <span className="text-emerald-700 font-mono">New: {JSON.stringify(item.updatedData)}</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Pagination */}
          {timelineTotalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
              <span className="text-slate-500">
                Page {timelinePage} of {timelineTotalPages} ({timelineTotal} entries)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={timelinePage <= 1}
                  onClick={() => setTimelinePage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 font-bold"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={timelinePage >= timelineTotalPages}
                  onClick={() => setTimelinePage((p) => Math.min(timelineTotalPages, p + 1))}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 font-bold"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: TASKS MANAGEMENT */}
      {activeTab === 'tasks' && (
        <div className="crm-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Employee Tasks & Assignments</h2>
              <p className="text-xs text-slate-500">Assign structured tasks to employees and track completion & overdue status in real time.</p>
            </div>
            <button type="button" onClick={() => setShowCreateTaskModal(true)} className="btn-primary text-xs py-2 px-3">
              <Plus className="w-3.5 h-3.5" /> New Task
            </button>
          </div>

          {tasksList.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
              No structured tasks created yet. Click "New Task" to assign one.
            </div>
          ) : (
            <div className="space-y-2.5">
              {tasksList.map((task) => (
                <div key={task.id} className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{task.title}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          task.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : task.status === 'in_progress'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {task.status}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500">Priority: {task.priority}</span>
                    </div>
                    {task.description && <p className="text-slate-600 text-[11px]">{task.description}</p>}
                    <div className="text-[10px] text-slate-400">
                      Assigned to: <span className="font-semibold text-slate-700">{task.assigned_to_name || task.assigned_to}</span>
                      {task.due_date ? ` • Due: ${fmtDateTime(task.due_date)}` : ''}
                      {task.completed_at ? ` • Completed: ${fmtDateTime(task.completed_at)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {task.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => handleToggleTaskStatus(task, 'completed')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                      >
                        Mark Done
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task.id)}
                      className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700"
                      title="Delete Task"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CREATE TASK MODAL */}
      {showCreateTaskModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="modal-card max-w-md space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-emerald-600" />
                Assign New Employee Task
              </h3>
              <button type="button" onClick={() => setShowCreateTaskModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Task Title *</label>
                <input
                  type="text"
                  required
                  value={newTask.title}
                  onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                  placeholder="e.g. Follow up with hot enterprise leads"
                  className="input-crm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newTask.description}
                  onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                  placeholder="Task instructions..."
                  className="input-crm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Assign Employee *</label>
                  <select
                    required
                    value={newTask.assigned_to}
                    onChange={(e) => setNewTask({ ...newTask, assigned_to: e.target.value })}
                    className="select-crm w-full"
                  >
                    {authorizedEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Priority</label>
                  <select
                    value={newTask.priority}
                    onChange={(e) => setNewTask({ ...newTask, priority: e.target.value })}
                    className="select-crm w-full"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Due Date & Time</label>
                <input
                  type="datetime-local"
                  value={newTask.due_date}
                  onChange={(e) => setNewTask({ ...newTask, due_date: e.target.value })}
                  className="input-crm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowCreateTaskModal(false)} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INDIVIDUAL EMPLOYEE DETAIL DRAWER */}
      {selectedDetailEmpId && (
        <EmployeeDetailModal
          employeeId={selectedDetailEmpId}
          dateParams={{ range, from: range === 'custom' ? customFrom : undefined, to: range === 'custom' ? customTo : undefined }}
          onClose={() => setSelectedDetailEmpId(null)}
        />
      )}
    </div>
  );
};
