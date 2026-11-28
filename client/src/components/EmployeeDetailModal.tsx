import React, { useEffect, useState } from 'react';
import {
  X,
  Loader2,
  Users2,
  PhoneCall,
  CheckSquare,
  Activity,
  Clock,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ArrowRight,
  Building2
} from 'lucide-react';
import { api } from '../services/api';

interface EmployeeDetailModalProps {
  employeeId: string;
  dateParams: Record<string, any>;
  onClose: () => void;
}

const parseTs = (val?: string | null) => {
  if (!val) return null;
  const s = String(val).trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtDateTime = (val?: string | null) => {
  const d = parseTs(val);
  return d ? d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
};

export const EmployeeDetailModal: React.FC<EmployeeDetailModalProps> = ({
  employeeId,
  dateParams,
  onClose
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'leads' | 'calls' | 'tasks' | 'other'>('leads');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api
      .getEmployeeDetail(employeeId, dateParams)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: any) => {
        if (active) setError(err.message || 'Failed to load employee profile');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [employeeId, JSON.stringify(dateParams)]);

  const emp = data?.employee;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-end" onClick={onClose}>
      <div
        className="bg-white w-full max-w-4xl h-full shadow-2xl overflow-hidden flex flex-col animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-100 bg-white flex items-start justify-between gap-3">
          {emp ? (
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <img
                  src={emp.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${emp.name}`}
                  alt={emp.name}
                  className="w-12 h-12 rounded-2xl border border-emerald-200 object-cover"
                />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full ring-2 ring-white ${
                    emp.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {emp.employeeCode}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      emp.isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {emp.isOnline ? 'Online Now' : 'Offline'}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
                    <Building2 className="w-3 h-3" /> {emp.department} • {emp.designation}
                  </span>
                </div>
                <h2 className="font-display text-xl font-extrabold text-slate-900 mt-1 truncate">{emp.name}</h2>
                <p className="text-[11px] text-slate-500">
                  {emp.email} • Last Seen: {fmtDateTime(emp.lastSeenAt)} • Productivity Score:{' '}
                  <span className="font-bold text-emerald-700">{emp.productivityScore}</span>
                </p>
              </div>
            </div>
          ) : (
            <div className="text-sm font-bold text-slate-700">Employee Activity Profile</div>
          )}

          <button type="button" onClick={onClose} className="p-2 text-slate-400 hover:text-slate-700 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {loading ? (
          <div className="flex-1 flex items-center justify-center text-slate-400 text-xs gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
            Loading complete activity profile...
          </div>
        ) : error ? (
          <div className="flex-1 p-6">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">{error}</div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Section Tabs */}
            <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-2xl w-fit">
              {[
                { id: 'leads', label: `Lead Activities (${data.leads?.length || 0})`, icon: Users2 },
                { id: 'calls', label: `Call Activities (${data.calls?.length || 0})`, icon: PhoneCall },
                { id: 'tasks', label: `Task Activities (${data.tasks?.length || 0})`, icon: CheckSquare },
                { id: 'other', label: `Other & Audit Log (${data.otherActivities?.auditLogs?.length || 0})`, icon: Activity }
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                      tab === t.id ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* TAB 1: LEAD ACTIVITIES */}
            {tab === 'leads' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                  {[
                    { label: 'Generated', val: data.leadSummary?.generated ?? 0, tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
                    { label: 'Assigned', val: data.leadSummary?.assigned ?? 0, tone: 'bg-slate-50 text-slate-800 border-slate-200' },
                    { label: 'Pending', val: data.leadSummary?.pending ?? 0, tone: 'bg-amber-50 text-amber-800 border-amber-200' },
                    { label: 'Contacted', val: data.leadSummary?.contacted ?? 0, tone: 'bg-sky-50 text-sky-800 border-sky-200' },
                    { label: 'Converted', val: data.leadSummary?.converted ?? 0, tone: 'bg-teal-50 text-teal-800 border-teal-200' },
                    { label: 'Lost', val: data.leadSummary?.lost ?? 0, tone: 'bg-rose-50 text-rose-800 border-rose-200' }
                  ].map((s) => (
                    <div key={s.label} className={`p-3 rounded-xl border text-center ${s.tone}`}>
                      <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">{s.label}</div>
                      <div className="font-display text-xl font-black mt-0.5">{s.val}</div>
                    </div>
                  ))}
                </div>

                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px] font-bold">
                          <th className="py-2.5 px-3">Lead</th>
                          <th className="py-2.5 px-3">Stage</th>
                          <th className="py-2.5 px-3">Source</th>
                          <th className="py-2.5 px-3">Created</th>
                          <th className="py-2.5 px-3">Next Follow-up</th>
                          <th className="py-2.5 px-3">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(data.leads || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-400">
                              No leads found for this employee in selected date range.
                            </td>
                          </tr>
                        ) : (
                          data.leads.map((l: any) => (
                            <tr key={l.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-slate-900">{l.customer_name}</div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {l.lead_code} • {l.phone}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white"
                                  style={{ backgroundColor: l.stage_color || '#059669' }}
                                >
                                  {l.stage_name || 'New'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{l.lead_source}</td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-500">{fmtDateTime(l.created_at)}</td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-600">{fmtDateTime(l.next_followup_at)}</td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-500 max-w-[200px] truncate">
                                {l.lost_reason ? `Lost: ${l.lost_reason}` : l.notes || '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: CALL ACTIVITIES */}
            {tab === 'calls' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                    <div className="text-[10px] font-bold uppercase text-sky-700">Total Calls Made</div>
                    <div className="font-display text-2xl font-black text-sky-900">{data.callSummary?.total ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-[10px] font-bold uppercase text-emerald-700">Connected Calls</div>
                    <div className="font-display text-2xl font-black text-emerald-900">{data.callSummary?.connected ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="text-[10px] font-bold uppercase text-rose-700">Unanswered / Missed</div>
                    <div className="font-display text-2xl font-black text-rose-900">{data.callSummary?.missed ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Avg Duration</div>
                    <div className="font-display text-2xl font-black text-slate-900">
                      {data.callSummary?.avgDurationSeconds ? `${data.callSummary.avgDurationSeconds}s` : 'N/A'}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {(data.calls || []).length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                      No call logs recorded in selected range.
                    </div>
                  ) : (
                    data.calls.map((c: any) => (
                      <div key={c.id} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                c.isConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                              }`}
                            >
                              {c.isConnected ? 'Connected' : 'Unanswered'}
                            </span>
                            <span className="font-bold text-slate-900">{c.lead_customer_name || 'Contact'}</span>
                            {c.lead_code && (
                              <span className="font-mono text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                                {c.lead_code}
                              </span>
                            )}
                            {c.lead_phone && <span className="font-mono text-[11px] text-slate-500">{c.lead_phone}</span>}
                          </div>
                          <span className="text-[11px] text-slate-400">{fmtDateTime(c.created_at_iso || c.created_at)}</span>
                        </div>
                        <div className="font-semibold text-slate-700">
                          {c.title} {c.outcome ? `• Outcome: ${c.outcome}` : ''}
                          {c.duration_seconds ? ` • Duration: ${c.duration_seconds}s` : ''}
                        </div>
                        {c.notes && <p className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg">{c.notes}</p>}
                        {c.next_followup_at && (
                          <div className="text-[10px] text-amber-700 font-semibold flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> Next Follow-up: {fmtDateTime(c.next_followup_at)}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: TASK ACTIVITIES */}
            {tab === 'tasks' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    { label: 'Created', val: data.taskSummary?.created ?? 0, cls: 'bg-slate-50 text-slate-800 border-slate-200' },
                    { label: 'Assigned', val: data.taskSummary?.assigned ?? 0, cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
                    { label: 'Completed', val: data.taskSummary?.completed ?? 0, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
                    { label: 'Pending', val: data.taskSummary?.pending ?? 0, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
                    { label: 'Overdue', val: data.taskSummary?.overdue ?? 0, cls: 'bg-rose-50 text-rose-800 border-rose-200' }
                  ].map((s) => (
                    <div key={s.label} className={`p-3 rounded-xl border text-center ${s.cls}`}>
                      <div className="text-[10px] font-bold uppercase">{s.label}</div>
                      <div className="font-display text-xl font-black mt-0.5">{s.val}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5">
                  {(data.tasks || []).length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                      No tasks or follow-ups in selected range.
                    </div>
                  ) : (
                    data.tasks.map((t: any) => (
                      <div key={t.id} className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                              {t.sourceType}
                            </span>
                            <span className="font-bold text-slate-900">{t.title}</span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                t.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : t.isOverdue
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {t.isOverdue ? 'Overdue' : t.status}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">Priority: {t.priority}</span>
                          </div>
                          <span className="text-[11px] text-slate-400">Due: {fmtDateTime(t.dueDate)}</span>
                        </div>
                        {t.description && <p className="text-[11px] text-slate-600">{t.description}</p>}
                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                          {t.relatedName && <span>Related: {t.relatedName} ({t.relatedCode || ''})</span>}
                          {t.completedAt && (
                            <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Completed: {fmtDateTime(t.completedAt)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: OTHER ACTIVITIES & AUDIT DIFF */}
            {tab === 'other' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Customer Updates</div>
                    <div className="font-display text-xl font-black">{data.otherActivities?.customerUpdates?.length ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Status Updates</div>
                    <div className="font-display text-xl font-black">{data.otherActivities?.statusUpdates?.length ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Notes Added</div>
                    <div className="font-display text-xl font-black">{data.otherActivities?.notesAdded?.length ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Follow-ups</div>
                    <div className="font-display text-xl font-black">{data.otherActivities?.followupsScheduled?.length ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Meetings</div>
                    <div className="font-display text-xl font-black">{data.otherActivities?.meetings?.length ?? 0}</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {(data.otherActivities?.auditLogs || []).length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                      No audit events recorded for this employee yet. New actions are tracked automatically from here onward.
                    </div>
                  ) : (
                    data.otherActivities.auditLogs.map((log: any) => (
                      <div key={log.id} className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px] font-bold">
                              {log.activity_type || log.action}
                            </span>
                            <span className="text-[10px] uppercase font-bold text-slate-400">
                              {log.entity_type}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-400 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {fmtDateTime(log.created_at)}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-800">{log.details}</div>
                        {(log.previous_data || log.updated_data) && (
                          <div className="flex flex-wrap items-center gap-2 text-[10px] bg-slate-50 p-2 rounded-lg border border-slate-100">
                            {log.previous_data && (
                              <span className="text-rose-700 font-mono">Prev: {JSON.stringify(log.previous_data)}</span>
                            )}
                            {log.previous_data && log.updated_data && <ArrowRight className="w-3 h-3 text-slate-400" />}
                            {log.updated_data && (
                              <span className="text-emerald-700 font-mono">New: {JSON.stringify(log.updated_data)}</span>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
