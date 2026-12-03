/* k.physio — منطق الحسابات (بدون واجهة) */
(function (root) {
'use strict';

const DAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const PATTERNS = {
  sat: { label: 'السبت – الإثنين – الأربعاء', days: [6, 1, 3] },
  sun: { label: 'الأحد – الثلاثاء – الخميس', days: [0, 2, 4] },
  all: { label: 'طوال الأسبوع (ما عدا الجمعة)', days: [6, 0, 1, 2, 3, 4] },
  custom: { label: 'أختار الأيام بنفسي', days: [] }
};
const STATUS = { present: 'حضر', makeup: 'جلسة تعويضية', excused: 'غياب بعذر', absent: 'غياب بدون عذر' };
const METHODS = { cash: 'كاش', insta: 'إنستاباي' };
const SYSTEMS = { hour: 'بالساعة', percent: 'نسبة من سعر الجلسة', salary: 'مرتب ثابت شهرياً' };

const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const today = () => iso(new Date());
const monthOf = date => date.slice(0, 7);
const dayName = date => DAY_NAMES[parseDate(date).getDay()];
const monthName = m => MONTH_NAMES[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);
const addMonths = (m, n) => { const d = parseDate(m + '-01'); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = (list, f) => round(list.reduce((t, x) => t + (Number(f(x)) || 0), 0));

function monthDates(month) {
  const out = [], d = parseDate(month + '-01'), m = d.getMonth();
  while (d.getMonth() === m) { out.push(iso(d)); d.setDate(d.getDate() + 1); }
  return out;
}

function emptyData() {
  return {
    app: 'k.physio', version: 1,
    children: [], attendance: [], payments: [], doctors: [], expenses: [], transfers: [],
    incomes: [], evals: [], notes: [], files: [], slots: [],
    settings: { pin: '1225', theme: '', openingCash: 0, openingInsta: 0, lastBackup: '', navOrder: [], workStart: '12:00', workEnd: '21:00' }
  };
}

/* ---------- جدول الأيام ---------- */
function defaultDates(child, month) {
  const days = child.pattern === 'custom' ? (child.days || []) : PATTERNS[child.pattern || 'sat'].days;
  return monthDates(month).filter(d => days.includes(parseDate(d).getDay()) && (!child.start || d >= child.start));
}
function scheduledDates(child, month) {
  const o = child.overrides && child.overrides[month];
  return o ? o.slice().sort() : defaultDates(child, month);
}

/* ---------- حساب الطفل ---------- */
const isAttended = a => a.status === 'present' || a.status === 'makeup';
const charge = a => isAttended(a) ? round(a.price * a.hours) : 0;
const paySigned = p => p.type === 'refund' ? -p.amount : p.amount;

function childAccount(data, child, month) {
  const att = data.attendance.filter(a => a.childId === child.id).sort((a, b) => a.date.localeCompare(b.date));
  const pays = data.payments.filter(p => p.childId === child.id).sort((a, b) => a.date.localeCompare(b.date));
  const opening = Number(child.opening) || 0;
  const balance = round(opening + sum(pays, paySigned) - sum(att, charge));
  const res = { balance, att, pays, totalPaid: sum(pays, paySigned), totalCharged: sum(att, charge) };
  if (month) {
    const mAtt = att.filter(a => monthOf(a.date) === month);
    const mPays = pays.filter(p => monthOf(p.date) === month);
    const carried = round(opening
      + sum(pays.filter(p => monthOf(p.date) < month), paySigned)
      - sum(att.filter(a => monthOf(a.date) < month), charge));
    const paid = sum(mPays, paySigned), charged = sum(mAtt, charge);
    res.month = {
      att: mAtt, pays: mPays, carried, paid, charged,
      closing: round(carried + paid - charged),
      sessions: mAtt.filter(isAttended).length,
      hours: sum(mAtt.filter(isAttended), a => a.hours),
      excused: mAtt.filter(a => a.status === 'excused').length,
      absent: mAtt.filter(a => a.status === 'absent').length,
      scheduled: scheduledDates(child, month)
    };
  }
  return res;
}

/* المبلغ المتوقع لباقي أيام الشهر من تاريخ معين */
function remainingEstimate(data, child, month, from) {
  const done = new Set(data.attendance.filter(a => a.childId === child.id).map(a => a.date));
  const left = scheduledDates(child, month).filter(d => !done.has(d) && d >= from);
  const cost = round(left.length * child.price * (child.hours || 1));
  const balance = childAccount(data, child).balance;
  return { count: left.length, cost, required: Math.max(0, round(cost - balance)) };
}

/* 'debt' متأخرات ، 'low' رصيد يكفي جلستين أو أقل */
function childAlert(data, child) {
  if (child.evalOnly) return '';
  const balance = childAccount(data, child).balance;
  if (balance < 0) return 'debt';
  if (child.active !== false && balance <= child.price * 2) return 'low';
  return '';
}

/* ---------- حساب الدكتور ---------- */
function termFor(doctor, month) {
  const terms = (doctor.terms || []).slice().sort((a, b) => a.from.localeCompare(b.from));
  let found = null;
  for (const t of terms) if (t.from <= month) found = t;
  return found;
}

function doctorSessions(data, doctorId) {
  const out = [];
  for (const a of data.attendance) {
    if (!isAttended(a)) continue;
    for (const d of a.doctors || []) {
      if (d.id === doctorId) out.push({ id: a.id, date: a.date, childId: a.childId, hours: d.hours, price: a.price });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function doctorMonthDue(doctor, sessions, month, nowMonth) {
  /* لو مفيش نظام ساري في الشهر ده بنستخدم أقدم نظام للجلسات المسجلة */
  const term = termFor(doctor, month);
  const t = term || (doctor.terms || []).slice().sort((a, b) => a.from.localeCompare(b.from))[0];
  const list = sessions.filter(s => monthOf(s.date) === month);
  const hours = sum(list, s => s.hours);
  const sessionValue = sum(list, s => s.price * s.hours);
  let due = 0;
  if (t) {
    if (t.system === 'hour') due = round(hours * t.value);
    else if (t.system === 'percent') due = round(sessionValue * t.value / 100);
    else if (term && month <= nowMonth && (!doctor.endMonth || month <= doctor.endMonth)) due = round(term.value);
  }
  return { due, hours, sessionValue, count: list.length, list, term: t };
}

function doctorMonths(data, doctor, nowMonth) {
  const months = [];
  const dates = doctorSessions(data, doctor.id).map(s => monthOf(s.date))
    .concat(data.expenses.filter(e => e.doctorId === doctor.id).map(e => monthOf(e.date)))
    .concat((doctor.terms || []).map(t => t.from));
  if (!dates.length) return months;
  dates.sort();
  const last = dates[dates.length - 1] > nowMonth ? dates[dates.length - 1] : nowMonth;
  for (let m = dates[0]; m <= last; m = addMonths(m, 1)) months.push(m);
  return months;
}

function doctorAccount(data, doctor, month, nowMonth) {
  nowMonth = nowMonth || monthOf(today());
  const sessions = doctorSessions(data, doctor.id);
  const money = data.expenses.filter(e => e.doctorId === doctor.id);
  let carried = Number(doctor.opening) || 0;
  for (const m of doctorMonths(data, doctor, nowMonth)) {
    if (m >= month) break;
    carried = round(carried + doctorMonthDue(doctor, sessions, m, nowMonth).due
      - sum(money.filter(e => monthOf(e.date) === m), e => e.amount));
  }
  const cur = doctorMonthDue(doctor, sessions, month, nowMonth);
  const mMoney = money.filter(e => monthOf(e.date) === month).sort((a, b) => a.date.localeCompare(b.date));
  const advances = sum(mMoney.filter(e => e.category === 'advance'), e => e.amount);
  const paid = sum(mMoney.filter(e => e.category === 'salary'), e => e.amount);
  const days = {};
  for (const s of cur.list) days[s.date] = round((days[s.date] || 0) + s.hours);
  return Object.assign(cur, {
    carried, advances, paid, money: mMoney, days,
    remaining: round(carried + cur.due - advances - paid),
    totalHours: sum(sessions, s => s.hours)
  });
}

/* ---------- الخزنة ---------- */
function treasury(data) {
  const out = {};
  for (const m of ['cash', 'insta']) {
    out[m] = round((Number(m === 'cash' ? data.settings.openingCash : data.settings.openingInsta) || 0)
      + sum(data.payments.filter(p => p.method === m), paySigned)
      + sum((data.incomes || []).filter(i => i.method === m), i => i.amount)
      + sum((data.evals || []).filter(v => v.method === m), v => v.amount)
      - sum(data.expenses.filter(e => e.method === m), e => e.amount)
      + sum(data.transfers.filter(t => t.from !== m), t => t.amount)
      - sum(data.transfers.filter(t => t.from === m), t => t.amount));
  }
  out.total = round(out.cash + out.insta);
  return out;
}

function monthReport(data, month, nowMonth) {
  nowMonth = nowMonth || monthOf(today());
  const pays = data.payments.filter(p => monthOf(p.date) === month);
  const exps = data.expenses.filter(e => monthOf(e.date) === month);
  const att = data.attendance.filter(a => monthOf(a.date) === month);
  const doctorDues = sum(data.doctors, d => doctorMonthDue(d, doctorSessions(data, d.id), month, nowMonth).due);
  const incomes = (data.incomes || []).filter(i => monthOf(i.date) === month);
  const evals = (data.evals || []).filter(v => monthOf(v.date) === month);
  const all = pays.map(p => ({ method: p.method, amount: paySigned(p) })).concat(incomes, evals);
  const r = {
    collectedCash: sum(all.filter(p => p.method === 'cash'), p => p.amount),
    collectedInsta: sum(all.filter(p => p.method === 'insta'), p => p.amount),
    childPayments: sum(pays, paySigned),
    evalFees: sum(evals, v => v.amount),
    otherIncome: sum(incomes, i => i.amount),
    profitIncome: sum(incomes.filter(i => i.inProfit), i => i.amount),
    center: sum(exps.filter(e => e.category === 'center'), e => e.amount),
    advances: sum(exps.filter(e => e.category === 'advance'), e => e.amount),
    salaries: sum(exps.filter(e => e.category === 'salary'), e => e.amount),
    sessions: att.filter(isAttended).length,
    hours: sum(att.filter(isAttended), a => a.hours),
    revenue: sum(att, charge),
    doctorDues
  };
  r.collected = round(r.collectedCash + r.collectedInsta);
  r.spent = round(r.center + r.advances + r.salaries);
  r.netCash = round(r.collected - r.spent);
  r.profit = round(r.revenue + r.evalFees + r.profitIncome - r.center - r.doctorDues);
  return r;
}

/* ---------- المواعيد (أسبوعية) ---------- */
const WORK_DAYS = [6, 0, 1, 2, 3, 4];
const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = n => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
const timeLabel = t => { const h = Number(t.slice(0, 2)), m = t.slice(3, 5); return (h % 12 || 12) + (m === '00' ? '' : ':' + m) + (h < 12 ? ' ص' : ' م'); };
const rangeLabel = s => `من ${timeLabel(s.from)} إلى ${timeLabel(s.to)}`;
const bySlotTime = (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to);
const overlaps = (a, b) => a.day === b.day && a.from < b.to && b.from < a.to;
/* الفترات الفاضية بين بداية ونهاية الشغل */
function freeIntervals(slots, start, end) {
  const out = [];
  let cursor = toMin(start);
  const last = toMin(end);
  for (const s of slots.slice().sort(bySlotTime)) {
    const a = toMin(s.from), b = toMin(s.to);
    if (a > cursor && cursor < last) out.push({ from: fromMin(cursor), to: fromMin(Math.min(a, last)) });
    cursor = Math.max(cursor, b);
  }
  if (cursor < last) out.push({ from: fromMin(cursor), to: fromMin(last) });
  return out;
}

/* ---------- أدوات ---------- */
const toLatin = s => String(s == null ? '' : s)
  .replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660)
  .replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6F0)
  .replace(/٫/g, '.').replace(/[٬,]/g, '');

/* رقم مصري افتراضياً */
function waNumber(phone) {
  const raw = toLatin(phone).trim();
  let n = raw.replace(/\D/g, '');
  if (!n) return '';
  if (raw.startsWith('+')) return n;
  if (n.startsWith('00')) return n.slice(2);
  if (n.startsWith('0')) return '20' + n.slice(1);
  if (n.length === 10 && n.startsWith('1')) return '20' + n;
  return n;
}

const api = {
  DAY_NAMES, PATTERNS, STATUS, METHODS, SYSTEMS, pad, iso, parseDate, today, monthOf, dayName, monthName, addMonths,
  round, sum, monthDates, emptyData, defaultDates, scheduledDates, isAttended, charge, paySigned, childAccount,
  remainingEstimate, childAlert, WORK_DAYS, toMin, fromMin, timeLabel, rangeLabel, bySlotTime, overlaps, freeIntervals, termFor, doctorSessions, doctorAccount, treasury, monthReport, toLatin, waNumber
};
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
