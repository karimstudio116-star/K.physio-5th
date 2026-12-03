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
const ui = { date: C.today(), month: nowMonth(), search: '', showArchived: false, schedTab: 'doctors', day: [6, 0, 1, 2, 3, 4].includes(new Date().getDay()) ? new Date().getDay() : 6, slotChild: '' };
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('kphysio') : null;

/* ---------- التخزين المحلي (IndexedDB) ---------- */
function openDb() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open('kphysio', 2);
    r.onupgradeneeded = () => {
      for (const name of ['store', 'files']) if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name);
    };
    r.onblocked = () => alert('اقفل أي نافذة تانية مفتوحة فيها البرنامج علشان التحديث يكمل.');
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); location.reload(); }; ok(r.result); };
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
function readFile(id) {
  return new Promise(ok => {
    const r = db.transaction('files').objectStore('files').get(id);
    r.onsuccess = () => ok(r.result || '');
    r.onerror = () => ok('');
  });
}
/* البيانات والصور بيتحفظوا في عملية واحدة */
function save(changeFiles) {
  return new Promise(ok => {
    const t = db.transaction(['store', 'files'], 'readwrite');
    t.objectStore('store').put(data, 'data');
    if (changeFiles) changeFiles(t.objectStore('files'));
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
const activeChildren = () => data.children.filter(c => c.active !== false && !c.evalOnly).sort(byName);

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
const NAV = { home: 'الرئيسية', children: 'الأطفال', evals: 'الكشف والتقييم', attendance: 'الحضور اليومي', schedule: 'جداول المواعيد', doctors: 'الدكاترة', accounts: 'الحسابات', settings: 'الإعدادات' };
const navOrder = () => {
  const saved = (data.settings.navOrder || []).filter(k => Object.prototype.hasOwnProperty.call(NAV, k));
  return [...new Set(saved.concat(Object.keys(NAV)))];
};
const route = () => { const [page, id] = location.hash.slice(1).split('/'); return { page: page || 'home', id }; };

function render() {
  const { page, id } = route();
  const debts = data.children.filter(c => C.childAlert(data, c) === 'debt').length;
  const current = page === 'child' ? ((child(id) || {}).evalOnly ? 'evals' : 'children') : page === 'doctor' ? 'doctors' : page;
  $('#nav').innerHTML = navOrder().map(k => `<a href="#${k}" class="${k === current ? 'on' : ''}">${NAV[k]}${k === 'children' && debts ? ` <span class="tag debt">${debts}</span>` : ''}</a>`).join('');
  const pages = { home, evals: evalsPage, children: childrenPage, child: childPage, attendance: attendancePage, schedule: schedulePage, doctors: doctorsPage, doctor: doctorPage, accounts: accountsPage, settings: settingsPage };
  $('#view').innerHTML = (pages[page] || home)(id);
  loadThumbs();
  /* القسم المفتوح يفضل ظاهر في الشريط على الموبايل */
  const on = $('#nav a.on');
  if (on) {
    const box = $('#nav').getBoundingClientRect(), r = on.getBoundingClientRect();
    if (r.left < box.left) $('#nav').scrollLeft += r.left - box.left - 12;
    else if (r.right > box.right) $('#nav').scrollLeft += r.right - box.right + 12;
  }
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
  const list = data.children.filter(c => !c.evalOnly && (ui.showArchived || c.active !== false) && (!q || c.name.includes(q) || C.toLatin(c.phone).includes(C.toLatin(q)))).sort(byName);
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
  if (c.evalOnly) return evalChildPage(c);
  const acc = C.childAccount(data, c, ui.month), m = acc.month, alert = C.childAlert(data, c);
  const est = C.remainingEstimate(data, c, ui.month, ui.month === nowMonth() ? C.today() : ui.month > nowMonth() ? ui.month + '-01' : '9999-99-99');
  return `<div class="head"><h1>${esc(c.name)}${c.active === false ? ' <span class="tag">متوقف</span>' : ''}</h1>
    <div class="actions">${btn('تسجيل دفعة', 'pay', c.id, 'primary')}${btn('تسجيل حضور', 'attendForm', c.id)}${btn('تعديل البيانات', 'childForm', c.id)}${btn('حفظ PDF مجمع', 'pdfFull', c.id)}</div></div>
  ${alert === 'debt' ? `<div class="alert debt" role="alert">تنبيه: على الطفل متأخرات ${money(-acc.balance)}</div>` : ''}
  ${alert === 'low' ? `<div class="alert low">رصيد الطفل (${money(acc.balance)}) يكفي جلستين أو أقل</div>` : ''}
  ${card('بيانات الطفل', `<div class="cols">${basicInfo(c)}
    <div>سعر الجلسة (ساعة): ${money(c.price)}</div><div>المدة المعتادة: ${c.hours === 2 ? 'ساعتين' : 'ساعة'}</div><div>الأيام: ${esc(c.pattern === 'custom' ? (c.days || []).map(d => C.DAY_NAMES[d]).join('، ') || 'بالتاريخ' : C.PATTERNS[c.pattern].label)}</div>
    ${c.note ? `<div>ملاحظات: ${esc(c.note)}</div>` : ''}</div>`)}
  ${evalsCard(c)}
  ${medicalSection(c)}
  <div class="head"><h2>كشف حساب ${C.monthName(ui.month)}</h2><div class="actions">${monthInput()}
    ${btn('واتساب: الحساب', 'waAccount', c.id)}${btn('واتساب: مراجعة الحضور', 'waAttend', c.id)}${btn('حفظ كشف الحساب PDF', 'pdfStatement', c.id)}</div></div>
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
  <div class="head"><h2>حساب ${C.monthName(ui.month)}</h2><div class="actions">${monthInput()}${btn('حفظ PDF', 'pdfDoctor', d.id)}</div></div>
  <div class="grid">${stat('عدد الجلسات', a.count)}${stat('ساعات الشهر', a.hours)}${stat('إجمالي ساعات الشغل', a.totalHours)}${stat('قيمة الجلسات', money(a.sessionValue))}
   ${stat('مرحّل من قبل', money(a.carried), a.carried < 0 ? 'neg' : '')}${stat('مستحق الشهر', money(a.due))}${stat('السلف', money(a.advances))}${stat('المنصرف له', money(a.paid))}${stat('الباقي له', money(a.remaining), a.remaining < 0 ? 'neg' : 'pos')}</div>
  <p class="muted">الباقي = المرحّل + مستحق الشهر − السلف − المنصرف. الرقم السالب معناه إن الدكتور واخد أكتر من مستحقه.</p>
  ${card('ساعات كل يوم', table(['اليوم', 'الساعات'], Object.entries(a.days).map(([day, h]) => [shortDate(day), h])))}
  ${card('تفاصيل الجلسات', table(['التاريخ', 'الطفل', 'الساعات', 'سعر الساعة للطفل'], a.list.map(s => [shortDate(s.date), esc(childName(s.childId)), s.hours, money(s.price)])))}
  ${card('السلف والمنصرف', table(['التاريخ', 'النوع', 'المبلغ', 'من', 'ملاحظة', ''], a.money.map(e => [shortDate(e.date), CATEGORIES[e.category], money(e.amount), C.METHODS[e.method], esc(e.note), editDel('exp', e.id)])))}`;
}

const CATEGORIES = { center: 'مصاريف المركز', advance: 'سلفة دكتور', salary: 'صرف مستحقات دكتور' };

function monthMoves() {
  return [
    ...data.incomes.map(i => ({ id: i.id, kind: 'inc', date: i.date, text: 'إيراد خارجي — ' + i.title, amount: i.amount, method: C.METHODS[i.method], note: i.note })),
    ...data.evals.map(v => ({ id: v.id, kind: 'eval', date: v.date, text: 'كشف / تقييم — ' + childName(v.childId), amount: v.amount, method: C.METHODS[v.method], note: v.note })),
    ...data.payments.map(p => ({ id: p.id, kind: 'pay', date: p.date, text: (p.type === 'refund' ? 'استرجاع لـ ' : 'دفعة من ') + childName(p.childId), amount: C.paySigned({ ...p, amount: p.amount }), method: C.METHODS[p.method], note: p.note })),
    ...data.expenses.map(e => ({ id: e.id, kind: 'exp', date: e.date, text: CATEGORIES[e.category] + (e.doctorId ? ' — ' + doctorName(e.doctorId) : '') + (e.title ? ' — ' + e.title : ''), amount: -e.amount, method: C.METHODS[e.method], note: e.note })),
    ...data.transfers.map(x => ({ id: x.id, kind: 'tr', date: x.date, text: 'تحويل', amount: x.amount, neutral: true, method: x.from === 'cash' ? 'من كاش إلى إنستاباي' : 'من إنستاباي إلى كاش', note: x.note }))
  ].filter(x => C.monthOf(x.date) === ui.month).sort((a, b) => b.date.localeCompare(a.date));
}

function accountsPage() {
  const t = C.treasury(data), r = C.monthReport(data, ui.month), moves = monthMoves();
  return `<div class="head"><h1>الحسابات</h1><div class="actions">${btn('+ إضافة فلوس', 'income', '', 'primary')}${btn('+ مصروف / سلفة', 'expense', '', 'primary')}${btn('تحويل كاش ↔ إنستاباي', 'transfer')}</div></div>
  <div class="grid">${stat('الموجود كاش', money(t.cash), t.cash < 0 ? 'neg' : '')}${stat('الموجود في إنستاباي', money(t.insta), t.insta < 0 ? 'neg' : '')}${stat('إجمالي الفلوس', money(t.total), t.total < 0 ? 'neg' : '')}</div>
  <div class="head"><h2>تقرير ${C.monthName(ui.month)}</h2><div class="actions">${monthInput()}${btn('حفظ حسابات الشهر PDF', 'pdfMonth')}</div></div>
  <h2>حركة الفلوس</h2>
  <div class="grid">${stat('تحصيل كاش', money(r.collectedCash))}${stat('تحصيل إنستاباي', money(r.collectedInsta))}${stat('إجمالي الداخل', money(r.collected))}
    ${stat('دفعات الأطفال', money(r.childPayments))}${stat('كشف / تقييم', money(r.evalFees))}${stat('إيرادات خارجية', money(r.otherIncome))}
    ${stat('مصاريف المركز', money(r.center))}${stat('سلف الدكاترة', money(r.advances))}${stat('مستحقات منصرفة', money(r.salaries))}${stat('صافي حركة الشهر', money(r.netCash), r.netCash < 0 ? 'neg' : 'pos')}</div>
  <h2>الربح</h2>
  <div class="grid">${stat('الجلسات المنفذة', r.sessions)}${stat('الساعات', r.hours)}${stat('إيراد الجلسات', money(r.revenue))}${stat('كشف / تقييم', money(r.evalFees))}${stat('خارجي ضمن الربح', money(r.profitIncome))}${stat('مستحقات الدكاترة', money(r.doctorDues))}${stat('مصاريف المركز', money(r.center))}${stat('صافي الربح', money(r.profit), r.profit < 0 ? 'neg' : 'pos')}</div>
  <p class="muted">صافي الربح = إيراد الجلسات اللي اتعملت + الكشف + الإيرادات الخارجية المعلّم عليها ضمن الربح − مستحقات الدكاترة − مصاريف المركز. الدفع المقدم مش بيتحسب ربح غير لما الجلسة تتعمل.</p>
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
  ${card('المظهر', btn('تبديل الوضع الليلي / النهاري', 'theme'))}
  ${card('ترتيب الأقسام', navOrder().map((k, i, all) => `<div class="row"><b>${NAV[k]}</b><span class="actions">
    <button type="button" class="btn small" data-act="navMove" data-id="${k}" data-step="-1" aria-label="تقديم ${NAV[k]}" ${i === 0 ? 'disabled' : ''}>▲</button>
    <button type="button" class="btn small" data-act="navMove" data-id="${k}" data-step="1" aria-label="تأخير ${NAV[k]}" ${i === all.length - 1 ? 'disabled' : ''}>▼</button></span></div>`).join('')
    + `<p>${btn('رجوع للترتيب الأصلي', 'navReset', '', 'small')}</p>`)}`;
}

/* ---------- النماذج ---------- */
/* mode: '' طفل دائم، 'eval' كشف جديد، 'convert' تحويل تقييم لطفل دائم */
function childForm(id, mode) {
  const c = id ? Object.assign({}, child(id)) : { pattern: 'sat', days: [], hours: 1, start: C.today(), opening: 0, active: true };
  const isEval = mode === 'eval' || (c.evalOnly && mode !== 'convert');
  const newEval = mode === 'eval' && !id;
  if (mode === 'convert') c.start = C.today();
  const checks = [6, 0, 1, 2, 3, 4, 5].map(d => `<label class="check"><input type="checkbox" name="day${d}" ${(c.days || []).includes(d) ? 'checked' : ''}>${C.DAY_NAMES[d]}</label>`).join('');
  openModal(mode === 'convert' ? 'تحويل التقييم إلى طفل دائم' : newEval ? 'كشف / تقييم جديد' : id ? 'تعديل بيانات الطفل' : 'إضافة طفل', `<div class="cols">
    ${field('الاسم كامل', 'name', c.name, 'required')}${field('رقم التليفون (واتساب)', 'phone', c.phone, 'type="tel" required')}
    ${numField('السن', 'age', c.age)}${field('العنوان', 'address', c.address)}
    ${numField(isEval ? 'سعر الجلسة (اختياري)' : 'سعر الجلسة (الساعة)', 'price', c.price || '', !isEval)}${selectField('المدة المعتادة', 'hours', { 1: 'ساعة', 2: 'ساعتين' }, c.hours)}
    <label>تاريخ البداية<br><input type="date" name="start" value="${esc(c.start)}"></label>
    ${numField('رصيد سابق (سالب = عليه)', 'opening', c.opening)}</div>
    <div class="cols">${field('التشخيص', 'diagnosis', c.diagnosis)}${field('اسم الدكتور المعالج', 'docName', c.docName)}${field('واتساب الدكتور المعالج', 'docPhone', c.docPhone, 'type="tel"')}</div>
    ${newEval ? `<div class="card"><h2>الكشف</h2><div class="cols">${numField('ثمن الكشف', 'fee', '', true)}${selectField('طريقة الدفع', 'method', { '': 'اختار…', ...C.METHODS }, '', 'required')}${dateField(C.today())}</div></div>` : ''}
    ${selectField('أيام الجلسات', 'pattern', Object.fromEntries(Object.entries(C.PATTERNS).map(([k, v]) => [k, v.label])), c.pattern, 'data-change="pattern"')}
    <div id="customDays" ${c.pattern === 'custom' ? '' : 'hidden'}>${checks}<p class="muted">وتقدر تحدد تواريخ معينة من التقويم في ملف الطفل.</p></div>
    <div class="card" id="preview"></div>${noteField(c.note)}
    ${id ? `<label class="check"><input type="checkbox" name="inactive" ${c.active === false ? 'checked' : ''}> الطفل متوقف عن الحضور</label>` : ''}`,
  async (v, form) => {
    const price = isEval && !v.price.trim() ? 0 : num(v.price), opening = num(v.opening || 0);
    if (isEval ? !(price >= 0) : !(price > 0)) return 'سعر الجلسة لازم يكون رقم أكبر من صفر';
    const fee = newEval ? num(v.fee) : 0;
    if (newEval && !(fee >= 0)) return 'ثمن الكشف غير صحيح';
    if (v.docPhone.trim() && !C.waNumber(v.docPhone)) return 'رقم الدكتور المعالج غير صحيح';
    if (Number.isNaN(opening)) return 'الرصيد السابق لازم يكون رقم';
    if (!C.waNumber(v.phone)) return 'رقم التليفون غير صحيح';
    /* لو نظام الأيام اتغير، تعديلات التقويم من الشهر الحالي ورايح بتتلغي */
    if (id && (v.pattern !== c.pattern || (v.pattern === 'custom' && String(formDays(form)) !== String(c.days || [])))) {
      for (const m of Object.keys(c.overrides || {})) if (m >= nowMonth()) delete c.overrides[m];
    }
    const record = Object.assign(id ? child(id) : { id: uid(), overrides: {} }, {
      name: v.name.trim(), phone: v.phone.trim(), age: C.toLatin(v.age).trim(), address: v.address.trim(), price, opening,
      hours: Number(v.hours), start: v.start, pattern: v.pattern, days: formDays(form), note: v.note.trim(), active: !v.inactive,
      diagnosis: v.diagnosis.trim(), docName: v.docName.trim(), docPhone: v.docPhone.trim(), evalOnly: !!isEval
    });
    if (!id) data.children.push(record);
    if (newEval) data.evals.push({ id: uid(), childId: record.id, date: v.date, amount: fee, method: v.method, note: '' });
    closeModal();
    if (!id || mode === 'convert') location.hash = 'child/' + record.id;
    await commit(mode === 'convert' ? 'تم تحويله لطفل دائم' : 'تم الحفظ');
  }, mode === 'convert' ? 'تحويل' : 'حفظ', id && !mode ? btn('مسح الطفل', 'childDel', id, 'danger') : '');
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
/* نافذة "الملف جاهز": الحفظ والمشاركة بدوسة جديدة علشان الآيباد يسمح بيهم */
let ready = null;
function fileReady(blob, name, onSaved) {
  ready = { file: new File([blob], name, { type: blob.type }), name, onSaved };
  const canShare = navigator.canShare && navigator.canShare({ files: [ready.file] });
  openModal('الملف جاهز', `<p><bdi>${esc(name)}</bdi></p>`, null, '', btn('حفظ على الجهاز', 'saveFile', '', 'primary') + (canShare ? btn('مشاركة (واتساب وغيره)', 'shareFile') : ''));
}
async function fileSaved() {
  if (ready.onSaved) await ready.onSaved();
}
async function exportData() {
  const copy = JSON.parse(JSON.stringify(data));
  copy.settings.lastBackup = C.today();
  copy.fileData = {};
  for (const f of data.files) copy.fileData[f.id] = await readFile(f.id);
  fileReady(new Blob([JSON.stringify(copy)], { type: 'application/json' }), `kphysio-backup-${C.today()}.json`,
    async () => { data.settings.lastBackup = C.today(); await commit(); });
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
  const images = parsed.fileData || {};
  delete parsed.fileData;
  const previous = data;
  data = normalize(parsed);
  const saved = await save(store => {
    store.clear();
    for (const f of data.files) {
      const src = images[f.id];
      if (typeof src === 'string' && src.startsWith('data:image/')) store.put(src, f.id);
    }
  });
  if (!saved) { data = previous; return; }
  applyTheme();
  render();
  toast('تم استيراد البيانات');
}

/* ---------- الملف الطبي ---------- */
const NOTE_KINDS = { report: 'التقرير العلاجي', program: 'البرنامج العلاجي' };
const fullDate = d => d ? `${Number(d.slice(8))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}` : '';
const childNotes = (id, kind) => data.notes.filter(n => n.childId === id && n.kind === kind).sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
const childImages = id => data.files.filter(f => f.childId === id).sort((a, b) => a.date.localeCompare(b.date));
const isNew = n => !n.sentAt || n.updated > n.sentAt;
const noteDates = n => `أضيف ${fullDate(n.date)}${n.edited ? ' · آخر تعديل ' + fullDate(n.edited) : ''}`;
const basicInfo = c => `<div>التليفون: <bdi>${esc(c.phone)}</bdi></div><div>السن: ${esc(c.age) || '—'}</div><div>العنوان: ${esc(c.address) || '—'}</div>
  <div>التشخيص: ${esc(c.diagnosis) || '—'}</div><div>الدكتور المعالج: ${esc(c.docName) || '—'} ${c.docPhone ? `<bdi>${esc(c.docPhone)}</bdi>` : ''}</div>`;

function medicalSection(c) {
  const list = kind => {
    const notes = childNotes(c.id, kind);
    if (!notes.length) return empty('لسه مفيش إضافات');
    return notes.map(n => `<div class="entry"><p>${kind === 'program' ? '• ' : ''}${esc(n.text)}</p><div class="row"><small>${noteDates(n)} ${isNew(n) ? '<span class="tag low">لم يُرسل</span>' : '<span class="tag ok">اتبعت</span>'}</small>${editDel('note', n.id)}</div></div>`).join('');
  };
  const add = (kind, label) => `<p><button type="button" class="btn small primary" data-act="noteAdd" data-id="${esc(c.id)}" data-kind="${kind}">${label}</button></p>`;
  const images = childImages(c.id);
  return `<div class="head"><h2>الملف الطبي</h2><div class="actions">${btn('إرسال للدكتور المعالج', 'sendMedical', c.id)}${btn('حفظ PDF مجمع', 'pdfFull', c.id)}</div></div>
  ${card(NOTE_KINDS.report, list('report') + add('report', '+ إضافة للتقرير'))}
  ${card(NOTE_KINDS.program, list('program') + add('program', '+ إضافة نقاط للبرنامج'))}
  ${card('صور التقارير والأشعة', (images.length ? `<div class="thumbs">${images.map(f => `<button type="button" class="thumb" data-act="imageOpen" data-id="${esc(f.id)}"><img data-file="${esc(f.id)}" alt="${esc(f.title || f.kind)}"><b>${esc(f.title || f.kind)}</b><br><small>${esc(f.kind)} · ${fullDate(f.date)}</small></button>`).join('')}</div>` : empty('لا توجد صور')) + `<p>${btn('+ رفع صور', 'imageAdd', c.id, 'small primary')}</p>`)}`;
}
function loadThumbs() {
  document.querySelectorAll('img[data-file]').forEach(async img => { img.src = await readFile(img.dataset.file); });
}

function noteForm(childId, kind, recordId) {
  const n = recordId ? data.notes.find(x => x.id === recordId) : null;
  const program = kind === 'program';
  openModal(`${n ? 'تعديل' : 'إضافة'} — ${NOTE_KINDS[kind]}`,
    `<label>${program ? (n ? 'النقطة' : 'اكتب كل نقطة في سطر لوحدها') : 'التقرير'}<textarea name="text" rows="8" required>${esc(n ? n.text : '')}</textarea></label>${n ? '' : dateField(C.today())}`,
  async v => {
    const value = v.text.trim();
    if (n) {
      if (value !== n.text) Object.assign(n, { text: value, edited: C.today(), updated: Date.now() });
    } else {
      const items = program ? value.split('\n').map(x => x.replace(/^\s*[•\-*]\s*/, '').trim()).filter(Boolean) : [value];
      const now = Date.now();
      items.forEach((text, i) => data.notes.push({ id: uid(), childId, kind, text, date: v.date, edited: '', created: now + i, updated: now, sentAt: 0 }));
    }
    await done('تم الحفظ');
  });
}

/* ضغط الصورة قبل الحفظ علشان المساحة */
function shrinkImage(file) {
  return new Promise((ok, fail) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      ok(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('image')); };
    img.src = url;
  });
}
function imageForm(childId) {
  openModal('رفع صور', `<label>اختار صورة أو أكتر<input type="file" name="images" accept="image/*" multiple></label>
    <div class="cols">${selectField('النوع', 'kind', { 'تقرير': 'تقرير', 'أشعة': 'أشعة' }, 'تقرير')}${field('العنوان (اختياري)', 'title', '')}${dateField(C.today())}</div>`,
  async (v, form) => {
    const chosen = [...form.elements.images.files];
    if (!chosen.length) return 'اختار صورة الأول';
    const added = [];
    try { for (const file of chosen) added.push({ meta: { id: uid(), childId, kind: v.kind, title: v.title.trim(), date: v.date }, src: await shrinkImage(file) }); }
    catch (e) { return 'فيه ملف مش صورة أو صيغته مش مدعومة'; }
    data.files.push(...added.map(x => x.meta));
    if (!await save(store => added.forEach(x => store.put(x.src, x.meta.id)))) {
      data.files = data.files.filter(f => !added.some(x => x.meta.id === f.id));
      return 'تعذر حفظ الصور';
    }
    closeModal(); render(); toast('تم رفع الصور');
  });
}
async function imageView(id) {
  const f = data.files.find(x => x.id === id), src = await readFile(id);
  openModal(`${esc(f.title || f.kind)} — ${fullDate(f.date)}`, `<img class="full" src="${esc(src)}" alt="${esc(f.title || f.kind)}">`, null, '', btn('حفظ / مشاركة الصورة', 'imageSave', id) + btn('مسح', 'imageDel', id, 'danger'));
}

const SCOPES = { report: 'التقرير العلاجي فقط', program: 'البرنامج العلاجي فقط', both: 'التقرير والبرنامج', new: 'الإضافات الجديدة فقط', all: 'الكل (مع بيانات الطفل)' };
function medicalParts(c, scope) {
  const pick = kind => childNotes(c.id, kind).filter(n => scope !== 'new' || isNew(n));
  return { report: scope === 'program' ? [] : pick('report'), program: scope === 'report' ? [] : pick('program') };
}
function medicalText(c, scope) {
  const { report, program } = medicalParts(c, scope);
  if (!report.length && !program.length && scope !== 'all') return '';
  const lines = ['*مركز k.physio للعلاج الطبيعي للأطفال*', `الطفل: ${c.name}${c.age ? ' — السن: ' + c.age : ''}`];
  if (scope === 'all') lines.push(`التشخيص: ${c.diagnosis || '—'}`, `ولي الأمر: ${c.phone}`, `العنوان: ${c.address || '—'}`);
  if (scope === 'new') lines.push('الإضافات الجديدة:');
  const stamp = n => n.edited ? `تعديل ${fullDate(n.edited)}` : fullDate(n.date);
  if (report.length) lines.push('', '*التقرير العلاجي:*', ...report.map(n => `[${stamp(n)}]\n${n.text}`));
  if (program.length) lines.push('', '*البرنامج العلاجي:*', ...program.map(n => `• ${n.text} (${stamp(n)})`));
  return lines.join('\n');
}
function medicalForm(c) {
  const recipients = { [c.docPhone || '']: c.docPhone ? `${c.docName || 'الدكتور المعالج'} (المعالج)` : 'رقم تاني (اكتبه)' };
  data.doctors.filter(d => d.phone && d.active !== false).forEach(d => { recipients[d.phone] = recipients[d.phone] || d.name; });
  if (c.docPhone) recipients[''] = 'رقم تاني (اكتبه)';
  openModal(`إرسال للدكتور المعالج — ${esc(c.name)}`, `<div class="cols">${selectField('المرسل إليه', 'recipient', recipients, c.docPhone || '', 'data-change="recipient"')}
    ${field('رقم الواتساب', 'phone', c.docPhone, 'type="tel" required')}</div>
    ${selectField('إرسال', 'scope', SCOPES, 'both', 'data-change="medicalScope"')}
    <label>راجع الرسالة<textarea name="text" rows="12" required></textarea></label>
    <p class="muted">الصور مش بتتبعت مع الرسالة. علشان تبعتها استخدم "حفظ PDF مجمع" ثم مشاركة.</p>`,
  async v => {
    const phone = C.waNumber(v.phone);
    if (!phone) return 'رقم الواتساب غير صحيح';
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(v.text)}`, '_blank', 'noopener');
    const parts = medicalParts(c, v.scope), now = Date.now();
    parts.report.concat(parts.program).forEach(n => { n.sentAt = now; });
    await done('اتفتح واتساب');
  }, 'فتح واتساب');
  medicalPreview();
}
function medicalPreview() {
  const form = modal.querySelector('form'), c = child(route().id);
  const value = medicalText(c, form.elements.scope.value);
  form.elements.text.value = value;
  $('#formError').textContent = value ? '' : 'مفيش حاجة تتبعت في الاختيار ده';
}

/* ---------- الكشف والتقييم ---------- */
function evalsCard(c) {
  const list = data.evals.filter(v => v.childId === c.id).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length && !c.evalOnly) return '';
  return card('الكشف / التقييم', table(['التاريخ', 'المبلغ', 'الطريقة', 'ملاحظة', ''], list.map(v => [fullDate(v.date), money(v.amount), C.METHODS[v.method], esc(v.note), editDel('eval', v.id)])) + `<p>${btn('+ كشف / إعادة تقييم', 'evalVisit', c.id, 'small')}</p>`);
}
function evalChildPage(c) {
  return `<div class="head"><h1>${esc(c.name)} <span class="tag">كشف / تقييم</span></h1><div class="actions">${btn('تحويل التقييم إلى طفل دائم', 'convert', c.id, 'primary')}${btn('تعديل البيانات', 'childForm', c.id)}${btn('حفظ PDF مجمع', 'pdfFull', c.id)}</div></div>
  ${card('بيانات الطفل', `<div class="cols">${basicInfo(c)}${c.note ? `<div>ملاحظات: ${esc(c.note)}</div>` : ''}</div>`)}
  ${evalsCard(c)}${medicalSection(c)}`;
}
function evalsPage() {
  const list = data.children.filter(c => c.evalOnly).sort(byName);
  const month = data.evals.filter(v => C.monthOf(v.date) === ui.month).sort((a, b) => b.date.localeCompare(a.date));
  return `<div class="head"><h1>الكشف والتقييم</h1>${btn('+ كشف / تقييم جديد', 'evalNew', '', 'primary')}</div>
  ${card('في انتظار التحويل', list.length ? list.map(c => {
    const visits = data.evals.filter(v => v.childId === c.id);
    return `<div class="row"><div><a href="#child/${esc(c.id)}"><b>${esc(c.name)}</b></a><small><bdi>${esc(c.phone)}</bdi> · مدفوع للكشف ${money(C.sum(visits, v => v.amount))}</small></div>${btn('تحويل التقييم إلى طفل دائم', 'convert', c.id, 'small primary')}</div>`;
  }).join('') : empty('لا يوجد'))}
  <div class="head"><h2>كشوفات ${C.monthName(ui.month)} — الإجمالي ${money(C.sum(month, v => v.amount))}</h2>${monthInput()}</div>
  ${card('', table(['التاريخ', 'الطفل', 'المبلغ', 'الطريقة', ''], month.map(v => [fullDate(v.date), `<a href="#child/${esc(v.childId)}">${esc(childName(v.childId))}</a>`, money(v.amount), C.METHODS[v.method], editDel('eval', v.id)])))}`;
}
function evalForm(childId, recordId) {
  const x = recordId ? data.evals.find(v => v.id === recordId) : { childId, date: C.today(), method: '' };
  openModal(`كشف / تقييم — ${esc(childName(x.childId))}`, `<div class="cols">${numField('ثمن الكشف', 'amount', x.amount, true)}${selectField('طريقة الدفع', 'method', { '': 'اختار…', ...C.METHODS }, x.method, 'required')}${dateField(x.date)}</div>${noteField(x.note)}`,
  async v => {
    const amount = num(v.amount);
    if (!(amount >= 0)) return 'المبلغ غير صحيح';
    const record = Object.assign(x, { id: x.id || uid(), amount, method: v.method, date: v.date, note: v.note.trim() });
    if (!recordId) data.evals.push(record);
    await done('تم الحفظ');
  });
}

/* ---------- فلوس من خارج حساب الأطفال ---------- */
function incomeForm(recordId) {
  const x = recordId ? data.incomes.find(i => i.id === recordId) : { date: C.today(), method: '', inProfit: false };
  openModal(recordId ? 'تعديل إيراد خارجي' : 'إضافة فلوس (خارج حساب الأطفال)', `<div class="cols">${field('بيان الفلوس', 'title', x.title, 'required')}${numField('المبلغ', 'amount', x.amount, true)}
    ${selectField('تضاف إلى', 'method', { '': 'اختار…', ...C.METHODS }, x.method, 'required')}${dateField(x.date)}</div>
    <label class="check"><input type="checkbox" name="inProfit" ${x.inProfit ? 'checked' : ''}> تتحسب ضمن الربح (سيبها فاضية لو رأس مال أو سلفة للمركز)</label>${noteField(x.note)}`,
  async v => {
    const amount = num(v.amount);
    if (!(amount > 0)) return 'المبلغ لازم يكون رقم أكبر من صفر';
    const record = Object.assign(x, { id: x.id || uid(), title: v.title.trim(), amount, method: v.method, date: v.date, inProfit: !!v.inProfit, note: v.note.trim() });
    if (!recordId) data.incomes.push(record);
    await done('تم الحفظ');
  });
}

/* ---------- ملفات PDF ---------- */
const safeName = s => s.replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'file';
async function makePdf(blocks, name) {
  toast('جاري تجهيز الملف…');
  try { fileReady(await PDF.build(blocks), name + '.pdf'); }
  catch (err) { console.error(err); alert('تعذر عمل ملف PDF'); }
}
const pdfTable = (head, widths, rows) => ({ table: { head, widths, rows } });
const issued = () => ({ p: 'تاريخ الإصدار: ' + fullDate(C.today()), small: true });

function pdfStatement(c) {
  const m = C.childAccount(data, c, ui.month).month;
  return makePdf([
    { h1: 'مركز k.physio — كشف حساب' }, issued(),
    { kv: [['الطفل', c.name], ['التليفون', c.phone], ['الشهر', C.monthName(ui.month)], ['سعر الساعة', plain(c.price)]] },
    pdfTable(['البند', 'القيمة'], [2, 1], [['مرحّل من قبل', plain(m.carried)], ['المدفوع في الشهر', plain(m.paid)], ['المخصوم', plain(m.charged)], ['رصيد آخر الشهر (السالب = عليه)', plain(m.closing)], ['عدد الجلسات', m.sessions], ['عدد الساعات', m.hours], ['غياب بعذر / بدون', `${m.excused} / ${m.absent}`]]),
    { h2: 'الدفعات' }, pdfTable(['التاريخ', 'النوع', 'المبلغ', 'الطريقة', 'ملاحظة'], [3, 2, 2, 2, 3], m.pays.map(p => [shortDate(p.date), p.type === 'refund' ? 'استرجاع' : 'دفع', plain(p.amount), C.METHODS[p.method], p.note || ''])),
    { h2: 'الحضور والغياب' }, pdfTable(['التاريخ', 'الحالة', 'المدة', 'المخصوم', 'ملاحظة'], [3, 3, 1, 2, 4], m.att.map(a => [shortDate(a.date), C.STATUS[a.status], C.isAttended(a) ? a.hours + ' س' : '—', plain(C.charge(a)), a.note || '']))
  ], `كشف-حساب-${safeName(c.name)}-${ui.month}`);
}

function pdfFullForm(c) {
  const count = childImages(c.id).length;
  openModal('حفظ PDF مجمع', `<p>بيانات الطفل والتشخيص والتقرير العلاجي والبرنامج العلاجي.</p>${count ? `<label class="check"><input type="checkbox" name="images" checked> إضافة صور التقارير والأشعة (${count})</label>` : ''}`,
  async v => {
    const report = childNotes(c.id, 'report'), program = childNotes(c.id, 'program');
    const blocks = [
      { h1: 'مركز k.physio — ملف الطفل' }, issued(),
      { kv: [['الاسم', c.name], ['السن', c.age || '—'], ['التشخيص', c.diagnosis || '—'], ['التليفون', c.phone], ['العنوان', c.address || '—'], ['الدكتور المعالج', c.docName || '—']] },
      { h2: 'التقرير العلاجي' }
    ];
    if (!report.length) blocks.push({ p: 'لا يوجد' });
    report.forEach(n => blocks.push({ p: noteDates(n), small: true }, { p: n.text }));
    blocks.push({ h2: 'البرنامج العلاجي' });
    blocks.push(program.length ? { bullets: program.map(n => `${n.text}  (${noteDates(n)})`) } : { p: 'لا يوجد' });
    if (v.images) {
      let title = 'صور التقارير والأشعة';
      for (const f of childImages(c.id)) { blocks.push({ title, image: await readFile(f.id), caption: `${f.kind}${f.title ? ' — ' + f.title : ''} (${fullDate(f.date)})` }); title = ''; }
    }
    closeModal();
    await makePdf(blocks, `ملف-${safeName(c.name)}-${C.today()}`);
  }, 'تجهيز الملف');
}

function pdfMonth() {
  const month = ui.month, r = C.monthReport(data, month), t = C.treasury(data);
  const moves = monthMoves().reverse();
  const kids = data.children.filter(c => !c.evalOnly).sort(byName).map(c => ({ c, m: C.childAccount(data, c, month).month }))
    .filter(x => x.m.carried || x.m.paid || x.m.charged || x.m.att.length);
  const docs = data.doctors.slice().sort(byName).map(d => ({ d, a: C.doctorAccount(data, d, month) }))
    .filter(x => x.a.due || x.a.carried || x.a.advances || x.a.paid || x.a.count);
  return makePdf([
    { h1: `مركز k.physio — حسابات ${C.monthName(month)}` }, issued(),
    { h2: 'الأرصدة الحالية (وقت إصدار الملف)' }, pdfTable(['كاش', 'إنستاباي', 'الإجمالي'], [1, 1, 1], [[plain(t.cash), plain(t.insta), plain(t.total)]]),
    { h2: 'حركة الفلوس في الشهر' }, pdfTable(['البند', 'المبلغ'], [2, 1], [['دفعات الأطفال', plain(r.childPayments)], ['كشف / تقييم', plain(r.evalFees)], ['إيرادات خارجية', plain(r.otherIncome)], ['إجمالي الداخل', plain(r.collected)], ['منه كاش', plain(r.collectedCash)], ['منه إنستاباي', plain(r.collectedInsta)], ['مصاريف المركز', plain(r.center)], ['سلف الدكاترة', plain(r.advances)], ['مستحقات منصرفة', plain(r.salaries)], ['صافي حركة الشهر', plain(r.netCash)]]),
    { h2: 'الربح' }, pdfTable(['البند', 'القيمة'], [2, 1], [['الجلسات المنفذة', r.sessions], ['الساعات', r.hours], ['إيراد الجلسات', plain(r.revenue)], ['كشف / تقييم', plain(r.evalFees)], ['إيرادات خارجية ضمن الربح', plain(r.profitIncome)], ['مستحقات الدكاترة', plain(r.doctorDues)], ['مصاريف المركز', plain(r.center)], ['صافي الربح', plain(r.profit)]]),
    { h2: 'كل حركات الشهر' }, pdfTable(['التاريخ', 'البيان', 'داخل', 'خارج', 'الطريقة', 'ملاحظة'], [2, 4, 2, 2, 2, 3],
      moves.map(x => [shortDate(x.date), x.text, !x.neutral && x.amount >= 0 ? plain(x.amount) : x.neutral ? plain(x.amount) + ' (تحويل)' : '', !x.neutral && x.amount < 0 ? plain(-x.amount) : '', x.method, x.note || ''])),
    { h2: 'حسابات الأطفال' }, pdfTable(['الطفل', 'مرحّل', 'مدفوع', 'مخصوم', 'الرصيد', 'جلسات'], [4, 2, 2, 2, 2, 1],
      kids.map(({ c, m }) => [c.name, plain(m.carried), plain(m.paid), plain(m.charged), plain(m.closing), m.sessions])),
    { h2: 'حسابات الدكاترة' }, pdfTable(['الدكتور', 'ساعات', 'مرحّل', 'المستحق', 'السلف', 'المنصرف', 'الباقي'], [3, 1, 2, 2, 2, 2, 2],
      docs.map(({ d, a }) => [d.name, a.hours, plain(a.carried), plain(a.due), plain(a.advances), plain(a.paid), plain(a.remaining)]))
  ], `حسابات-${month}`);
}

function pdfDoctor(d) {
  const a = C.doctorAccount(data, d, ui.month);
  return makePdf([
    { h1: 'مركز k.physio — حساب دكتور' }, issued(),
    { kv: [['الدكتور', d.name], ['الشهر', C.monthName(ui.month)], ['نظام الحساب', termText(a.term).replace(/<[^>]+>/g, '')]] },
    pdfTable(['البند', 'القيمة'], [2, 1], [['عدد الجلسات', a.count], ['ساعات الشهر', a.hours], ['إجمالي ساعات الشغل', a.totalHours], ['مرحّل', plain(a.carried)], ['مستحق الشهر', plain(a.due)], ['السلف', plain(a.advances)], ['المنصرف', plain(a.paid)], ['الباقي له', plain(a.remaining)]]),
    { h2: 'ساعات كل يوم' }, pdfTable(['اليوم', 'الساعات'], [2, 1], Object.entries(a.days).map(([day, h]) => [shortDate(day), h])),
    { h2: 'تفاصيل الجلسات' }, pdfTable(['التاريخ', 'الطفل', 'الساعات'], [2, 3, 1], a.list.map(s => [shortDate(s.date), childName(s.childId), s.hours])),
    { h2: 'السلف والمنصرف' }, pdfTable(['التاريخ', 'النوع', 'المبلغ', 'من', 'ملاحظة'], [3, 3, 2, 2, 3], a.money.map(e => [shortDate(e.date), CATEGORIES[e.category], plain(e.amount), C.METHODS[e.method], e.note || '']))
  ], `حساب-${safeName(d.name)}-${ui.month}`);
}

/* ---------- جداول المواعيد ---------- */
const TIMES = Object.fromEntries(Array.from({ length: (23 - 7) * 4 + 1 }, (_, i) => { const t = C.fromMin(7 * 60 + i * 15); return [t, C.timeLabel(t)]; }));
const DAYS_MAP = () => Object.fromEntries(C.WORK_DAYS.map(d => [d, C.DAY_NAMES[d]]));
const slotVisible = s => { const c = child(s.childId); const d = doctor(s.doctorId); return c && c.active !== false && !c.evalOnly && (!s.doctorId || (d && d.active !== false)); };
const slots = filter => data.slots.filter(s => slotVisible(s) && (!filter || filter(s))).sort(C.bySlotTime);
const activeDoctors = () => data.doctors.filter(d => d.active !== false).sort(byName);
const slotDoctor = s => s.doctorId ? doctorName(s.doctorId) : 'بدون دكتور';

function slotRow(s, title, sub) {
  return `<div class="row"><div><b>${title}</b><small>${C.rangeLabel(s)}${sub ? ' · ' + sub : ''}</small></div>${editDel('slot', s.id)}</div>`;
}
const addSlotBtn = (label, preset, cls) => `<button type="button" class="btn small ${cls || ''}" data-act="slotAdd" data-child="${esc(preset.childId || '')}" data-doctor="${esc(preset.doctorId || '')}" data-day="${preset.day === undefined ? '' : preset.day}" data-from="${preset.from || ''}">${label}</button>`;

function doctorsDay() {
  const day = ui.day;
  const groups = activeDoctors().map(d => ({ id: d.id, name: d.name, list: slots(s => s.day === day && s.doctorId === d.id) }));
  const loose = slots(s => s.day === day && !s.doctorId);
  if (loose.length) groups.push({ id: '', name: 'بدون دكتور', list: loose });
  return `<div class="actions" style="margin-bottom:12px">${btn('مراجعة المواعيد وإرسالها', 'scheduleSend', '', 'primary')}</div>
  ${groups.length ? groups.map(g => card(esc(g.name), (g.list.length ? g.list.map(s => slotRow(s, esc(childName(s.childId)))).join('') : empty('لا توجد مواعيد'))
    + (g.id ? `<p>${addSlotBtn('+ إضافة طفل وميعاده', { doctorId: g.id, day }, 'primary')}</p>` : ''))).join('') : card('', empty('ضيف الدكاترة من قسم الدكاترة الأول'))}`;
}
function childTimes() {
  const kids = activeChildren();
  if (!kids.length) return card('', empty('ضيف الأطفال من قسم الأطفال الأول'));
  if (!kids.some(c => c.id === ui.slotChild)) ui.slotChild = kids[0].id;
  const c = child(ui.slotChild), list = slots(s => s.childId === c.id);
  return card('', `<label>اختار الطفل<select data-change="slotChild">${opts(Object.fromEntries(kids.map(k => [k.id, k.name])), c.id)}</select></label>
    ${list.length ? C.WORK_DAYS.flatMap(day => list.filter(s => s.day === day).map(s => slotRow(s, C.DAY_NAMES[day], esc(slotDoctor(s))))).join('') : empty('لسه مفيش مواعيد للطفل ده')}
    <p class="actions">${addSlotBtn('+ إضافة ميعاد', { childId: c.id }, 'primary')}${list.length ? btn('إرسال المواعيد لولي الأمر', 'childTimesSend', c.id, 'small') : ''}</p>`);
}
function freeTimes() {
  const s = data.settings;
  return `${card('مواعيد شغل المركز', `<p>من ${C.timeLabel(s.workStart)} إلى ${C.timeLabel(s.workEnd)} ${btn('تعديل', 'workHours', '', 'small')}</p>`)}
  ${activeDoctors().length ? activeDoctors().map(d => {
    const free = C.freeIntervals(slots(x => x.day === ui.day && x.doctorId === d.id), s.workStart, s.workEnd);
    return card(esc(d.name), free.length ? `<div class="actions">${free.map(f => addSlotBtn(C.rangeLabel(f), { doctorId: d.id, day: ui.day, from: f.from })).join('')}</div>` : empty('مفيش وقت فاضي'));
  }).join('') : card('', empty('ضيف الدكاترة من قسم الدكاترة الأول'))}`;
}
function schedulePage() {
  const tabs = { doctors: 'جدول الدكاترة', child: 'مواعيد طفل', free: 'المواعيد الفاضية' };
  const days = `<div class="tabs">${C.WORK_DAYS.map(d => `<button type="button" class="btn small ${d === ui.day ? 'primary' : ''}" aria-pressed="${d === ui.day}" data-act="schedDay" data-id="${d}">${C.DAY_NAMES[d]}</button>`).join('')}</div>`;
  return `<div class="head"><h1>جداول المواعيد</h1></div>
  <div class="tabs">${Object.entries(tabs).map(([k, l]) => `<button type="button" class="btn ${k === ui.schedTab ? 'primary' : ''}" aria-pressed="${k === ui.schedTab}" data-act="schedTab" data-id="${k}">${l}</button>`).join('')}</div>
  ${ui.schedTab === 'child' ? childTimes() : days + (ui.schedTab === 'free' ? freeTimes() : doctorsDay())}
  <p class="muted">المواعيد أسبوعية ثابتة: بتتكرر كل أسبوع لحد ما تعدلها أو تمسحها.</p>`;
}

function slotForm(recordId, preset) {
  const old = recordId ? data.slots.find(s => s.id === recordId) : null;
  const from = (preset && preset.from) || data.settings.workStart;
  const x = old || Object.assign({ childId: '', doctorId: '', day: ui.day }, preset, { from, to: C.fromMin(Math.min(C.toMin(from) + 60, 23 * 60)) });
  const kids = Object.fromEntries(activeChildren().map(c => [c.id, c.name]));
  const docs = Object.fromEntries(activeDoctors().map(d => [d.id, d.name]));
  openModal(old ? 'تعديل ميعاد' : 'إضافة ميعاد', `<div class="cols">
    ${selectField('الدكتور', 'doctorId', { '': 'بدون دكتور', ...docs }, x.doctorId)}
    ${selectField('الطفل', 'childId', { '': 'اختار…', ...kids }, x.childId, 'required')}
    ${selectField('اليوم', 'day', DAYS_MAP(), x.day)}
    ${selectField('من الساعة', 'from', TIMES, x.from, 'data-change="slotFrom"')}
    ${selectField('إلى الساعة', 'to', TIMES, x.to)}</div>`,
  async v => {
    const record = { id: old ? old.id : uid(), childId: v.childId, doctorId: v.doctorId, day: Number(v.day), from: v.from, to: v.to };
    if (!(record.to > record.from)) return 'ميعاد النهاية لازم يكون بعد البداية';
    const clashes = slots(s => s.id !== record.id && C.overlaps(s, record) && (s.childId === record.childId || (record.doctorId && s.doctorId === record.doctorId)));
    if (clashes.length && !confirm('فيه تعارض مع:\n' + clashes.map(s => `${childName(s.childId)} — ${slotDoctor(s)} — ${C.rangeLabel(s)}`).join('\n') + '\nتحفظ برضه؟')) return 'غير الميعاد أو الدكتور';
    if (old) Object.assign(old, record); else data.slots.push(record);
    ui.day = record.day;
    ui.slotChild = record.childId;
    await done('تم حفظ الميعاد');
  });
}

function scheduleText(day, doctorId) {
  const groups = activeDoctors().filter(d => !doctorId || d.id === doctorId)
    .map(d => ({ name: d.name, list: slots(s => s.day === day && s.doctorId === d.id) })).filter(g => g.list.length);
  if (!groups.length) return '';
  return ['*مركز k.physio*', `مواعيد يوم ${C.DAY_NAMES[day]}`, ...groups.flatMap(g => ['', `*${g.name}*`, ...g.list.map(s => `${childName(s.childId)}: ${C.rangeLabel(s)}`)])].join('\n');
}
/* نافذة إرسال: بدون رقم بيفتح واتساب وتختار الشخص أو الجروب */
function sendForm(title, fields, recipients, selected) {
  openModal(title, `${fields}${selectField('المرسل إليه', 'phone', recipients, selected)}
    <label>راجع الرسالة<textarea name="text" rows="12" required></textarea></label>`,
  v => {
    const number = v.phone ? C.waNumber(v.phone) : '';
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(v.text)}`, '_blank', 'noopener');
    closeModal();
  }, 'فتح واتساب');
}
const PICK = 'اختار من واتساب (شخص أو جروب)';
function doctorRecipients() {
  const out = { '': PICK };
  activeDoctors().filter(d => C.waNumber(d.phone || '')).forEach(d => { out[d.phone] = d.name; });
  return out;
}
function scheduleSendForm() {
  const options = { '': 'كل الدكاترة', ...Object.fromEntries(activeDoctors().map(d => [d.id, d.name])) };
  sendForm(`مواعيد يوم ${C.DAY_NAMES[ui.day]}`, selectField('مواعيد', 'which', options, '', 'data-change="schedWhich"'), doctorRecipients(), '');
  schedulePreview();
}
function schedulePreview() {
  const form = modal.querySelector('form').elements;
  const value = scheduleText(ui.day, form.which.value);
  form.text.value = value;
  $('#formError').textContent = value ? '' : 'مفيش مواعيد في اليوم ده';
  /* لما تختار دكتور واحد، رقمه بيتحدد تلقائي */
  const d = doctor(form.which.value);
  form.phone.value = d && C.waNumber(d.phone || '') ? d.phone : '';
}
function childTimesSend(c) {
  const list = slots(s => s.childId === c.id);
  sendForm(`مواعيد ${esc(c.name)}`, '', { [c.phone]: 'ولي الأمر', '': PICK }, c.phone);
  modal.querySelector('[name=text]').value = ['*مركز k.physio*', `مواعيد جلسات ${c.name}:`, '',
    ...C.WORK_DAYS.flatMap(day => list.filter(s => s.day === day).map(s => `• ${C.DAY_NAMES[day]}: ${C.rangeLabel(s)}${s.doctorId ? ' — ' + doctorName(s.doctorId) : ''}`))].join('\n');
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
  schedTab: id => { ui.schedTab = id; render(); },
  schedDay: id => { ui.day = Number(id); render(); },
  slotAdd: (id, el) => {
    if (!activeChildren().length) return alert('ضيف الأطفال من قسم الأطفال الأول');
    const p = { childId: el.dataset.child, doctorId: el.dataset.doctor, from: el.dataset.from };
    if (el.dataset.day !== '') p.day = Number(el.dataset.day);
    slotForm(null, p);
  },
  slotEdit: id => slotForm(id),
  slotDel: id => remove('slots', id, 'متأكد من مسح الميعاد؟'),
  scheduleSend: () => scheduleSendForm(),
  childTimesSend: id => childTimesSend(child(id)),
  workHours: () => openModal('مواعيد شغل المركز', `<div class="cols">${selectField('من', 'start', TIMES, data.settings.workStart)}${selectField('إلى', 'end', TIMES, data.settings.workEnd)}</div>`,
    async v => {
      if (!(v.end > v.start)) return 'النهاية لازم تكون بعد البداية';
      data.settings.workStart = v.start; data.settings.workEnd = v.end;
      await done('تم الحفظ');
    }),
  saveFile: async () => { download(ready.file, ready.name); closeModal(); await fileSaved(); toast('تم حفظ الملف'); },
  shareFile: async () => {
    try { await navigator.share({ files: [ready.file] }); }
    catch (err) { if (err.name !== 'AbortError') alert('المشاركة مش متاحة هنا، استخدم "حفظ على الجهاز".'); return; }
    closeModal(); await fileSaved();
  },
  pdfStatement: id => pdfStatement(child(id)),
  pdfFull: id => pdfFullForm(child(id)),
  pdfMonth: () => pdfMonth(),
  pdfDoctor: id => pdfDoctor(doctor(id)),
  income: () => incomeForm(),
  incEdit: id => incomeForm(id),
  incDel: id => remove('incomes', id),
  evalNew: () => childForm(null, 'eval'),
  evalVisit: id => evalForm(id),
  evalEdit: id => { const v = data.evals.find(x => x.id === id); evalForm(v.childId, id); },
  evalDel: id => remove('evals', id, 'مسح الكشف؟ المبلغ هيتشال من الحسابات.'),
  convert: id => childForm(id, 'convert'),
  noteAdd: (id, el) => noteForm(id, el.dataset.kind),
  noteEdit: id => { const n = data.notes.find(x => x.id === id); noteForm(n.childId, n.kind, id); },
  noteDel: id => remove('notes', id),
  sendMedical: id => medicalForm(child(id)),
  imageAdd: id => imageForm(id),
  imageOpen: id => imageView(id),
  imageSave: async id => {
    const f = data.files.find(x => x.id === id), blob = await (await fetch(await readFile(id))).blob();
    fileReady(blob, `${f.kind}-${f.date}-${id}.jpg`);
  },
  imageDel: async id => {
    if (!confirm('متأكد من مسح الصورة؟')) return;
    data.files = data.files.filter(f => f.id !== id);
    await save(store => store.delete(id));
    closeModal(); render(); toast('تم المسح');
  },
  navMove: async (id, el) => {
    const order = navOrder(), i = order.indexOf(id), j = i + Number(el.dataset.step);
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    data.settings.navOrder = order;
    await commit();
  },
  navReset: async () => { data.settings.navOrder = []; await commit(); },
  lock,
  theme: async () => { data.settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; applyTheme(); await save(); },
  export: exportData,
  childForm: id => childForm(id),
  childDel: async id => {
    if (!confirm('هيتمسح الطفل وكل حضوره ودفعاته وكشفه وتقاريره وصوره، وده هيغير حسابات الخزنة والدكاترة. لو بطل ييجي بس، الأفضل تعلّم عليه "متوقف". تمسح نهائياً؟')) return;
    data.children = data.children.filter(c => c.id !== id);
    data.attendance = data.attendance.filter(a => a.childId !== id);
    data.payments = data.payments.filter(p => p.childId !== id);
    data.evals = data.evals.filter(v => v.childId !== id);
    data.slots = data.slots.filter(s => s.childId !== id);
    data.notes = data.notes.filter(n => n.childId !== id);
    const images = data.files.filter(f => f.childId === id).map(f => f.id);
    data.files = data.files.filter(f => f.childId !== id);
    await save(store => images.forEach(x => store.delete(x)));
    closeModal(); location.hash = 'children';
    render(); toast('تم المسح');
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
    data.slots = data.slots.filter(s => s.doctorId !== id);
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
    if (kind === 'medicalScope') medicalPreview();
    if (kind === 'schedWhich') schedulePreview();
    if (kind === 'slotFrom') { const f = el.form.elements; if (f.to.value <= el.value) f.to.value = C.fromMin(Math.min(C.toMin(el.value) + 60, 23 * 60)); }
    if (kind === 'recipient') modal.querySelector('[name=phone]').value = el.value;
    return;
  }
  if (kind === 'slotChild') { ui.slotChild = el.value; render(); }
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
