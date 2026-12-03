/* k.physio — الواجهة */
(function () {
'use strict';
const C = Core;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const money = n => '<span class="money"><bdi>' + C.round(n).toLocaleString('en-US') + '</bdi> ج.م</span>';
const plain = n => C.round(n).toLocaleString('en-US') + ' ج.م';
const num = v => { const n = Number(C.toLatin(v).trim()); return Number.isFinite(n) ? n : NaN; };
const nowMonth = () => C.monthOf(C.today());
const shortDate = d => C.dayName(d) + ' ' + Number(d.slice(8)) + '/' + Number(d.slice(5, 7));

let data = C.emptyData();
let db = null;
const ui = { date: C.today(), month: nowMonth(), search: '', showArchived: false };
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('kphysio') : null;

/* ---------- التخزين المحلي (IndexedDB) ---------- */
function openDb() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('kphysio', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('store');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
function readData() {
  return new Promise((ok, fail) => {
    const r = db.transaction('store').objectStore('store').get('data');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
function save() {
  return new Promise(ok => {
    const t = db.transaction('store', 'readwrite');
    t.objectStore('store').put(data, 'data');
    t.oncomplete = () => { if (channel) channel.postMessage('saved'); ok(true); };
    t.onabort = t.onerror = () => { alert('تعذر حفظ البيانات! تأكد من وجود مساحة على الجهاز وخد نسخة احتياطية.'); ok(false); };
  });
}
function normalize(d) {
  const base = C.emptyData();
  const out = Object.assign(base, d);
  out.settings = Object.assign(C.emptyData().settings, d && d.settings);
  return out;
}
async function commit(message) {
  await save();
  render();
  if (message) toast(message);
}

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- عناصر مشتركة ---------- */
const child = id => data.children.find(c => c.id === id);
const doctor = id => data.doctors.find(d => d.id === id);
const childName = id => (child(id) || { name: 'طفل محذوف' }).name;
const doctorName = id => (doctor(id) || { name: 'دكتور محذوف' }).name;
const byName = (a, b) => a.name.localeCompare(b.name, 'ar');
const activeChildren = () => data.children.filter(c => c.active !== false).sort(byName);

const btn = (label, act, id, cls) => `<button type="button" class="btn ${cls || ''}" data-act="${act}"${id ? ` data-id="${esc(id)}"` : ''}>${label}</button>`;
const stat = (label, value, cls) => `<div class="stat"><span>${label}</span><b class="${cls || ''}">${value}</b></div>`;
const card = (title, body) => `<section class="card">${title ? `<h2>${title}</h2>` : ''}${body}</section>`;
const empty = text => `<p class="muted">${text}</p>`;
const table = (heads, rows, none) => rows.length
  ? `<div class="table"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td data-label="${heads[i]}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : empty(none || 'لا توجد بيانات');
const balanceText = b => b < 0 ? `<b class="neg">عليه ${money(-b)}</b>` : `<b class="pos">له ${money(b)}</b>`;
const alertTag = c => {
  const a = C.childAlert(data, c);
  return a === 'debt' ? '<span class="tag debt">متأخرات</span>' : a === 'low' ? '<span class="tag low">الرصيد قرب يخلص</span>' : '';
};
const monthInput = () => `<input type="month" value="${ui.month}" data-change="month" aria-label="الشهر">`;
const opts = (map, selected) => Object.entries(map).map(([v, l]) => `<option value="${esc(v)}"${v === String(selected) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const field = (label, name, value, attrs) => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs || ''}></label>`;
const numField = (label, name, value, required) => field(label, name, value, 'type="text" inputmode="decimal"' + (required ? ' required' : ''));
const dateField = value => `<label>التاريخ<br><input type="date" name="date" value="${esc(value)}" required></label>`;
const selectField = (label, name, map, selected, attrs) => `<label>${label}<select name="${name}" ${attrs || ''}>${opts(map, selected)}</select></label>`;
const noteField = value => `<label>ملاحظة (اختياري)<textarea name="note">${esc(value)}</textarea></label>`;

/* ---------- النوافذ ---------- */
const modal = $('#modal');
let submitHandler = null;
function openModal(title, body, onSubmit, submitLabel, extra) {
  submitHandler = onSubmit;
  modal.innerHTML = `<form novalidate><h2>${title}</h2>${body}<p class="neg" id="formError" role="alert"></p>
    <div class="actions">${onSubmit ? `<button class="btn primary">${submitLabel || 'حفظ'}</button>` : ''}${btn('إلغاء', 'close')}${extra || ''}</div></form>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
const closeModal = () => { modal.close(); modal.innerHTML = ''; submitHandler = null; };
modal.addEventListener('cancel', () => { submitHandler = null; });
modal.addEventListener('submit', async e => {
  e.preventDefault();
  if (!submitHandler) return;
  const form = e.target;
  const missing = [...form.querySelectorAll('[required]')].find(i => !i.value.trim());
  if (missing) { $('#formError').textContent = 'من فضلك اكمل الحقول المطلوبة'; missing.focus(); return; }
  const handler = submitHandler;
  submitHandler = null;
  const error = await handler(Object.fromEntries(new FormData(form)), form);
  if (error) { submitHandler = handler; $('#formError').textContent = error; }
});
const done = async message => { closeModal(); await commit(message); };

/* ---------- الصفحات ---------- */
const NAV = [['home', 'الرئيسية'], ['children', 'الأطفال'], ['attendance', 'الحضور اليومي'], ['doctors', 'الدكاترة'], ['accounts', 'الحسابات'], ['settings', 'الإعدادات']];
const route = () => { const [page, id] = location.hash.slice(1).split('/'); return { page: page || 'home', id }; };

function render() {
  const { page, id } = route();
  const debts = data.children.filter(c => C.childAlert(data, c) === 'debt').length;
  const current = page === 'child' ? 'children' : page === 'doctor' ? 'doctors' : page;
  $('#nav').innerHTML = NAV.map(([k, l]) => `<a href="#${k}" class="${k === current ? 'on' : ''}">${l}${k === 'children' && debts ? ` <span class="tag debt">${debts}</span>` : ''}</a>`).join('');
  const pages = { home, children: childrenPage, child: childPage, attendance: attendancePage, doctors: doctorsPage, doctor: doctorPage, accounts: accountsPage, settings: settingsPage };
  $('#view').innerHTML = (pages[page] || home)(id);
}

function backupBanner() {
  if (!data.children.length) return '';
  const last = data.settings.lastBackup;
  if (last && (C.parseDate(C.today()) - C.parseDate(last)) / 864e5 < 7) return '';
  return `<div class="alert low">${last ? 'آخر نسخة احتياطية من أسبوع أو أكتر.' : 'لسه مفيش نسخة احتياطية.'} ${btn('خد نسخة دلوقتي', 'export', '', 'small')}</div>`;
}

function childRow(c, extra) {
  const b = C.childAccount(data, c).balance;
  return `<div class="row"><div><a href="#child/${esc(c.id)}"><b>${esc(c.name)}</b></a> ${alertTag(c)}<small>${balanceText(b)} · سعر الساعة ${money(c.price)}</small></div>${extra || ''}</div>`;
}

function home() {
  const t = C.treasury(data), today = C.today();
  const expected = activeChildren().filter(c => C.scheduledDates(c, nowMonth()).includes(today));
  const todays = data.attendance.filter(a => a.date === today);
  const debts = data.children.filter(c => C.childAlert(data, c) === 'debt');
  const low = activeChildren().filter(c => C.childAlert(data, c) === 'low');
  return `<div class="head"><h1>${C.dayName(today)} ${Number(today.slice(8))} ${C.monthName(nowMonth())}</h1></div>${backupBanner()}
  <div class="grid">${stat('متوقع حضورهم النهارده', expected.length)}${stat('حضروا النهارده', todays.filter(C.isAttended).length)}
  ${stat('كاش', money(t.cash))}${stat('إنستاباي', money(t.insta))}${stat('الإجمالي', money(t.total))}</div>
  ${card('المتأخرات', debts.length ? debts.map(c => childRow(c, btn('تسجيل دفعة', 'pay', c.id, 'small'))).join('') : empty('لا يوجد متأخرات'))}
  ${card('رصيدهم يكفي جلستين أو أقل', low.length ? low.map(c => childRow(c, btn('تسجيل دفعة', 'pay', c.id, 'small'))).join('') : empty('لا يوجد'))}`;
}

function childrenList() {
  const q = ui.search.trim();
  const list = data.children.filter(c => (ui.showArchived || c.active !== false) && (!q || c.name.includes(q) || C.toLatin(c.phone).includes(C.toLatin(q)))).sort(byName);
  return list.length ? list.map(c => childRow(c, c.active === false ? '<span class="tag">متوقف</span>' : '')).join('') : empty('لا يوجد أطفال');
}
function childrenPage() {
  return `<div class="head"><h1>الأطفال</h1>${btn('+ إضافة طفل', 'childForm', '', 'primary')}</div>
  <section class="card"><label>بحث بالاسم أو رقم التليفون<input data-input="search" value="${esc(ui.search)}"></label>
  <label class="check"><input type="checkbox" data-change="archived" ${ui.showArchived ? 'checked' : ''}> إظهار المتوقفين</label>
  <div id="childList">${childrenList()}</div></section>`;
}

function calendar(c, month) {
  const dates = new Set(C.scheduledDates(c, month));
  const attended = new Set(data.attendance.filter(a => a.childId === c.id && C.isAttended(a)).map(a => a.date));
  const order = [6, 0, 1, 2, 3, 4, 5];
  const all = C.monthDates(month);
  const blanks = order.indexOf(C.parseDate(all[0]).getDay());
  return `<div class="cal">${order.map(d => `<span>${C.DAY_NAMES[d]}</span>`).join('')}${'<i></i>'.repeat(blanks)}
  ${all.map(d => `<button type="button" data-act="toggleDay" data-id="${esc(c.id)}" data-date="${d}" aria-pressed="${dates.has(d)}" class="${dates.has(d) ? 'sel' : ''} ${attended.has(d) ? 'done' : ''}">${Number(d.slice(8))}</button>`).join('')}</div>`;
}

const doctorsText = a => (a.doctors || []).map(d => `${esc(doctorName(d.id))} (${d.hours} س)`).join('، ') || '—';
const editDel = (kind, id) => `<span class="actions">${btn('تعديل', kind + 'Edit', id, 'small')}${btn('مسح', kind + 'Del', id, 'small danger')}</span>`;

function childPage(id) {
  const c = child(id);
  if (!c) return empty('الطفل غير موجود');
  const acc = C.childAccount(data, c, ui.month), m = acc.month, alert = C.childAlert(data, c);
  const est = C.remainingEstimate(data, c, ui.month, ui.month === nowMonth() ? C.today() : ui.month > nowMonth() ? ui.month + '-01' : '9999-99-99');
  return `<div class="head"><h1>${esc(c.name)}${c.active === false ? ' <span class="tag">متوقف</span>' : ''}</h1>
    <div class="actions">${btn('تسجيل دفعة', 'pay', c.id, 'primary')}${btn('تسجيل حضور', 'attendForm', c.id)}${btn('تعديل البيانات', 'childForm', c.id)}</div></div>
  ${alert === 'debt' ? `<div class="alert debt" role="alert">تنبيه: على الطفل متأخرات ${money(-acc.balance)}</div>` : ''}
  ${alert === 'low' ? `<div class="alert low">رصيد الطفل (${money(acc.balance)}) يكفي جلستين أو أقل</div>` : ''}
  ${card('بيانات الطفل', `<div class="cols">
    <div>التليفون: <bdi>${esc(c.phone)}</bdi></div><div>السن: ${esc(c.age) || '—'}</div><div>العنوان: ${esc(c.address) || '—'}</div>
    <div>سعر الجلسة (ساعة): ${money(c.price)}</div><div>المدة المعتادة: ${c.hours === 2 ? 'ساعتين' : 'ساعة'}</div><div>الأيام: ${esc(c.pattern === 'custom' ? (c.days || []).map(d => C.DAY_NAMES[d]).join('، ') || 'بالتاريخ' : C.PATTERNS[c.pattern].label)}</div>
    ${c.note ? `<div>ملاحظات: ${esc(c.note)}</div>` : ''}</div>`)}
  <div class="head"><h2>كشف حساب ${C.monthName(ui.month)}</h2><div class="actions">${monthInput()}
    ${btn('واتساب: الحساب', 'waAccount', c.id)}${btn('واتساب: مراجعة الحضور', 'waAttend', c.id)}${btn('طباعة / PDF', 'print')}</div></div>
  <div class="grid">${stat('مرحّل من قبل', money(m.carried), m.carried < 0 ? 'neg' : '')}${stat('المدفوع في الشهر', money(m.paid))}
    ${stat('المخصوم', money(m.charged))}${stat('رصيد آخر الشهر', money(m.closing), m.closing < 0 ? 'neg' : 'pos')}
    ${stat('عدد الجلسات', m.sessions)}${stat('عدد الساعات', m.hours)}${stat('الغياب (بعذر / بدون)', m.excused + ' / ' + m.absent)}
    ${stat('المطلوب لباقي الشهر', money(est.required))}</div>
  <p class="muted">باقي ${est.count} يوم مجدول بتكلفة متوقعة ${money(est.cost)} · الرصيد الحالي لكل الشهور: ${balanceText(acc.balance)}</p>
  ${card('الحضور والغياب', table(['التاريخ', 'الحالة', 'المدة', 'المخصوم', 'الدكتور', 'ملاحظة', ''],
    m.att.map(a => [shortDate(a.date), C.STATUS[a.status], C.isAttended(a) ? a.hours + ' س' : '—', money(C.charge(a)), C.isAttended(a) ? doctorsText(a) : '—', esc(a.note), editDel('att', a.id)])))}
  ${card('الدفعات', table(['التاريخ', 'النوع', 'المبلغ', 'الطريقة', 'ملاحظة', ''],
    m.pays.map(p => [shortDate(p.date), p.type === 'refund' ? 'استرجاع' : 'دفع', money(p.amount), C.METHODS[p.method], esc(p.note), editDel('pay', p.id)])))}
  ${card(`أيام الحضور في ${C.monthName(ui.month)} (${m.scheduled.length} يوم)`, `<p class="muted no-print">دوس على أي يوم لإضافته أو حذفه من جدول الشهر ده. الإطار الأخضر = حضر.</p>
    ${calendar(c, ui.month)}<p>${m.scheduled.map(d => `<span class="tag">${shortDate(d)}</span>`).join(' ')}</p>
    ${c.overrides && c.overrides[ui.month] ? btn('رجوع للجدول التلقائي', 'resetDays', c.id, 'small') : ''}`)}`;
}

function attendancePage() {
  const date = ui.date;
  const records = data.attendance.filter(a => a.date === date);
  const recorded = new Set(records.map(a => a.childId));
  const expected = activeChildren().filter(c => !recorded.has(c.id) && C.scheduledDates(c, C.monthOf(date)).includes(date));
  const others = activeChildren().filter(c => !recorded.has(c.id) && !expected.includes(c));
  const quick = c => `<span class="actions"><button type="button" class="btn small primary" data-act="attendForm" data-id="${esc(c.id)}" data-status="present">حضر</button>
    <button type="button" class="btn small" data-act="attendForm" data-id="${esc(c.id)}" data-status="excused">غياب بعذر</button>
    <button type="button" class="btn small" data-act="attendForm" data-id="${esc(c.id)}" data-status="absent">غياب بدون عذر</button></span>`;
  return `<div class="head"><h1>الحضور اليومي — ${C.dayName(date)}</h1><input type="date" value="${date}" data-change="date" aria-label="التاريخ"></div>
  <div class="grid">${stat('حضروا', records.filter(C.isAttended).length)}${stat('غابوا', records.filter(a => !C.isAttended(a)).length)}${stat('لسه ماتسجلوش', expected.length)}${stat('ساعات اليوم', C.sum(records.filter(C.isAttended), a => a.hours))}</div>
  ${card('المتوقع حضورهم', expected.length ? expected.map(c => childRow(c, quick(c))).join('') : empty('مفيش حد متبقي في جدول اليوم'))}
  ${card('إضافة طفل من خارج جدول اليوم', others.length ? `<label>اختار الطفل<select data-change="extra"><option value="">—</option>${others.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>` : empty('لا يوجد'))}
  ${card('المسجل في اليوم', table(['الطفل', 'الحالة', 'المدة', 'الدكتور', 'ملاحظة', ''],
    records.map(a => [`<a href="#child/${esc(a.childId)}">${esc(childName(a.childId))}</a>`, C.STATUS[a.status], C.isAttended(a) ? a.hours + ' س' : '—', C.isAttended(a) ? doctorsText(a) : '—', esc(a.note), editDel('att', a.id)]), 'لسه مفيش تسجيل'))}`;
}

function doctorsPage() {
  const list = data.doctors.slice().sort(byName);
  return `<div class="head"><h1>الدكاترة</h1><div class="actions">${monthInput()}${btn('+ إضافة دكتور', 'doctorForm', '', 'primary')}</div></div>
  ${card('', list.length ? list.map(d => {
    const a = C.doctorAccount(data, d, ui.month);
    return `<div class="row"><div><a href="#doctor/${esc(d.id)}"><b>${esc(d.name)}</b></a>${d.active === false ? ' <span class="tag">متوقف</span>' : ''}<small>${a.count} جلسة · ${a.hours} ساعة · المستحق ${money(a.due)}</small></div><div>الباقي له: <b class="${a.remaining < 0 ? 'neg' : 'pos'}">${money(a.remaining)}</b></div></div>`;
  }).join('') : empty('لا يوجد دكاترة'))}`;
}

const termText = t => !t ? '—' : t.system === 'hour' ? `بالساعة: ${money(t.value)}` : t.system === 'percent' ? `نسبة ${t.value}% من سعر جلسة الطفل` : `مرتب ثابت: ${money(t.value)} شهرياً`;

function doctorPage(id) {
  const d = doctor(id);
  if (!d) return empty('الدكتور غير موجود');
  const a = C.doctorAccount(data, d, ui.month);
  return `<div class="head"><h1>${esc(d.name)}${d.active === false ? ' <span class="tag">متوقف</span>' : ''}</h1>
    <div class="actions">${btn('تسجيل سلفة', 'advance', d.id)}${btn('صرف مستحقات', 'salaryPay', d.id, 'primary')}${btn('تعديل', 'doctorForm', d.id)}</div></div>
  ${card('نظام الحساب', `<p>${termText(a.term)}${d.phone ? ` · <bdi>${esc(d.phone)}</bdi>` : ''}</p>`)}
  <div class="head"><h2>حساب ${C.monthName(ui.month)}</h2><div class="actions">${monthInput()}${btn('طباعة / PDF', 'print')}</div></div>
  <div class="grid">${stat('عدد الجلسات', a.count)}${stat('ساعات الشهر', a.hours)}${stat('إجمالي ساعات الشغل', a.totalHours)}${stat('قيمة الجلسات', money(a.sessionValue))}
   ${stat('مرحّل من قبل', money(a.carried), a.carried < 0 ? 'neg' : '')}${stat('مستحق الشهر', money(a.due))}${stat('السلف', money(a.advances))}${stat('المنصرف له', money(a.paid))}${stat('الباقي له', money(a.remaining), a.remaining < 0 ? 'neg' : 'pos')}</div>
  <p class="muted">الباقي = المرحّل + مستحق الشهر − السلف − المنصرف. الرقم السالب معناه إن الدكتور واخد أكتر من مستحقه.</p>
  ${card('ساعات كل يوم', table(['اليوم', 'الساعات'], Object.entries(a.days).map(([day, h]) => [shortDate(day), h])))}
  ${card('تفاصيل الجلسات', table(['التاريخ', 'الطفل', 'الساعات', 'سعر الساعة للطفل'], a.list.map(s => [shortDate(s.date), esc(childName(s.childId)), s.hours, money(s.price)])))}
  ${card('السلف والمنصرف', table(['التاريخ', 'النوع', 'المبلغ', 'من', 'ملاحظة', ''], a.money.map(e => [shortDate(e.date), CATEGORIES[e.category], money(e.amount), C.METHODS[e.method], esc(e.note), editDel('exp', e.id)])))}`;
}

const CATEGORIES = { center: 'مصاريف المركز', advance: 'سلفة دكتور', salary: 'صرف مستحقات دكتور' };

function accountsPage() {
  const t = C.treasury(data), r = C.monthReport(data, ui.month);
  const moves = [
    ...data.payments.map(p => ({ id: p.id, kind: 'pay', date: p.date, text: (p.type === 'refund' ? 'استرجاع لـ ' : 'دفعة من ') + childName(p.childId), amount: C.paySigned({ ...p, amount: p.amount }), method: C.METHODS[p.method], note: p.note })),
    ...data.expenses.map(e => ({ id: e.id, kind: 'exp', date: e.date, text: CATEGORIES[e.category] + (e.doctorId ? ' — ' + doctorName(e.doctorId) : '') + (e.title ? ' — ' + e.title : ''), amount: -e.amount, method: C.METHODS[e.method], note: e.note })),
    ...data.transfers.map(x => ({ id: x.id, kind: 'tr', date: x.date, text: 'تحويل', amount: x.amount, neutral: true, method: x.from === 'cash' ? 'من كاش إلى إنستاباي' : 'من إنستاباي إلى كاش', note: x.note }))
  ].filter(x => C.monthOf(x.date) === ui.month).sort((a, b) => b.date.localeCompare(a.date));
  return `<div class="head"><h1>الحسابات</h1><div class="actions">${btn('+ مصروف / سلفة', 'expense', '', 'primary')}${btn('تحويل كاش ↔ إنستاباي', 'transfer')}</div></div>
  <div class="grid">${stat('الموجود كاش', money(t.cash), t.cash < 0 ? 'neg' : '')}${stat('الموجود في إنستاباي', money(t.insta), t.insta < 0 ? 'neg' : '')}${stat('إجمالي الفلوس', money(t.total), t.total < 0 ? 'neg' : '')}</div>
  <div class="head"><h2>تقرير ${C.monthName(ui.month)}</h2><div class="actions">${monthInput()}${btn('طباعة / PDF', 'print')}</div></div>
  <h2>حركة الفلوس</h2>
  <div class="grid">${stat('تحصيل كاش', money(r.collectedCash))}${stat('تحصيل إنستاباي', money(r.collectedInsta))}${stat('إجمالي التحصيل', money(r.collected))}
    ${stat('مصاريف المركز', money(r.center))}${stat('سلف الدكاترة', money(r.advances))}${stat('مستحقات منصرفة', money(r.salaries))}${stat('صافي حركة الشهر', money(r.netCash), r.netCash < 0 ? 'neg' : 'pos')}</div>
  <h2>الربح</h2>
  <div class="grid">${stat('الجلسات المنفذة', r.sessions)}${stat('الساعات', r.hours)}${stat('إيراد الجلسات', money(r.revenue))}${stat('مستحقات الدكاترة', money(r.doctorDues))}${stat('مصاريف المركز', money(r.center))}${stat('صافي الربح', money(r.profit), r.profit < 0 ? 'neg' : 'pos')}</div>
  <p class="muted">صافي الربح = إيراد الجلسات اللي اتعملت − مستحقات الدكاترة − مصاريف المركز. الدفع المقدم مش بيتحسب ربح غير لما الجلسة تتعمل.</p>
  ${card('كل حركات الشهر', table(['التاريخ', 'البيان', 'المبلغ', 'الطريقة', 'ملاحظة', ''],
    moves.map(x => [shortDate(x.date), esc(x.text), `<span class="${x.neutral ? '' : x.amount < 0 ? 'neg' : 'pos'}">${money(Math.abs(x.amount))}${x.neutral ? '' : x.amount < 0 ? ' خارج' : ' داخل'}</span>`, x.method, esc(x.note), editDel(x.kind, x.id)])))}`;
}

function settingsPage() {
  const s = data.settings;
  return `<div class="head"><h1>الإعدادات</h1></div>
  ${card('نقل البيانات والنسخ الاحتياطي', `<p class="muted">البيانات محفوظة على الجهاز ده بس. صدّر ملف واستورده على الجهاز التاني. الاستيراد بيستبدل كل البيانات الموجودة (مش بيدمج). الملف فيه بيانات الأطفال، فمتترفعوش على GitHub.</p>
    <p>آخر نسخة: ${s.lastBackup || 'لا يوجد'}</p><div class="actions">${btn('تصدير كل البيانات', 'export', '', 'primary')}<label class="btn">استيراد ملف<input type="file" accept=".json,application/json" data-change="import" hidden></label></div>`)}
  ${card('رصيد بداية الخزنة', `<p>كاش: ${money(s.openingCash)} · إنستاباي: ${money(s.openingInsta)}</p>${btn('تعديل', 'openingForm')}`)}
  ${card('الرقم السري', `<p class="muted">قفل بسيط للشاشة، مش تشفير للبيانات.</p>${btn('تغيير الرقم السري', 'pinForm')}`)}
  ${card('المظهر', btn('تبديل الوضع الليلي / النهاري', 'theme'))}`;
}

/* ---------- النماذج ---------- */
function childForm(id) {
  const c = id ? child(id) : { pattern: 'sat', days: [], hours: 1, start: C.today(), opening: 0, active: true };
  const checks = [6, 0, 1, 2, 3, 4, 5].map(d => `<label class="check"><input type="checkbox" name="day${d}" ${(c.days || []).includes(d) ? 'checked' : ''}>${C.DAY_NAMES[d]}</label>`).join('');
  openModal(id ? 'تعديل بيانات الطفل' : 'إضافة طفل', `<div class="cols">
    ${field('الاسم كامل', 'name', c.name, 'required')}${field('رقم التليفون (واتساب)', 'phone', c.phone, 'type="tel" required')}
    ${numField('السن', 'age', c.age)}${field('العنوان', 'address', c.address)}
    ${numField('سعر الجلسة (الساعة)', 'price', c.price, true)}${selectField('المدة المعتادة', 'hours', { 1: 'ساعة', 2: 'ساعتين' }, c.hours)}
    <label>تاريخ البداية<br><input type="date" name="start" value="${esc(c.start)}"></label>
    ${numField('رصيد سابق (سالب = عليه)', 'opening', c.opening)}</div>
    ${selectField('أيام الجلسات', 'pattern', Object.fromEntries(Object.entries(C.PATTERNS).map(([k, v]) => [k, v.label])), c.pattern, 'data-change="pattern"')}
    <div id="customDays" ${c.pattern === 'custom' ? '' : 'hidden'}>${checks}<p class="muted">وتقدر تحدد تواريخ معينة من التقويم في ملف الطفل.</p></div>
    <div class="card" id="preview"></div>${noteField(c.note)}
    ${id ? `<label class="check"><input type="checkbox" name="inactive" ${c.active === false ? 'checked' : ''}> الطفل متوقف عن الحضور</label>` : ''}`,
  async (v, form) => {
    const price = num(v.price), opening = num(v.opening || 0);
    if (!(price > 0)) return 'سعر الجلسة لازم يكون رقم أكبر من صفر';
    if (Number.isNaN(opening)) return 'الرصيد السابق لازم يكون رقم';
    if (!C.waNumber(v.phone)) return 'رقم التليفون غير صحيح';
    /* لو نظام الأيام اتغير، تعديلات التقويم من الشهر الحالي ورايح بتتلغي */
    if (id && (v.pattern !== c.pattern || (v.pattern === 'custom' && String(formDays(form)) !== String(c.days || [])))) {
      for (const m of Object.keys(c.overrides || {})) if (m >= nowMonth()) delete c.overrides[m];
    }
    const record = Object.assign(id ? child(id) : { id: uid(), overrides: {} }, {
      name: v.name.trim(), phone: v.phone.trim(), age: C.toLatin(v.age).trim(), address: v.address.trim(), price, opening,
      hours: Number(v.hours), start: v.start, pattern: v.pattern, days: formDays(form), note: v.note.trim(), active: !v.inactive
    });
    if (!id) data.children.push(record);
    closeModal();
    if (!id) location.hash = 'child/' + record.id;
    await commit('تم الحفظ');
  }, 'حفظ', id ? btn('مسح الطفل', 'childDel', id, 'danger') : '');
  previewDays();
}
const formDays = form => [0, 1, 2, 3, 4, 5, 6].filter(d => form.elements['day' + d].checked);
function previewDays() {
  const form = modal.querySelector('form');
  const pattern = form.elements.pattern.value;
  $('#customDays').hidden = pattern !== 'custom';
  const dates = C.defaultDates({ pattern, days: formDays(form), start: form.elements.start.value }, ui.month);
  $('#preview').innerHTML = `<b>أيام الحضور في ${C.monthName(ui.month)}: ${dates.length}</b><br>${dates.map(d => `<span class="tag">${shortDate(d)}</span>`).join(' ')}`;
}

function payForm(childId, recordId) {
  const p = recordId ? data.payments.find(x => x.id === recordId) : { childId, date: C.today(), type: 'pay', method: '' };
  const c = child(p.childId);
  openModal(`${recordId ? 'تعديل دفعة' : 'تسجيل دفعة'} — ${esc(c ? c.name : '')}`, `<div class="cols">
    ${selectField('النوع', 'type', { pay: 'دفع', refund: 'استرجاع فلوس للأهل' }, p.type || 'pay')}${numField('المبلغ', 'amount', p.amount, true)}
    ${selectField('طريقة الدفع', 'method', { '': 'اختار…', ...C.METHODS }, p.method, 'required')}${dateField(p.date)}</div>${noteField(p.note)}`,
  async v => {
    const amount = num(v.amount);
    if (!(amount > 0)) return 'المبلغ لازم يكون رقم أكبر من صفر';
    const record = Object.assign(p, { id: p.id || uid(), type: v.type, amount, method: v.method, date: v.date, note: v.note.trim() });
    if (!recordId) data.payments.push(record);
    await done('تم تسجيل الدفعة');
  });
}

function attendForm(childId, recordId, status) {
  let a = recordId ? data.attendance.find(x => x.id === recordId) : null;
  const c = child(a ? a.childId : childId);
  if (!c) return toast('الطفل غير موجود');
  const date = a ? a.date : (route().page === 'attendance' ? ui.date : C.today());
  const initialStatus = a ? a.status : status || (C.scheduledDates(c, C.monthOf(date)).includes(date) ? 'present' : 'makeup');
  const docs = (a && a.doctors) || [];
  const doctorOptions = selected => ({ '': '—', ...Object.fromEntries(data.doctors.filter(d => d.active !== false || d.id === selected).sort(byName).map(d => [d.id, d.name])) });
  const hours = a ? a.hours : c.hours || 1;
  openModal(`${a ? 'تعديل' : 'تسجيل'} — ${esc(c.name)}`, `<div class="cols">${dateField(date)}${selectField('الحالة', 'status', C.STATUS, initialStatus, 'data-change="attendStatus"')}</div>
    <div id="sessionFields"><div class="cols">${selectField('مدة الجلسة', 'hours', { 1: 'ساعة', 2: 'ساعتين' }, hours, 'data-change="attendStatus"')}
      ${numField('سعر الساعة', 'price', a ? a.price : c.price)}
      ${selectField('الدكتور', 'doc1', doctorOptions(docs[0] && docs[0].id), docs[0] && docs[0].id)}
      <div id="second">${selectField('دكتور تاني (اختياري، ساعة لكل دكتور)', 'doc2', doctorOptions(docs[1] && docs[1].id), docs[1] && docs[1].id)}</div></div>
      ${data.doctors.length ? '' : '<p class="muted">ضيف الدكاترة من قسم الدكاترة علشان تتحسب ساعاتهم.</p>'}</div>
    <p class="muted" id="chargeInfo"></p>${noteField(a && a.note)}`,
  async v => {
    const attended = v.status === 'present' || v.status === 'makeup';
    const price = num(v.price), h = Number(v.hours);
    if (attended && !(price >= 0 && v.price.trim() !== '')) return 'سعر الساعة غير صحيح';
    if (data.attendance.some(x => x.childId === c.id && x.date === v.date && x !== a)) return 'الطفل متسجل بالفعل في اليوم ده. عدّل التسجيل القديم.';
    let list = [];
    if (attended) {
      const two = h === 2 && v.doc2 && v.doc2 !== v.doc1;
      if (!v.doc1 && data.doctors.some(d => d.active !== false)) return 'اختار الدكتور';
      if (v.doc1) list = two ? [{ id: v.doc1, hours: 1 }, { id: v.doc2, hours: 1 }] : [{ id: v.doc1, hours: h }];
    }
    if (!a) { a = { id: uid(), childId: c.id }; data.attendance.push(a); }
    Object.assign(a, { date: v.date, status: v.status, hours: h, price: Number.isNaN(price) ? c.price : price, doctors: list, note: v.note.trim() });
    await done('تم الحفظ');
  });
  attendFields();
}
function attendFields() {
  const f = modal.querySelector('form').elements;
  const attended = f.status.value === 'present' || f.status.value === 'makeup';
  $('#sessionFields').hidden = !attended;
  $('#second').hidden = f.hours.value !== '2';
  const price = num(f.price.value) || 0;
  $('#chargeInfo').textContent = attended ? 'هيتخصم من رصيد الطفل: ' + plain(price * Number(f.hours.value)) : 'الغياب مش بيتخصم من الرصيد.';
}

function doctorForm(id) {
  const d = id ? doctor(id) : { terms: [], opening: 0 };
  const t = C.termFor(d, nowMonth()) || d.terms[d.terms.length - 1] || { system: 'hour', value: '', from: nowMonth() };
  openModal(id ? 'تعديل الدكتور' : 'إضافة دكتور', `<div class="cols">${field('اسم الدكتور', 'name', d.name, 'required')}${field('التليفون', 'phone', d.phone, 'type="tel"')}
    ${selectField('نظام الحساب', 'system', C.SYSTEMS, t.system)}${numField('القيمة (مبلغ الساعة / النسبة % / المرتب)', 'value', t.value, true)}
    <label>النظام ده يبدأ من شهر<br><input type="month" name="from" value="${esc(id ? nowMonth() : t.from)}" required></label>
    ${numField('رصيد سابق للدكتور (سالب = عليه)', 'opening', d.opening)}</div>
    <p class="muted">لما تغير النظام أو القيمة، اختار الشهر اللي يبدأ منه التغيير والشهور اللي قبله تفضل زي ما هي.</p>
    ${id ? `<label class="check"><input type="checkbox" name="inactive" ${d.active === false ? 'checked' : ''}> الدكتور متوقف (المرتب الثابت بيقف بعد الشهر الحالي)</label>` : ''}`,
  async v => {
    const value = num(v.value), opening = num(v.opening || 0);
    if (!(value >= 0) || (v.system === 'percent' && value > 100)) return 'القيمة غير صحيحة';
    if (Number.isNaN(opening)) return 'الرصيد السابق لازم يكون رقم';
    const resumed = id && d.active === false && !v.inactive && d.endMonth && C.addMonths(d.endMonth, 1) < nowMonth();
    const gapStart = resumed ? C.addMonths(d.endMonth, 1) : '';
    const record = Object.assign(d, { id: d.id || uid(), name: v.name.trim(), phone: v.phone.trim(), opening, active: !v.inactive, endMonth: v.inactive ? d.endMonth || nowMonth() : '' });
    /* لو الشهر المختار أقدم، بيلغي أي تغييرات بعده */
    const changed = !id || v.system !== t.system || value !== t.value || v.from !== nowMonth();
    if (changed) record.terms = record.terms.filter(x => x.from < v.from).concat({ from: v.from, system: v.system, value });
    /* دكتور بمرتب رجع بعد توقف: شهور التوقف ماتتحسبش */
    if (resumed && v.system === 'salary') {
      record.terms = record.terms.filter(x => x.from < gapStart).concat({ from: gapStart, system: 'salary', value: 0 }, { from: nowMonth(), system: 'salary', value });
    }
    if (!id) data.doctors.push(record);
    await done('تم الحفظ');
  }, 'حفظ', id ? btn('مسح الدكتور', 'doctorDel', id, 'danger') : '');
}

function expenseForm(recordId, preset) {
  const e = recordId ? data.expenses.find(x => x.id === recordId) : Object.assign({ date: C.today(), category: 'center', method: 'cash' }, preset);
  openModal(recordId ? 'تعديل مصروف' : 'مصروف / سلفة', `<div class="cols">
    ${selectField('النوع', 'category', CATEGORIES, e.category, 'data-change="category"')}
    <div id="docPick">${selectField('الدكتور', 'doctorId', { '': 'اختار…', ...Object.fromEntries(data.doctors.slice().sort(byName).map(d => [d.id, d.name])) }, e.doctorId)}</div>
    ${field('البيان (إيجار، أدوات…)', 'title', e.title)}${numField('المبلغ', 'amount', e.amount, true)}
    ${selectField('مدفوع من', 'method', C.METHODS, e.method)}${dateField(e.date)}</div>${noteField(e.note)}`,
  async v => {
    const amount = num(v.amount);
    if (!(amount > 0)) return 'المبلغ لازم يكون رقم أكبر من صفر';
    if (v.category !== 'center' && !v.doctorId) return 'اختار الدكتور';
    const record = Object.assign(e, { id: e.id || uid(), category: v.category, doctorId: v.category === 'center' ? '' : v.doctorId, title: v.title.trim(), amount, method: v.method, date: v.date, note: v.note.trim() });
    if (!recordId) data.expenses.push(record);
    await done('تم الحفظ');
  });
  $('#docPick').hidden = e.category === 'center';
}

function transferForm(recordId) {
  const t = recordId ? data.transfers.find(x => x.id === recordId) : { date: C.today(), from: 'insta' };
  openModal('تحويل بين الكاش وإنستاباي', `<div class="cols">${selectField('الاتجاه', 'from', { insta: 'من إنستاباي إلى كاش', cash: 'من كاش إلى إنستاباي' }, t.from)}
    ${numField('المبلغ', 'amount', t.amount, true)}${dateField(t.date)}</div>${noteField(t.note)}`,
  async v => {
    const amount = num(v.amount);
    if (!(amount > 0)) return 'المبلغ لازم يكون رقم أكبر من صفر';
    const record = Object.assign(t, { id: t.id || uid(), from: v.from, amount, date: v.date, note: v.note.trim() });
    if (!recordId) data.transfers.push(record);
    await done('تم الحفظ');
  });
}

/* ---------- واتساب ---------- */
function accountMessage(c) {
  const m = C.childAccount(data, c, ui.month).month;
  const signed = n => n < 0 ? 'عليكم ' + plain(-n) : 'لكم ' + plain(n);
  const lines = ['*مركز k.physio للعلاج الطبيعي للأطفال*', `كشف حساب: ${c.name}`, `عن شهر ${C.monthName(ui.month)}`, '',
    `الرصيد المرحّل: ${signed(m.carried)}`, '', '*المدفوعات:*',
    ...(m.pays.length ? m.pays.map(p => `• ${shortDate(p.date)}: ${p.type === 'refund' ? 'استرجاع ' : ''}${plain(p.amount)} (${C.METHODS[p.method]})`) : ['لا يوجد']),
    '', '*الجلسات المخصومة:*',
    ...(m.sessions ? m.att.filter(C.isAttended).map(a => `• ${shortDate(a.date)}: ${a.hours === 2 ? 'ساعتين' : 'ساعة'} = ${plain(C.charge(a))}${a.status === 'makeup' ? ' (تعويضية)' : ''}`) : ['لا يوجد']),
    '', `عدد الجلسات: ${m.sessions} (${m.hours} ساعة)`, `إجمالي المدفوع: ${plain(m.paid)}`, `إجمالي المخصوم: ${plain(m.charged)}`,
    `*الرصيد في نهاية الكشف: ${signed(m.closing)}*`];
  return lines.join('\n');
}
function attendMessage(c) {
  const m = C.childAccount(data, c, ui.month).month;
  return ['*مركز k.physio*', `مراجعة حضور ${c.name} — ${C.monthName(ui.month)}`, '',
    ...(m.att.length ? m.att.map(a => `• ${shortDate(a.date)}: ${C.STATUS[a.status]}${C.isAttended(a) ? ' (' + (a.hours === 2 ? 'ساعتين' : 'ساعة') + ')' : ''}${a.note ? ' — ' + a.note : ''}`) : ['لا يوجد تسجيل حضور']),
    '', `الأيام المجدولة: ${m.scheduled.length}`, `مرات الحضور: ${m.sessions} (${m.hours} ساعة)`, `غياب بعذر: ${m.excused}`, `غياب بدون عذر: ${m.absent}`].join('\n');
}
function waForm(c, text) {
  openModal(`رسالة واتساب — ${esc(c.name)}`, `<p>إلى: <bdi>+${esc(C.waNumber(c.phone))}</bdi></p><label>راجع الرسالة قبل الإرسال<textarea name="text" rows="14">${esc(text)}</textarea></label>`,
    v => { window.open(`https://wa.me/${C.waNumber(c.phone)}?text=${encodeURIComponent(v.text)}`, '_blank', 'noopener'); closeModal(); }, 'فتح واتساب');
}

/* ---------- التصدير والاستيراد ---------- */
async function exportData() {
  const copy = JSON.parse(JSON.stringify(data));
  copy.settings.lastBackup = C.today();
  const name = `kphysio-backup-${C.today()}.json`;
  const file = new File([JSON.stringify(copy)], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (err) { if (err.name === 'AbortError') return; download(file, name); }
  } else download(file, name);
  data.settings.lastBackup = C.today();
  await commit('تم تصدير النسخة');
}
function download(file, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importData(file) {
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch (e) { return alert('الملف تالف أو مش ملف نسخة احتياطية'); }
  const lists = ['children', 'attendance', 'payments', 'doctors', 'expenses', 'transfers'];
  if (!parsed || parsed.app !== 'k.physio' || !lists.every(k => Array.isArray(parsed[k]))) return alert('ده مش ملف نسخة احتياطية من k.physio');
  if (!confirm(`هيتم استبدال كل البيانات الحالية بالملف (${parsed.children.length} طفل). متأكد؟`)) return;
  data = normalize(parsed);
  applyTheme();
  await commit('تم استيراد البيانات');
}

/* ---------- المظهر والقفل ---------- */
function applyTheme() {
  const theme = data.settings.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
}
function lock() {
  if (modal.open) closeModal();
  $('#shell').hidden = true; $('#lock').hidden = false;
  $('#pin').value = ''; $('#pinError').hidden = true; $('#pin').focus();
}
$('#lockForm').addEventListener('submit', e => {
  e.preventDefault();
  if (C.toLatin($('#pin').value) !== data.settings.pin) { $('#pinError').hidden = false; $('#pin').value = ''; return; }
  $('#lock').hidden = true; $('#shell').hidden = false;
  render();
});
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 10 * 60000) lock();
});

/* ---------- الأحداث ---------- */
const remove = async (list, id, message) => {
  if (!confirm(message || 'متأكد من المسح؟')) return;
  data[list] = data[list].filter(x => x.id !== id);
  await commit('تم المسح');
};
const actions = {
  close: closeModal,
  print: () => window.print(),
  lock,
  theme: async () => { data.settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; applyTheme(); await save(); },
  export: exportData,
  childForm: id => childForm(id),
  childDel: async id => {
    if (!confirm('هيتمسح الطفل وكل حضوره ودفعاته، وده هيغير حسابات الخزنة والدكاترة. لو بطل ييجي بس، الأفضل تعلّم عليه "متوقف". تمسح نهائياً؟')) return;
    data.children = data.children.filter(c => c.id !== id);
    data.attendance = data.attendance.filter(a => a.childId !== id);
    data.payments = data.payments.filter(p => p.childId !== id);
    closeModal(); location.hash = 'children';
    await commit('تم المسح');
  },
  pay: id => payForm(id),
  payEdit: id => payForm(null, id),
  payDel: id => remove('payments', id),
  attendForm: (id, el) => attendForm(id, null, el.dataset.status),
  attEdit: id => attendForm(null, id),
  attDel: id => remove('attendance', id),
  toggleDay: async (id, el) => {
    const c = child(id), date = el.dataset.date, set = new Set(C.scheduledDates(c, ui.month));
    set.has(date) ? set.delete(date) : set.add(date);
    c.overrides = Object.assign({}, c.overrides, { [ui.month]: [...set].sort() });
    await commit();
  },
  resetDays: async id => { delete child(id).overrides[ui.month]; await commit('رجع الجدول التلقائي'); },
  waAccount: id => waForm(child(id), accountMessage(child(id))),
  waAttend: id => waForm(child(id), attendMessage(child(id))),
  doctorForm: id => doctorForm(id),
  doctorDel: async id => {
    if (C.doctorSessions(data, id).length || data.expenses.some(e => e.doctorId === id)) return alert('الدكتور ليه جلسات أو حسابات مسجلة. علّم عليه "متوقف" بدل المسح.');
    if (!confirm('متأكد من مسح الدكتور؟')) return;
    data.doctors = data.doctors.filter(d => d.id !== id);
    closeModal(); location.hash = 'doctors';
    await commit('تم المسح');
  },
  advance: id => expenseForm(null, { category: 'advance', doctorId: id }),
  salaryPay: id => expenseForm(null, { category: 'salary', doctorId: id }),
  expense: () => expenseForm(),
  expEdit: id => expenseForm(id),
  expDel: id => remove('expenses', id),
  transfer: () => transferForm(),
  trEdit: id => transferForm(id),
  trDel: id => remove('transfers', id),
  openingForm: () => openModal('رصيد بداية الخزنة', `<p class="muted">الفلوس اللي معاك قبل ما تبدأ تستخدم البرنامج.</p>${numField('كاش', 'cash', data.settings.openingCash)}${numField('إنستاباي', 'insta', data.settings.openingInsta)}`,
    async v => {
      const cash = num(v.cash || 0), insta = num(v.insta || 0);
      if (Number.isNaN(cash) || Number.isNaN(insta)) return 'اكتب أرقام صحيحة';
      data.settings.openingCash = cash; data.settings.openingInsta = insta;
      await done('تم الحفظ');
    }),
  pinForm: () => openModal('تغيير الرقم السري', `${field('الرقم الحالي', 'old', '', 'type="password" inputmode="numeric" required')}${field('الرقم الجديد (4 أرقام على الأقل)', 'next', '', 'type="password" inputmode="numeric" required')}`,
    async v => {
      if (C.toLatin(v.old) !== data.settings.pin) return 'الرقم الحالي غير صحيح';
      const next = C.toLatin(v.next);
      if (!/^\d{4,}$/.test(next)) return 'الرقم الجديد لازم يكون 4 أرقام على الأقل';
      data.settings.pin = next;
      await done('تم تغيير الرقم السري');
    })
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) actions[el.dataset.act](el.dataset.id || '', el);
});
document.addEventListener('change', e => {
  const el = e.target, kind = el.dataset.change;
  if (modal.open && modal.contains(el)) {
    if (kind === 'attendStatus') attendFields();
    if (kind === 'category') $('#docPick').hidden = el.value === 'center';
    if ($('#preview')) previewDays();
    return;
  }
  if (kind === 'month' && el.value) { ui.month = el.value; render(); }
  if (kind === 'date' && el.value) { ui.date = el.value; render(); }
  if (kind === 'archived') { ui.showArchived = el.checked; render(); }
  if (kind === 'extra' && el.value) { attendForm(el.value); el.value = ''; }
  if (kind === 'import' && el.files[0]) { importData(el.files[0]); el.value = ''; }
});
document.addEventListener('input', e => {
  if (e.target.dataset.input === 'search') { ui.search = e.target.value; $('#childList').innerHTML = childrenList(); }
  if (modal.open && e.target.name === 'price' && $('#chargeInfo')) attendFields();
});
window.addEventListener('hashchange', () => { if (modal.open) closeModal(); if (!$('#shell').hidden) { render(); scrollTo(0, 0); } });
if (channel) channel.onmessage = async () => {
  data = normalize(await readData()); applyTheme();
  if (modal.open) { closeModal(); toast('البيانات اتغيرت من نافذة تانية، افتح النموذج من جديد'); }
  if (!$('#shell').hidden) render();
};

(async function start() {
  try {
    db = await openDb();
    data = normalize(await readData());
  } catch (err) {
    document.body.textContent = 'المتصفح مش سامح بحفظ البيانات. تأكد إنك مش في وضع التصفح الخاص.';
    return;
  }
  applyTheme();
  lock();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
})();
