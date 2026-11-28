import React, { useState } from 'react';
import { BarChart3, TrendingUp, Award, SlidersHorizontal, CheckCircle2, PhoneCall } from 'lucide-react';
import { EmployeeMetric, ScoreWeights } from '../types';

interface EmployeeChartsProps {
  employees: EmployeeMetric[];
  dailyTrend: Array<{ date: string; leads: number; calls: number; tasks: number; conversions: number; activities: number }>;
  monthlyTrend: Array<{ month: string; leads: number; calls: number; conversions: number; activities: number }>;
  activityBreakdown: Array<{ type: string; count: number }>;
  weights: ScoreWeights;
  onWeightsChange: (next: ScoreWeights) => void;
  onSelectEmployee: (employeeId: string) => void;
}

export const EmployeeCharts: React.FC<EmployeeChartsProps> = ({
  employees,
  dailyTrend,
  monthlyTrend,
  activityBreakdown,
  weights,
  onWeightsChange,
  onSelectEmployee
}) => {
  const [trendMode, setTrendMode] = useState<'daily' | 'monthly'>('daily');
  const [metricFocus, setMetricFocus] = useState<'all' | 'leads' | 'calls' | 'conversions'>('all');
  const [showWeightEditor, setShowWeightEditor] = useState(false);

  const sortedByScore = [...employees].sort((a, b) => b.productivityScore - a.productivityScore);
  const maxBarValue = Math.max(
    1,
    ...employees.map((e) =>
      Math.max(e.leadsGenerated, e.leadsAssigned, e.callsMade, e.convertedLeads, e.pendingLeads, e.tasksCompleted)
    )
  );
  const maxScore = Math.max(1, ...employees.map((e) => e.productivityScore));

  const activeTrend = trendMode === 'daily' ? dailyTrend : monthlyTrend;
  const maxTrendVal = Math.max(
    1,
    ...activeTrend.map((d) => Math.max(d.leads, d.calls, d.activities, d.conversions))
  );

  const totalBreakdown = Math.max(1, activityBreakdown.reduce((sum, a) => sum + a.count, 0));

  return (
    <div className="space-y-5">
      {/* Row 1: Employee Comparison Chart & Daily/Monthly Activity Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Comparison Grouped Bar Chart */}
        <div className="crm-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600" />
                Employee Comparison Analytics
              </h3>
              <p className="text-xs text-slate-500">
                Compare leads generated, calls, conversions, pending & tasks across selected employees.
              </p>
            </div>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-semibold">
              {(['all', 'leads', 'calls', 'conversions'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetricFocus(m)}
                  className={`px-2.5 py-1 rounded-lg capitalize transition-all ${
                    metricFocus === m ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-slate-600">
            {(metricFocus === 'all' || metricFocus === 'leads') && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Leads Generated
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Pending Leads
                </span>
              </>
            )}
            {(metricFocus === 'all' || metricFocus === 'calls') && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> Calls Made
              </span>
            )}
            {(metricFocus === 'all' || metricFocus === 'conversions') && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-teal-600" /> Converted Leads
              </span>
            )}
          </div>

          {employees.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">No employees match current filters.</div>
          ) : (
            <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
              {employees.map((emp) => {
                const bars = [
                  ...(metricFocus === 'all' || metricFocus === 'leads'
                    ? [
                        { label: 'Generated', val: emp.leadsGenerated, color: 'bg-emerald-600' },
                        { label: 'Pending', val: emp.pendingLeads, color: 'bg-amber-500' }
                      ]
                    : []),
                  ...(metricFocus === 'all' || metricFocus === 'calls'
                    ? [{ label: 'Calls', val: emp.callsMade, color: 'bg-sky-500' }]
                    : []),
                  ...(metricFocus === 'all' || metricFocus === 'conversions'
                    ? [{ label: 'Converted', val: emp.convertedLeads, color: 'bg-teal-600' }]
                    : [])
                ];

                return (
                  <div
                    key={emp.employeeId}
                    onClick={() => onSelectEmployee(emp.employeeId)}
                    className="p-3 rounded-xl bg-slate-50/70 hover:bg-emerald-50/40 border border-slate-100 hover:border-emerald-200 transition-all cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${emp.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        <span className="font-bold text-slate-900 truncate">{emp.name}</span>
                        <span className="text-[10px] text-slate-400 font-medium">{emp.department}</span>
                      </div>
                      <span className="text-[11px] font-bold text-emerald-700 font-mono shrink-0">
                        {emp.conversionRate}% conv • {emp.tasksCompleted} tasks
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {bars.map((b) => (
                        <div key={b.label} className="flex items-center gap-2 text-[10px]">
                          <span className="w-16 text-slate-500 font-semibold shrink-0">{b.label}</span>
                          <div className="flex-1 bg-slate-200/70 rounded-full h-2 overflow-hidden">
                            <div
                              className={`h-2 rounded-full transition-all duration-500 ${b.color}`}
                              style={{ width: `${b.val > 0 ? Math.max((b.val / maxBarValue) * 100, 4) : 0}%` }}
                            />
                          </div>
                          <span className="w-8 text-right font-mono font-bold text-slate-700">{b.val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Daily & Monthly Activity Trends */}
        <div className="crm-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                Activity & Conversion Trends
              </h3>
              <p className="text-xs text-slate-500">
                Chronological volume of leads, calls, activities & conversions.
              </p>
            </div>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setTrendMode('daily')}
                className={`px-3 py-1 rounded-lg transition-all ${
                  trendMode === 'daily' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Daily
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('monthly')}
                className={`px-3 py-1 rounded-lg transition-all ${
                  trendMode === 'monthly' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          {activeTrend.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">No trend data in the selected range.</div>
          ) : (
            <div className="space-y-3">
              <div className="h-52 flex items-end gap-1.5 pt-4 pb-1 px-2 bg-slate-50/70 rounded-xl border border-slate-100 overflow-x-auto">
                {activeTrend.map((point: any) => {
                  const key = point.date || point.month;
                  const shortLabel = point.date ? point.date.slice(5) : point.month;
                  const leadH = Math.round((point.leads / maxTrendVal) * 140);
                  const callH = Math.round((point.calls / maxTrendVal) * 140);
                  const actH = Math.round((point.activities / maxTrendVal) * 140);
                  const convH = Math.round((point.conversions / maxTrendVal) * 140);

                  return (
                    <div key={key} className="flex-1 min-w-[38px] flex flex-col items-center gap-1 group">
                      <div className="w-full flex items-end justify-center gap-0.5 h-40">
                        <div
                          title={`${key}: ${point.leads} leads`}
                          className="w-2 rounded-t bg-emerald-500 transition-all"
                          style={{ height: `${Math.max(leadH, point.leads > 0 ? 6 : 2)}px` }}
                        />
                        <div
                          title={`${key}: ${point.calls} calls`}
                          className="w-2 rounded-t bg-sky-500 transition-all"
                          style={{ height: `${Math.max(callH, point.calls > 0 ? 6 : 2)}px` }}
                        />
                        <div
                          title={`${key}: ${point.activities} activities`}
                          className="w-2 rounded-t bg-indigo-400 transition-all"
                          style={{ height: `${Math.max(actH, point.activities > 0 ? 6 : 2)}px` }}
                        />
                        <div
                          title={`${key}: ${point.conversions} conversions`}
                          className="w-2 rounded-t bg-teal-700 transition-all"
                          style={{ height: `${Math.max(convH, point.conversions > 0 ? 6 : 2)}px` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">{shortLabel}</span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 font-semibold">
                <div className="flex flex-wrap gap-3">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" /> Leads</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-sky-500" /> Calls</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-indigo-400" /> Activities</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-teal-700" /> Conversions</span>
                </div>
                <span className="text-[10px] text-slate-400">Hover bars for exact counts</span>
              </div>

              {/* Activity Type Mix */}
              <div className="pt-2 border-t border-slate-100">
                <div className="text-[11px] font-bold text-slate-700 mb-2">Activity Mix Breakdown</div>
                <div className="flex flex-wrap gap-2">
                  {activityBreakdown.map((item) => (
                    <span
                      key={item.type}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-100 text-[11px] font-semibold text-emerald-900"
                    >
                      {item.type.replace(/_/g, ' ')}: <span className="font-mono font-bold">{item.count}</span>{' '}
                      <span className="text-emerald-700">({Math.round((item.count / totalBreakdown) * 100)}%)</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Configurable Productivity Score & Task/Conversion Outcomes */}
      <div className="crm-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-600" />
              Employee Productivity Score (Volume vs Verified Outcomes)
            </h3>
            <p className="text-xs text-slate-500">
              Weighted performance index separating activity volume (calls/leads) from real conversions, completed follow-ups & overdue penalties.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowWeightEditor(!showWeightEditor)}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600" />
            {showWeightEditor ? 'Hide Weightage Config' : 'Configure Weightage'}
          </button>
        </div>

        {showWeightEditor && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 text-xs">
            {[
              { key: 'leadGenerated', label: 'Lead Generated (+)' },
              { key: 'callConnected', label: 'Connected Call (+)' },
              { key: 'followupCompleted', label: 'Follow-up Done (+)' },
              { key: 'taskCompleted', label: 'Task Done (+)' },
              { key: 'leadConverted', label: 'Lead Converted (+)' },
              { key: 'overduePenalty', label: 'Overdue Penalty (-)' }
            ].map((w) => (
              <div key={w.key}>
                <label className="block font-bold text-slate-700 text-[11px] mb-1">{w.label}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={(weights as any)[w.key]}
                  onChange={(e) =>
                    onWeightsChange({
                      ...weights,
                      [w.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0))
                    })
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg font-mono font-bold text-slate-800"
                />
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {sortedByScore.map((emp, idx) => {
            const pct = Math.round((emp.productivityScore / maxScore) * 100);
            const totalTasks = emp.tasksCompleted + emp.pendingTasks;
            const taskRate = totalTasks > 0 ? Math.round((emp.tasksCompleted / totalTasks) * 100) : 0;

            return (
              <div
                key={emp.employeeId}
                onClick={() => onSelectEmployee(emp.employeeId)}
                className="p-3.5 rounded-xl border border-slate-200/80 bg-white hover:border-emerald-300 transition-all cursor-pointer space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-800 font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{emp.name}</div>
                      <div className="text-[10px] text-slate-500">{emp.designation} • {emp.department}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display text-lg font-black text-emerald-700 leading-none">{emp.productivityScore}</div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Score</div>
                  </div>
                </div>

                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="h-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 transition-all duration-500"
                    style={{ width: `${Math.max(pct, emp.productivityScore > 0 ? 6 : 0)}%` }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-[10px] pt-1 border-t border-slate-100">
                  <div className="bg-slate-50 rounded-lg p-1.5">
                    <span className="text-slate-400 block">Activity Volume</span>
                    <span className="font-bold text-slate-800 inline-flex items-center gap-1">
                      <PhoneCall className="w-2.5 h-2.5 text-sky-600" />
                      {emp.callsMade} calls / {emp.leadsGenerated} gen
                    </span>
                  </div>
                  <div className="bg-emerald-50/70 rounded-lg p-1.5">
                    <span className="text-emerald-700 block">Actual Results</span>
                    <span className="font-bold text-emerald-900 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                      {emp.convertedLeads} conv ({emp.conversionRate}%)
                    </span>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-1.5">
                    <span className="text-slate-400 block">Tasks & Load</span>
                    <span className="font-bold text-slate-800">
                      {taskRate}% done ({emp.pendingLeads} pend)
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
