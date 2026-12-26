import React, { useMemo, useState } from 'react';
import {
  ActivityIcon,
  BarChart3Icon,
  EyeIcon,
  LaptopIcon,
  LineChartIcon,
  RefreshCwIcon,
  SmartphoneIcon,
  UsersIcon
} from 'lucide-react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import {
  getDhakaDateParts,
  useLiveVisitorStats
} from '../../utils/visitorTracker';

function formatHourShort(hour: number): string {
  if (hour === 0) return '12a';
  if (hour < 12) return `${hour}a`;
  if (hour === 12) return '12p';
  return `${hour - 12}p`;
}

function formatHourLabel(hour: number): string {
  const start = hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`;
  const next = (hour + 1) % 24;
  const end = next === 0 ? '12 AM' : next < 12 ? `${next} AM` : next === 12 ? '12 PM' : `${next - 12} PM`;
  return `${start} – ${end}`;
}

function formatShortDate(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}`;
}

export function LiveVisitors() {
  const todayParts = useMemo(() => getDhakaDateParts(), []);
  const currentHour = Number(todayParts.hourKey);
  const [selectedDate, setSelectedDate] = useState(todayParts.dateKey);
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');
  const [activeHour, setActiveHour] = useState<number>(currentHour);
  const [refreshing, setRefreshing] = useState(false);

  const {
    loading,
    activeOnlineUsers,
    selectedDay,
    last7Days,
    total7DayVisitors,
    refresh
  } = useLiveVisitorStats(selectedDate);

  const isTodaySelected = selectedDate === todayParts.dateKey;

  const onlineCount = activeOnlineUsers.length;

  const onlineByPage = useMemo(() => {
    const map: Record<string, number> = {};
    for (const u of activeOnlineUsers) {
      map[u.path] = (map[u.path] || 0) + 1;
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [activeOnlineUsers]);

  const hourlyData = selectedDay.hourly;
  const maxHourly = Math.max(1, ...hourlyData);
  const maxDaily = Math.max(1, ...last7Days.map((d) => d.visitors));

  // SVG line chart geometry
  const svgW = 720;
  const svgH = 210;
  const padL = 28;
  const padR = 14;
  const padT = 18;
  const padB = 28;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;

  const linePoints = hourlyData.map((val, i) => {
    const x = padL + (i / 23) * innerW;
    const y = padT + innerH - (val / maxHourly) * innerH;
    return { x, y, val, hour: i };
  });
  const polylinePath = linePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = [
    `M ${linePoints[0].x.toFixed(1)},${(padT + innerH).toFixed(1)}`,
    ...linePoints.map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`),
    `L ${linePoints[23].x.toFixed(1)},${(padT + innerH).toFixed(1)}`,
    'Z'
  ].join(' ');

  const handleRefresh = () => {
    setRefreshing(true);
    refresh();
    window.setTimeout(() => setRefreshing(false), 500);
  };

  return (
    <AdminLayout title="Live Visitors & Traffic">
      <div className="space-y-4 pb-10">
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-2">
          <h1 className="flex items-center gap-1.5 text-[16px] font-bold text-[#0f0f0f] dark:text-white">
            <ActivityIcon className="h-4 w-4 text-emerald-500" />
            ভিজিটর
          </h1>
          <button
            type="button"
            onClick={handleRefresh}
            aria-label="রিফ্রেশ"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[#505050] hover:bg-black/5 dark:text-white/70 dark:hover:bg-white/10"
          >
            <RefreshCwIcon size={13} className={refreshing ? 'animate-spin' : ''} />
            রিফ্রেশ
          </button>
        </div>

        {/* 4 Compact Stat Items (no bulky backgrounds or extra subtext) */}
        <div className="grid grid-cols-4 gap-1 border-b border-black/10 pb-3 dark:border-white/10">
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
              </span>
              অনলাইন
            </div>
            <p className="mt-0.5 text-[17px] font-bold leading-tight text-emerald-700 dark:text-emerald-400">
              {onlineCount}
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
              <UsersIcon size={11} />
              {isTodaySelected ? 'আজ' : formatShortDate(selectedDate)}
            </div>
            <p className="mt-0.5 text-[17px] font-bold leading-tight text-amber-700 dark:text-amber-400">
              {loading ? '...' : selectedDay.visitors}
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-[#505050] dark:text-white/65">
              <EyeIcon size={11} className="text-sky-600 dark:text-sky-400" />
              ভিউ
            </div>
            <p className="mt-0.5 text-[17px] font-bold leading-tight text-[#0f0f0f] dark:text-white">
              {loading ? '...' : selectedDay.pageViews}
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-[#505050] dark:text-white/65">
              <BarChart3Icon size={11} className="text-purple-600 dark:text-purple-400" />
              ৭ দিন
            </div>
            <p className="mt-0.5 text-[17px] font-bold leading-tight text-[#0f0f0f] dark:text-white">
              {loading ? '...' : total7DayVisitors}
            </p>
          </div>
        </div>

        {/* 24-Hour Visitor Graph */}
        <section className="rounded-xl border border-black/10 bg-white p-3.5 shadow-sm dark:border-white/10 dark:bg-panel">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-bold text-[#0f0f0f] dark:text-white">
                {isTodaySelected ? '২৪ ঘণ্টার গ্রাফ' : `${formatShortDate(selectedDate)} · ২৪ ঘণ্টা`}
              </h2>
              <p className="text-[11px] text-[#606060] dark:text-white/60">
                <span className="font-semibold text-[#0f0f0f] dark:text-white">{formatHourLabel(activeHour)}</span> —{' '}
                <span className="font-bold text-brand">{hourlyData[activeHour] || 0}</span>
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-black/5 p-1 dark:bg-white/10">
              <button
                type="button"
                onClick={() => setChartType('bar')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                  chartType === 'bar'
                    ? 'bg-[#0f0f0f] text-white dark:bg-white dark:text-[#0f0f0f]'
                    : 'text-[#505050] dark:text-white/70'
                }`}
              >
                <BarChart3Icon size={13} />
                বার
              </button>
              <button
                type="button"
                onClick={() => setChartType('line')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                  chartType === 'line'
                    ? 'bg-[#0f0f0f] text-white dark:bg-white dark:text-[#0f0f0f]'
                    : 'text-[#505050] dark:text-white/70'
                }`}
              >
                <LineChartIcon size={13} />
                লাইন
              </button>
            </div>
          </div>

          {chartType === 'bar' ? (
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[560px]">
                <div className="flex h-[180px] items-end gap-1.5 border-b border-black/10 px-1 pb-1 dark:border-white/10">
                  {hourlyData.map((val, hour) => {
                    const heightPct = val > 0 ? Math.max(8, Math.round((val / maxHourly) * 100)) : 2;
                    const isSelected = activeHour === hour;
                    const isCurrent = isTodaySelected && hour === currentHour;
                    return (
                      <button
                        key={hour}
                        type="button"
                        onClick={() => setActiveHour(hour)}
                        onMouseEnter={() => setActiveHour(hour)}
                        title={`${formatHourLabel(hour)}: ${val} জন`}
                        className="group relative flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
                      >
                        {val > 0 && (
                          <span
                            className={`mb-1 text-[9.5px] font-bold transition-opacity ${
                              isSelected ? 'text-brand opacity-100' : 'text-[#606060] opacity-70 group-hover:opacity-100 dark:text-white/60'
                            }`}
                          >
                            {val}
                          </span>
                        )}
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            isSelected
                              ? 'bg-brand'
                              : isCurrent
                                ? 'bg-emerald-500'
                                : val > 0
                                  ? 'bg-[#0f0f0f]/80 hover:bg-brand/80 dark:bg-white/65'
                                  : 'bg-black/10 dark:bg-white/10'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 flex gap-1.5 px-1">
                  {hourlyData.map((_, hour) => (
                    <span
                      key={hour}
                      className={`flex-1 text-center text-[9.5px] font-medium ${
                        activeHour === hour
                          ? 'font-bold text-brand'
                          : isTodaySelected && hour === currentHour
                            ? 'font-bold text-emerald-600 dark:text-emerald-400'
                            : 'text-[#707070] dark:text-white/45'
                      }`}
                    >
                      {hour % 2 === 0 || activeHour === hour ? formatHourShort(hour) : ''}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto pb-1">
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-[210px] w-full min-w-[560px]">
                <defs>
                  <linearGradient id="mkVisitorGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ff7a18" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#ff7a18" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + innerH - t * innerH;
                  const labelVal = Math.round(t * maxHourly);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={svgW - padR}
                        y1={y}
                        y2={y}
                        stroke="currentColor"
                        strokeOpacity="0.1"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="10"
                        fill="currentColor"
                        opacity="0.55"
                      >
                        {labelVal}
                      </text>
                    </g>
                  );
                })}
                <path d={areaPath} fill="url(#mkVisitorGrad)" />
                <polyline
                  fill="none"
                  stroke="#ff7a18"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylinePath}
                />
                {linePoints.map((p) => {
                  const isSel = activeHour === p.hour;
                  const isCur = isTodaySelected && p.hour === currentHour;
                  return (
                    <g
                      key={p.hour}
                      className="cursor-pointer"
                      onClick={() => setActiveHour(p.hour)}
                      onMouseEnter={() => setActiveHour(p.hour)}
                    >
                      <circle cx={p.x} cy={p.y} r="10" fill="transparent" />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={isSel ? 5.5 : p.val > 0 || isCur ? 3.5 : 2}
                        fill={isCur ? '#10b981' : '#ff7a18'}
                        stroke="#fff"
                        strokeWidth={isSel ? 2 : 1}
                      />
                      {(p.hour % 3 === 0 || isSel) && (
                        <text
                          x={p.x}
                          y={svgH - 8}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight={isSel ? 'bold' : 'normal'}
                          fill={isSel ? '#ff7a18' : 'currentColor'}
                          opacity={isSel ? 1 : 0.6}
                        >
                          {formatHourShort(p.hour)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        {/* Bottom 2-column Breakdown: Last 7 Days + Live Active Pages & Devices */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Last 7 Days Bar Chart (Click any day to inspect its 24h graph) */}
          <section className="rounded-xl border border-black/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-panel">
            <h2 className="mb-3 text-[14px] font-bold text-[#0f0f0f] dark:text-white">
              গত ৭ দিন
            </h2>
            <div className="space-y-2.5">
              {last7Days.map((day) => {
                const widthPct = day.visitors > 0 ? Math.max(6, Math.round((day.visitors / maxDaily) * 100)) : 2;
                const isSelected = day.dateKey === selectedDate;
                const isToday = day.dateKey === todayParts.dateKey;
                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    onClick={() => setSelectedDate(day.dateKey)}
                    className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-brand/10 ring-1 ring-brand/30'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className="w-16 shrink-0 text-[12px] font-semibold text-[#0f0f0f] dark:text-white">
                      {isToday ? 'আজ' : formatShortDate(day.dateKey)}
                    </span>
                    <div className="h-3 flex-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isSelected ? 'bg-brand' : 'bg-emerald-500/80'
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="w-14 shrink-0 text-right text-[12px] font-bold text-[#0f0f0f] dark:text-white">
                      {day.visitors} জন
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right: Live Active Pages & Today's Device Breakdown */}
          <div className="space-y-4">
            <section className="rounded-xl border border-black/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-panel">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-[#0f0f0f] dark:text-white">
                  অনলাইন ইউজাররা কোন পেজে আছে
                </h2>
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  {onlineCount} লাইভ
                </span>
              </div>
              {onlineByPage.length === 0 ? (
                <p className="py-4 text-center text-[12.5px] text-[#707070] dark:text-white/50">
                  এই মুহূর্তে পাবলিক পেজে কেউ অনলাইনে নেই।
                </p>
              ) : (
                <div className="space-y-2">
                  {onlineByPage.map(([page, count]) => (
                    <div
                      key={page}
                      className="flex items-center justify-between rounded-lg bg-black/[0.03] px-3 py-2 text-[13px] dark:bg-white/5"
                    >
                      <span className="font-medium text-[#0f0f0f] dark:text-white">{page}</span>
                      <span className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        {count} জন
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-black/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-panel">
              <h2 className="mb-3 text-[15px] font-bold text-[#0f0f0f] dark:text-white">
                ডিভাইস হিসাব ({isTodaySelected ? 'আজ' : formatShortDate(selectedDate)})
              </h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-black/[0.03] p-2.5 dark:bg-white/5">
                  <SmartphoneIcon size={16} className="mx-auto text-emerald-600 dark:text-emerald-400" />
                  <p className="mt-1 text-[16px] font-extrabold text-[#0f0f0f] dark:text-white">
                    {selectedDay.devices.Android}
                  </p>
                  <p className="text-[10.5px] text-[#707070] dark:text-white/55">Android</p>
                </div>
                <div className="rounded-lg bg-black/[0.03] p-2.5 dark:bg-white/5">
                  <SmartphoneIcon size={16} className="mx-auto text-sky-600 dark:text-sky-400" />
                  <p className="mt-1 text-[16px] font-extrabold text-[#0f0f0f] dark:text-white">
                    {selectedDay.devices.iOS}
                  </p>
                  <p className="text-[10.5px] text-[#707070] dark:text-white/55">iPhone</p>
                </div>
                <div className="rounded-lg bg-black/[0.03] p-2.5 dark:bg-white/5">
                  <LaptopIcon size={16} className="mx-auto text-purple-600 dark:text-purple-400" />
                  <p className="mt-1 text-[16px] font-extrabold text-[#0f0f0f] dark:text-white">
                    {selectedDay.devices.Desktop}
                  </p>
                  <p className="text-[10.5px] text-[#707070] dark:text-white/55">Desktop</p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
