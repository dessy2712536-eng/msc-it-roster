/**
 * GCTU · MPhil/MSc Information Technology · January 2026 Cohort
 * Class Portal back end (roster verification, class register, feedback, thesis topics, student PINs)
 *
 * SETUP
 *  1. In the Google Sheet: Extensions → Apps Script → paste this file → Save.
 *  2. Project Settings (gear) → Script properties:
 *       One property per admin – the property NAME is the admin's email, the VALUE is their password:
 *         first.admin@gmail.com   = <first admin's password>
 *         second.admin@gmail.com  = <second admin's password>
 *       Feedback emails go to every admin listed (or set NOTIFY_EMAIL to override).
 *  3. Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone.
 *  Never write passwords in this file – it is public on GitHub.
 *
 * Sheet tabs (created automatically if missing):
 *  Master List · Log · Sessions · Attendance · Register · Feedback · Thesis · PINs · Supervisors · Chapters · Levies · Payments · Expenses
 *  (Supervisors: one row per student – Index No., Name, Supervisor, Co-Supervisor – filled in by the class reps)
 *  (Chapters: one row per student – Index No., Name, Course, Textbook, Chapter No., Topic – textbook chapter to present)
 *  (Levies: one row per collection, the last row is the current one · Payments: one row per payment; deleted ones stay, marked Deleted)
 *  (Expenses: one row per thing the money was spent on; deleted ones stay, marked Deleted)
 *
 * Student PINs are stored only as salted SHA-256 hashes – nobody (admins included) can read a PIN.
 * Admins can reset a PIN from the Students tab; the student then creates a new one.
 */
/* ═══════════ RUN THIS FIRST: choose "setup" in the function dropdown above and click Run ═══════════ */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('This script is not attached to a Google Sheet. Open the class sheet, then Extensions → Apps Script, and paste the code there.');
  if (!book.getSheetByName('Master List')) throw new Error('No "Master List" tab found. Rename the tab with the student names to exactly: Master List');
  Object.keys(HEAD).forEach(n => tab_(n));
  rebuildRegister_();
  MailApp.getRemainingDailyQuota(); // asks for permission to send feedback emails
  const made = Object.keys(HEAD).concat([T.REGISTER]).filter(n => book.getSheetByName(n));
  Logger.log('Setup complete. Tabs ready: ' + made.join(', '));
  try { SpreadsheetApp.getUi().alert('Class Portal setup complete.\n\nTabs ready: ' + made.join(', ')); } catch (e) {}
}

/* Adds a "Class Portal" menu to the sheet so setup can also be run from there */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Class Portal').addItem('Set up / repair tabs', 'setup').addToUi();
}

const TZ = 'Africa/Accra';
const STATUSES = ['Present', 'Absent', 'Excused'];
const T = {
  MASTER: 'Master List', LOG: 'Log', SESSIONS: 'Sessions',
  ATT: 'Attendance', REGISTER: 'Register', FEEDBACK: 'Feedback',
  THESIS: 'Thesis', PINS: 'PINs', SUPERVISORS: 'Supervisors', CHAPTERS: 'Chapters',
  LEVIES: 'Levies', PAYMENTS: 'Payments', EXPENSES: 'Expenses'
};
const HEAD = {
  'Master List': ['No.', 'Name', 'Index No.', 'Status', 'Verified On', 'Correct Name', 'Correct Index No.', 'Note', 'School Email', 'Personal Email'],
  'Log': ['Timestamp', 'Action', 'Index No.', 'Name', 'Details'],
  'Sessions': ['Session ID', 'Date', 'Course', 'Topic', 'Created', 'Updated', 'Updated By'],
  'Attendance': ['Session ID', 'Index No.', 'Status'],
  'Feedback': ['Timestamp', 'Index No.', 'Name', 'Category', 'Details', 'Session', 'Contact Email', 'Status', 'Handled By'],
  'Thesis': ['Index No.', 'Name', 'Programme', 'Thesis Topic', 'Submitted', 'Updated'],
  'PINs': ['Index No.', 'PIN Hash', 'Salt', 'Set On'],
  'Supervisors': ['Index No.', 'Name', 'Supervisor', 'Co-Supervisor'],
  'Chapters': ['Index No.', 'Name', 'Course', 'Textbook', 'Chapter No.', 'Topic'],
  'Levies': ['Levy ID', 'Title', 'Target (GHS)', 'Rounded Share (GHS)', 'Created', 'Updated', 'Updated By', 'Pay To', 'Merchant ID', 'Mobile Number', 'Network'],
  'Payments': ['Payment ID', 'Levy ID', 'Index No.', 'Name', 'Amount (GHS)', 'Date Paid', 'Method', 'Reference', 'Notes',
    'Recorded By', 'Recorded On', 'Edited By', 'Edited On', 'Status', 'Deleted By', 'Deleted On', 'Paid Via'],
  'Expenses': ['Expense ID', 'Levy ID', 'Date', 'Spent On', 'Amount (GHS)', 'Recorded By', 'Recorded On', 'Edited By', 'Edited On', 'Status', 'Deleted By', 'Deleted On']
};
const PAY_METHODS = ['MTN MoMo', 'Telecel Cash', 'Cash', 'Bank Transfer'];
const PAY_VIA = ['Merchant ID', 'Mobile number']; // asked for mobile money only
const NO_VIA = ['Cash', 'Bank Transfer'];
const FIRST_LEVY = { title: 'Lecturer Hampers', target: 6500 }; // used once, when the Levies tab is empty
const PROGRAMMES = ['MPhil', 'MSc'];
const PIN_TRIES = 5, PIN_LOCK_SECS = 900;
const COL = { status: 4, date: 5, newName: 6, newIdx: 7, note: 8, school: 9, personal: 10 };
const CATEGORIES = { name: 'Name spelling', index: 'Index number', attendance: 'Attendance record', other: 'Other' };

/* ───────────────────────── entry points ───────────────────────── */
function doGet(e) {
  const p = (e && e.parameter) || {};
  // Lookups now need a PIN, so GET only says whether the index exists and has a PIN (no personal data)
  if (p.action === 'lookup' || p.action === 'check') return json_(check_(p.idx));
  return json_({ ok: true, service: 'class-portal' });
}

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); }
  catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return json_(route_(d)); }
  catch (err) { return json_({ ok: false, error: 'server_error', detail: String(err) }); }
  finally { lock.releaseLock(); }
}


function route_(d) {
  const a = String(d.action || '');
  const admin = {
    admin: who => Object.assign(adminData_(), { me: who }),
    getSession: () => getSession_(d.id),
    saveSession: who => saveSession_(d, who),
    deleteSession: who => deleteSession_(d.id, who),
    setFeedback: who => setFeedback_(d.row, d.status, who),
    resetPin: who => resetPin_(d.idx, who),
    setDeadline: who => setDeadline_(d.deadline, who),
    setLevy: who => setLevy_(d, who),
    savePayment: who => savePayment_(d, who),
    deletePayment: who => deletePayment_(d.id, who),
    saveExpense: who => saveExpense_(d, who),
    deleteExpense: who => deleteExpense_(d.id, who)
  };
  if (admin[a]) {
    const who = adminEmail_(d.email, d.key);
    if (who.error) return { ok: false, error: who.error };
    return admin[a](who.email);
  }
  // student actions that need the student's PIN
  const student = {
    login: () => lookup_(d.idx),
    confirm: () => confirm_(d),
    feedback: () => feedback_(d),
    thesis: () => thesis_(d),
    changePin: () => changePin_(d),
    contributions: () => ({ ok: true, contrib: classContrib_(digits_(d.idx)) })
  };
  if (student[a]) {
    const gate = pinGate_(d.idx, d.pin);
    if (gate.error) return { ok: false, error: gate.error, triesLeft: gate.triesLeft };
    return student[a]();
  }
  if (a === 'check') return check_(d.idx);
  if (a === 'setPin') return setPin_(d);
  if (a === 'pinHelp') return pinHelp_(d);
  if (a === 'missing') return missing_(d);
  return { ok: false, error: 'unknown_action' };
}

/* ───────────────────────── student PINs ───────────────────────── */
function check_(idx) {
  idx = digits_(idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  if (findRow_(tab_(T.MASTER), idx) < 0) return { ok: true, found: false };
  return { ok: true, found: true, hasPin: findRowBy_(tab_(T.PINS), 1, idx) > 0, locked: locked_(idx) };
}

/* First visit: student creates a PIN (only allowed while no PIN exists for that index) */
function setPin_(d) {
  const idx = digits_(d.idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const pin = String(d.pin || '');
  const bad = weakPin_(pin);
  if (bad) return { ok: false, error: bad };
  const ms = tab_(T.MASTER);
  const r = findRow_(ms, idx);
  if (r < 0) return { ok: false, error: 'not_found' };
  const ps = tab_(T.PINS);
  if (findRowBy_(ps, 1, idx) > 0) return { ok: false, error: 'pin_exists' };
  writePin_(ps, -1, idx, pin, now_());
  log_(now_(), 'PIN created', idx, ms.getRange(r, 2).getDisplayValue(), '');
  return lookup_(idx);
}

function changePin_(d) {
  const idx = digits_(d.idx);
  const bad = weakPin_(String(d.newPin || ''));
  if (bad) return { ok: false, error: bad };
  const ps = tab_(T.PINS);
  const r = findRowBy_(ps, 1, idx);
  if (r < 0) return { ok: false, error: 'no_pin' };
  writePin_(ps, r, idx, String(d.newPin), now_());
  log_(now_(), 'PIN changed', idx, '', 'by student');
  return { ok: true };
}

/* Checks idx + PIN. Locks the index for 15 minutes after 5 wrong tries. */
function pinGate_(idx, pin) {
  idx = digits_(idx);
  if (!idx) return { error: 'invalid_index' };
  if (locked_(idx)) return { error: 'pin_locked' };
  const ps = tab_(T.PINS);
  const r = findRowBy_(ps, 1, idx);
  if (r < 0) return { error: 'no_pin' };
  const v = ps.getRange(r, 1, 1, 3).getDisplayValues()[0];
  if (/^\d{6}$/.test(String(pin || '')) && hash_(v[2], idx, String(pin)) === v[1]) {
    CacheService.getScriptCache().remove('pinfail_' + idx);
    return { ok: true };
  }
  const c = CacheService.getScriptCache();
  const n = Number(c.get('pinfail_' + idx) || 0) + 1;
  c.put('pinfail_' + idx, String(n), PIN_LOCK_SECS);
  Utilities.sleep(600);
  if (n >= PIN_TRIES) {
    log_(now_(), 'PIN locked', idx, '', PIN_TRIES + ' wrong PIN attempts');
    return { error: 'pin_locked' };
  }
  return { error: 'wrong_pin', triesLeft: PIN_TRIES - n };
}
function locked_(idx) { return Number(CacheService.getScriptCache().get('pinfail_' + idx) || 0) >= PIN_TRIES; }

/* Student forgot PIN → tell the admins (no PIN needed, rate limited) */
function pinHelp_(d) {
  const idx = digits_(d.idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const r = findRow_(tab_(T.MASTER), idx);
  if (r < 0) return { ok: false, error: 'not_found' };
  if (tooMany_(idx)) return { ok: false, error: 'rate_limited' };
  const name = tab_(T.MASTER).getRange(r, 2).getDisplayValue();
  const contact = cleanEmail_(d.contactEmail);
  const now = now_();
  const fb = tab_(T.FEEDBACK);
  const row = fb.getLastRow() + 1;
  fb.getRange(row, 2).setNumberFormat('@');
  fb.getRange(row, 1, 1, 8).setValues([[now, idx, name, 'PIN reset', 'Student forgot their PIN and asked for a reset.', '', contact, 'Open']]);
  log_(now, 'PIN reset requested', idx, name, '');
  notify_('[Class Portal] PIN reset request – ' + name,
    name + ' (' + idx + ') forgot their portal PIN.\n\nOpen the admin page → Students → find them → Reset PIN.' +
    '\nThey can then create a new PIN the next time they sign in.' + (contact ? '\n\nReply to: ' + contact : ''), contact);
  return { ok: true };
}

function resetPin_(idx, who) {
  idx = digits_(idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const ps = tab_(T.PINS);
  const r = findRowBy_(ps, 1, idx);
  if (r < 0) return { ok: false, error: 'no_pin' };
  ps.deleteRow(r);                              // the reset itself is recorded on the Log tab
  CacheService.getScriptCache().remove('pinfail_' + idx);
  const ms = tab_(T.MASTER);
  const mr = findRow_(ms, idx);
  log_(now_(), 'PIN reset', idx, mr > 0 ? ms.getRange(mr, 2).getDisplayValue() : '', 'by ' + (who || '?'));
  return { ok: true };
}

function writePin_(ps, row, idx, pin, when) {
  const salt = Utilities.getUuid();
  if (row < 0) row = ps.getLastRow() + 1;
  ps.getRange(row, 1).setNumberFormat('@');
  ps.getRange(row, 1, 1, 4).setValues([[idx, hash_(salt, idx, pin), salt, when]]);
}
function hash_(salt, idx, pin) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + idx + '|' + pin, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function weakPin_(pin) {
  if (!/^\d{6}$/.test(pin)) return 'pin_format';
  if (/^(\d)\1{5}$/.test(pin) || '0123456789'.indexOf(pin) >= 0 || '9876543210'.indexOf(pin) >= 0) return 'pin_weak';
  return '';
}

/* ───────────────────────── thesis topics ───────────────────────── */
function thesis_(d) {
  const idx = digits_(d.idx);
  if (!thesisOpen_()) return { ok: false, error: 'thesis_closed', deadline: deadline_() };
  const prog = PROGRAMMES.indexOf(d.programme) >= 0 ? d.programme : '';
  if (!prog) return { ok: false, error: 'programme_required' };
  const topic = safe_(d.topic, 300);
  if (topic.length < 10) return { ok: false, error: 'topic_required' };
  const ms = tab_(T.MASTER);
  const r = findRow_(ms, idx);
  if (r < 0) return { ok: false, error: 'not_found' };
  const name = ms.getRange(r, 2).getDisplayValue();
  const th = tab_(T.THESIS);
  const now = now_();
  const tr = findRowBy_(th, 1, idx);
  const row = tr > 0 ? tr : th.getLastRow() + 1;
  const submitted = tr > 0 ? th.getRange(tr, 5).getDisplayValue() : now;
  th.getRange(row, 1).setNumberFormat('@');
  th.getRange(row, 1, 1, 6).setValues([[idx, name, prog, topic, submitted, now]]);
  log_(now, tr > 0 ? 'Thesis topic updated' : 'Thesis topic submitted', idx, name, prog + ' · ' + topic);
  return { ok: true, thesis: { programme: prog, topic: topic, submitted: submitted, updated: now } };
}
/* Submission deadline (Accra time, "yyyy-MM-dd HH:mm"), kept in Script properties as THESIS_DEADLINE. Empty = no deadline. */
function deadline_() { return PropertiesService.getScriptProperties().getProperty('THESIS_DEADLINE') || ''; }
function thesisOpen_() { const dl = deadline_(); return !dl || now_() < dl; }
function setDeadline_(dl, who) {
  dl = String(dl || '').trim().replace('T', ' ');
  const props = PropertiesService.getScriptProperties();
  if (!dl) props.deleteProperty('THESIS_DEADLINE');
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(dl)) props.setProperty('THESIS_DEADLINE', dl);
  else return { ok: false, error: 'invalid_deadline' };
  log_(now_(), dl ? 'Thesis deadline set' : 'Thesis deadline removed', '', '', (dl || '—') + ' · by ' + (who || '?'));
  return { ok: true, thesisDeadline: dl, thesisOpen: thesisOpen_(), now: now_() };
}
/* Supervisors tab → { idx: {supervisor, coSupervisor} } */
function readSupervisors_() {
  const sh = tab_(T.SUPERVISORS);
  const l = sh.getLastRow();
  const o = {};
  if (l >= 2) sh.getRange(2, 1, l - 1, 4).getDisplayValues().forEach(r => {
    const idx = digits_(r[0]);
    if (idx && (r[2] || r[3])) o[idx] = { supervisor: String(r[2]).trim(), coSupervisor: String(r[3]).trim() };
  });
  return o;
}
/* Chapters tab → { idx: {course, textbook, chapter, topic} } */
function readChapters_() {
  const sh = tab_(T.CHAPTERS);
  const l = sh.getLastRow();
  const o = {};
  if (l >= 2) sh.getRange(2, 1, l - 1, 6).getDisplayValues().forEach(r => {
    const idx = digits_(r[0]);
    if (idx && (r[3] || r[4] || r[5])) o[idx] = { course: String(r[2]).trim(), textbook: String(r[3]).trim(), chapter: String(r[4]).trim(), topic: String(r[5]).trim() };
  });
  return o;
}
function readThesis_() {
  const th = tab_(T.THESIS);
  const l = th.getLastRow();
  const o = {};
  if (l >= 2) th.getRange(2, 1, l - 1, 6).getDisplayValues().forEach(r => {
    if (r[0]) o[String(r[0]).trim()] = { programme: r[2], topic: String(r[3]).replace(/^'/, ''), submitted: r[4], updated: r[5] };
  });
  return o;
}
function pinSet_() {
  const ps = tab_(T.PINS);
  const l = ps.getLastRow();
  const o = {};
  if (l >= 2) ps.getRange(2, 1, l - 1, 4).getDisplayValues().forEach(r => { if (r[0] && r[1]) o[String(r[0]).trim()] = r[3] || true; });
  return o;
}

/* ───────────────────────── contributions (class levies) ───────────────────────── */
/* Amounts are added up in whole pesewas so repeated part-payments never drift by a pesewa. */
function pesewas_(v) {
  const n = Number(String(v == null ? '' : v).replace(/[,\s]/g, ''));
  return isFinite(n) ? Math.round(n * 100) : 0;
}
/* What an admin typed → pesewas; 0 unless it is a plain positive amount with at most 2 decimals */
function money_(v) {
  const s = String(v == null ? '' : v).replace(/[,\s]/g, '');
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? pesewas_(s) : 0;
}
function ghs_(p) { return 'GHS ' + (p / 100).toFixed(2); }
function text_(v) { return String(v).replace(/^'/, '').trim(); }
function realDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
}

/* The last row of the Levies tab is the levy being collected now */
function levy_() {
  const sh = tab_(T.LEVIES);
  if (sh.getLastRow() < 2) writeLevy_(2, ['L1', FIRST_LEVY.title, FIRST_LEVY.target, '', now_(), now_(), '', '', '', '', '']);
  const row = sh.getLastRow();
  const v = sh.getRange(row, 1, 1, 11).getDisplayValues()[0];
  return { row: row, id: String(v[0]).trim(), title: text_(v[1]), target: pesewas_(v[2]), rounded: pesewas_(v[3]), created: v[4], payTo: text_(v[7]), payId: text_(v[8]), payPhone: text_(v[9]), payNet: text_(v[10]) };
}
function writeLevy_(row, values) {
  const sh = tab_(T.LEVIES);
  sh.getRange(row, 1, 1, 11).setNumberFormats([['@', '@', '0.00', '0.00', '@', '@', '@', '@', '@', '@', '@']]).setValues([values]);
}
/* Change the current levy, or (startNew) begin another one. Earlier payments stay on the Payments tab under their own levy. */
function setLevy_(d, who) {
  const title = safe_(d.title, 60);
  if (!title) return { ok: false, error: 'levy_title_required' };
  const target = money_(d.target);
  if (!target) return { ok: false, error: 'target_invalid' };
  const blank = String(d.rounded == null ? '' : d.rounded).trim() === '';
  const rounded = blank ? 0 : money_(d.rounded);
  if (!blank && !rounded) return { ok: false, error: 'share_invalid' };
  const cur = levy_();
  if (String(d.levyId || '') !== cur.id) return { ok: false, error: 'levy_changed' };
  // Where students send the money; a page that doesn't send these fields leaves them as they are
  const payTo = d.payTo === undefined ? safe_(cur.payTo, 80) : safe_(d.payTo, 80);
  const payId = d.payId === undefined ? safe_(cur.payId, 40) : safe_(d.payId, 40);
  const payPhone = d.payPhone === undefined ? safe_(cur.payPhone, 20) : safe_(d.payPhone, 20);
  const payNet = d.payNet === undefined ? safe_(cur.payNet, 40) : safe_(d.payNet, 40);
  const now = now_();
  const fresh = d.startNew === true;
  writeLevy_(fresh ? cur.row + 1 : cur.row,
    [fresh ? 'L' + new Date().getTime() : cur.id, title, target / 100, rounded ? rounded / 100 : '', fresh ? now : cur.created, now, who || '', payTo, payId, payPhone, payNet]);
  const say = (t, g, r, to, id, ph, net) => t + ' · target ' + ghs_(g) + ' · share ' + (r ? ghs_(r) : 'automatic') + ' · pay to ' + ([to, id, ph, net].filter(String).join(' ') || '—');
  log_(now, fresh ? 'Levy started' : 'Levy settings changed', '', '',
    (fresh ? '' : say(cur.title, cur.target, cur.rounded, cur.payTo, cur.payId, cur.payPhone, cur.payNet) + ' → ') + say(text_(title), target, rounded, text_(payTo), text_(payId), text_(payPhone), text_(payNet)) + ' · by ' + (who || '?'));
  return { ok: true, contrib: contribData_() };
}

function readPayments_(levyId) {
  const sh = tab_(T.PAYMENTS);
  const l = sh.getLastRow();
  if (l < 2) return [];
  return sh.getRange(2, 1, l - 1, 17).getDisplayValues().map((r, i) => ({
    id: String(r[0]).trim(), levy: String(r[1]).trim(), idx: String(r[2]).trim(), name: r[3], p: pesewas_(r[4]), date: r[5],
    method: r[6], ref: text_(r[7]), notes: text_(r[8]), by: r[9], on: r[10], editedBy: r[11], editedOn: r[12],
    deleted: r[13] === 'Deleted', deletedBy: r[14], deletedOn: r[15], via: r[16], n: i
  })).filter(x => x.id && x.levy === levyId)
    .sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.n - a.n); // newest first
}

/* Every figure both pages show is worked out here, from the live Master List and Payments tabs */
function contrib_() {
  const levy = levy_();
  const ms = tab_(T.MASTER);
  const last = ms.getLastRow();
  const roster = last < 2 ? [] : ms.getRange(2, 1, last - 1, 3).getDisplayValues().filter(r => r[2])
    .map(r => ({ name: r[1], idx: String(r[2]).trim() }));
  const all = readPayments_(levy.id);
  const live = all.filter(x => !x.deleted);
  const auto = roster.length ? Math.ceil(levy.target / roster.length) : 0; // rounded up, so everyone paying reaches the target
  const share = levy.rounded || auto;
  const per = {};
  live.forEach(x => {
    const o = per[x.idx] = per[x.idx] || { p: 0, n: 0, date: x.date, ref: x.ref }; // first one seen is the latest
    o.p += x.p; o.n++;
  });
  let listed = 0;
  const rows = roster.map(s => {
    const o = per[s.idx] || { p: 0, n: 0, date: '', ref: '' };
    listed += o.p;
    return {
      idx: s.idx, name: s.name, expected: share / 100, paid: o.p / 100, balance: Math.max(0, share - o.p) / 100, over: Math.max(0, o.p - share) / 100,
      status: o.p <= 0 ? 'Unpaid' : o.p >= share ? 'Paid' : 'Partial', payments: o.n, lastDate: o.date, lastRef: o.ref
    };
  });
  const collected = live.reduce((t, x) => t + x.p, 0);
  return {
    rows: rows, all: all, live: live,
    head: {
      levyId: levy.id, title: levy.title, payTo: levy.payTo, payId: levy.payId, payPhone: levy.payPhone, payNet: levy.payNet, target: levy.target / 100, rounded: levy.rounded / 100, autoShare: auto / 100, share: share / 100,
      students: roster.length, collected: collected / 100, balance: (levy.target - collected) / 100, // below zero = surplus
      pct: levy.target ? Math.floor(collected / levy.target * 1000) / 10 : 0,
      offList: (collected - listed) / 100, // paid under an index number that is no longer on the Master List
      updated: now_()
    }
  };
}
/* Admin view: everything, including notes, deleted entries and expenses */
function contribData_() {
  const c = contrib_();
  const expenses = readExpenses_(c.head.levyId).filter(x => !x.deleted);
  const spent = expenses.reduce((t, x) => t + x.p, 0);
  return Object.assign({}, c.head, {
    expenses: expenses.map(x => ({ id: x.id, date: x.date, what: x.what, amount: x.p / 100, by: x.by, on: x.on })),
    spent: spent / 100, cashLeft: (Math.round(c.head.collected * 100) - spent) / 100, // below zero = overspent
    rows: c.rows, methods: PAY_METHODS, vias: PAY_VIA, noVia: NO_VIA,
    payments: c.all.map(x => ({
      id: x.id, idx: x.idx, name: x.name, amount: x.p / 100, date: x.date, method: x.method, via: x.via, ref: x.ref, notes: x.notes, by: x.by, on: x.on,
      editedBy: x.editedBy, editedOn: x.editedOn, deleted: x.deleted, deletedBy: x.deletedBy, deletedOn: x.deletedOn
    }))
  });
}
/* Student view of the class. Read-only, and no index numbers, notes, deleted entries or admin emails:
   an index number with no PIN yet can be claimed by whoever types it first, so classmates must not see them. */
function classContrib_(idx) {
  const c = contrib_();
  return Object.assign({}, c.head, {
    rows: c.rows.map(r => ({ name: r.name, me: r.idx === idx, paid: r.paid, balance: r.balance, over: r.over, status: r.status, lastDate: r.lastDate })),
    payments: c.live.map(x => ({ name: x.name, amount: x.p / 100, date: x.date, method: x.method, ref: x.ref, by: String(x.by).split('@')[0], me: x.idx === idx }))
  });
}
/* Totals and the student's own line, for the card on their home page */
function myContrib_(idx) {
  const c = contrib_();
  return Object.assign({}, c.head, { mine: c.rows.filter(r => r.idx === idx)[0] || null });
}

function savePayment_(d, who) {
  const id = String(d.id || '');
  if (!/^P[A-Za-z0-9-]{8,40}$/.test(id)) return { ok: false, error: 'bad_request' };
  const levy = levy_();
  if (String(d.levyId || '') !== levy.id) return { ok: false, error: 'levy_changed' };
  const old = readPayments_(levy.id).filter(x => x.id === id)[0];
  // The page picks the ID, so a save that is retried after a dropped connection is not recorded twice
  if (d.isNew === true && old) return { ok: true, contrib: contribData_() };
  if (d.isNew !== true && (!old || old.deleted)) return { ok: false, error: 'not_found' };

  const idx = digits_(d.idx);
  if (!idx) return { ok: false, error: 'student_required' };
  const ms = tab_(T.MASTER);
  const r = findRow_(ms, idx);
  if (r < 0 && !(old && old.idx === idx)) return { ok: false, error: 'student_required' };
  const name = r > 0 ? ms.getRange(r, 2).getDisplayValue() : old.name;
  const p = money_(d.amount);
  if (!p) return { ok: false, error: 'amount_invalid' };
  const date = String(d.date || '');
  if (!realDate_(date) || date > now_().slice(0, 10)) return { ok: false, error: 'pay_date_invalid' };
  if (PAY_METHODS.indexOf(d.method) < 0) return { ok: false, error: 'method_required' };
  // A page opened before this field existed doesn't send it: keep what is there
  const via = NO_VIA.indexOf(d.method) >= 0 ? '' : d.via === undefined ? (old ? old.via : '') : String(d.via);
  if (d.via !== undefined && NO_VIA.indexOf(d.method) < 0 && PAY_VIA.indexOf(via) < 0) return { ok: false, error: 'via_required' };
  const ref = safe_(d.ref, 60), notes = safe_(d.notes, 200);

  const sh = tab_(T.PAYMENTS);
  const now = now_();
  const row = old ? findRowBy_(sh, 1, id) : sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 17)
    .setNumberFormats([['@', '@', '@', '@', '0.00', '@', '@', '@', '@', '@', '@', '@', '@', '@', '@', '@', '@']])
    .setValues([[id, levy.id, idx, name, p / 100, date, d.method, ref, notes,
      old ? old.by : (who || ''), old ? old.on : now, old ? (who || '') : '', old ? now : '', 'Active', '', '', via]]);
  const say = x => ghs_(x.p) + ' · ' + x.date + ' · ' + x.method + (x.via ? ' via ' + x.via : '') + (x.ref ? ' · ' + x.ref : '');
  const next = { p: p, date: date, method: d.method, via: via, ref: text_(ref) };
  log_(now, old ? 'Payment edited' : 'Payment recorded', idx, name,
    (old ? (old.idx !== idx ? old.name + ' ' + old.idx + ' · ' : '') + say(old) + ' → ' : '') + say(next) + ' · by ' + (who || '?'));
  return { ok: true, contrib: contribData_() };
}

/* Deleting marks the row, so the Sheet always shows what was removed, by whom and when */
function deletePayment_(id, who) {
  id = String(id || '');
  const old = readPayments_(levy_().id).filter(x => x.id === id && !x.deleted)[0];
  if (!old) return { ok: false, error: 'not_found' };
  const sh = tab_(T.PAYMENTS);
  const now = now_();
  sh.getRange(findRowBy_(sh, 1, id), 14, 1, 3).setValues([['Deleted', who || '', now]]);
  log_(now, 'Payment deleted', old.idx, old.name, ghs_(old.p) + ' · ' + old.date + ' · ' + old.method + (old.ref ? ' · ' + old.ref : '') + ' · by ' + (who || '?'));
  return { ok: true, contrib: contribData_() };
}

/* What the money collected was spent on. Only admins get these; the class sees them when an admin shares the breakdown. */
function readExpenses_(levyId) {
  const sh = tab_(T.EXPENSES);
  const l = sh.getLastRow();
  if (l < 2) return [];
  return sh.getRange(2, 1, l - 1, 12).getDisplayValues().map((r, i) => ({
    id: String(r[0]).trim(), levy: String(r[1]).trim(), date: r[2], what: text_(r[3]), p: pesewas_(r[4]), by: r[5], on: r[6],
    deleted: r[9] === 'Deleted', n: i
  })).filter(x => x.id && x.levy === levyId)
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n); // oldest first, as in a written list
}
function saveExpense_(d, who) {
  const id = String(d.id || '');
  if (!/^E[A-Za-z0-9-]{8,40}$/.test(id)) return { ok: false, error: 'bad_request' };
  const levy = levy_();
  if (String(d.levyId || '') !== levy.id) return { ok: false, error: 'levy_changed' };
  const old = readExpenses_(levy.id).filter(x => x.id === id)[0];
  if (d.isNew === true && old) return { ok: true, contrib: contribData_() }; // a retried save, as in savePayment_
  if (d.isNew !== true && (!old || old.deleted)) return { ok: false, error: 'not_found' };
  const what = safe_(d.what, 100);
  if (!what) return { ok: false, error: 'expense_required' };
  const p = money_(d.amount);
  if (!p) return { ok: false, error: 'expense_amount_invalid' };
  const date = String(d.date || '');
  if (!realDate_(date) || date > now_().slice(0, 10)) return { ok: false, error: 'expense_date_invalid' };

  const sh = tab_(T.EXPENSES);
  const now = now_();
  const row = old ? findRowBy_(sh, 1, id) : sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 12)
    .setNumberFormats([['@', '@', '@', '@', '0.00', '@', '@', '@', '@', '@', '@', '@']])
    .setValues([[id, levy.id, date, what, p / 100, old ? old.by : (who || ''), old ? old.on : now, old ? (who || '') : '', old ? now : '', 'Active', '', '']]);
  const say = x => x.what + ' · ' + ghs_(x.p) + ' · ' + x.date;
  log_(now, old ? 'Expense edited' : 'Expense recorded', '', '',
    (old ? say(old) + ' → ' : '') + say({ what: text_(what), p: p, date: date }) + ' · by ' + (who || '?'));
  return { ok: true, contrib: contribData_() };
}
function deleteExpense_(id, who) {
  id = String(id || '');
  const old = readExpenses_(levy_().id).filter(x => x.id === id && !x.deleted)[0];
  if (!old) return { ok: false, error: 'not_found' };
  const sh = tab_(T.EXPENSES);
  const now = now_();
  sh.getRange(findRowBy_(sh, 1, id), 10, 1, 3).setValues([['Deleted', who || '', now]]);
  log_(now, 'Expense deleted', '', '', old.what + ' · ' + ghs_(old.p) + ' · ' + old.date + ' · by ' + (who || '?'));
  return { ok: true, contrib: contribData_() };
}

/* ───────────────────────── student side ───────────────────────── */
function lookup_(idx) {
  idx = digits_(idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const sh = tab_(T.MASTER);
  const r = findRow_(sh, idx);
  if (r < 0) return { ok: true, found: false };
  const v = sh.getRange(r, 1, 1, 10).getDisplayValues()[0];
  return {
    ok: true, found: true, name: v[1], idx: v[2], status: v[3] || 'Not verified', verifiedOn: v[4],
    schoolEmail: v[8], personalEmail: v[9],
    thesis: readThesis_()[idx] || null,
    supervisors: readSupervisors_()[idx] || null,
    chapter: readChapters_()[idx] || null,
    contrib: myContrib_(idx),
    thesisDeadline: deadline_(), thesisOpen: thesisOpen_(),
    attendance: studentAttendance_(idx)
  };
}

function studentAttendance_(idx) {
  const sessions = readSessions_();
  const marks = {};
  readAttendance_().forEach(m => { if (m.idx === idx) marks[m.id] = m.status; });
  return sessions.map(s => ({ id: s.id, date: s.date, course: s.course, topic: s.topic, status: marks[s.id] || 'Not marked' }));
}

function confirm_(d) {
  const idx = digits_(d.idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const em = emails_(d);
  if (em.error) return { ok: false, error: em.error };
  const sh = tab_(T.MASTER);
  const r = findRow_(sh, idx);
  if (r < 0) return { ok: false, error: 'not_found' };
  const now = now_();
  const name = sh.getRange(r, 2).getDisplayValue();
  sh.getRange(r, COL.status, 1, 5).setValues([['Verified', now, '', '', '']]);
  sh.getRange(r, COL.school, 1, 2).setValues([[em.school, em.personal]]);
  log_(now, 'Verified', idx, name, 'Details confirmed correct');
  return { ok: true, status: 'Verified', verifiedOn: now };
}

function feedback_(d) {
  const idx = digits_(d.idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const cat = CATEGORIES[d.category] ? d.category : '';
  if (!cat) return { ok: false, error: 'invalid_category' };
  if (tooMany_(idx)) return { ok: false, error: 'rate_limited' };
  const sh = tab_(T.MASTER);
  const r = findRow_(sh, idx);
  if (r < 0) return { ok: false, error: 'not_found' };
  const name = sh.getRange(r, 2).getDisplayValue();
  const message = safe_(d.message, 600);
  const contact = cleanEmail_(d.contactEmail);
  if (d.contactEmail && !contact) return { ok: false, error: 'invalid_email' };
  const now = now_();
  let details = message;
  let sessionLabel = '';

  if (cat === 'name') {
    const newName = safe_(d.newName, 120);
    if (!newName || newName === name) return { ok: false, error: 'nothing_changed' };
    sh.getRange(r, COL.status, 1, 3).setValues([['Correction requested', now, newName]]);
    if (message) sh.getRange(r, COL.note).setValue(message);
    details = 'Correct name: ' + newName + (message ? ' | ' + message : '');
  } else if (cat === 'index') {
    const newIdx = digits_(d.newIdx);
    if (!newIdx || newIdx === idx) return { ok: false, error: 'nothing_changed' };
    sh.getRange(r, COL.newIdx).setNumberFormat('@');
    sh.getRange(r, COL.status, 1, 2).setValues([['Correction requested', now]]);
    sh.getRange(r, COL.newIdx).setValue(newIdx);
    if (message) sh.getRange(r, COL.note).setValue(message);
    details = 'Correct index: ' + newIdx + (message ? ' | ' + message : '');
  } else {
    if (!message) return { ok: false, error: 'message_required' };
    if (cat === 'attendance' && d.sessionId) {
      const s = readSessions_().filter(x => x.id === String(d.sessionId))[0];
      if (s) sessionLabel = s.date + ' · ' + s.course;
    }
  }

  const fb = tab_(T.FEEDBACK);
  const row = fb.getLastRow() + 1;
  fb.getRange(row, 2).setNumberFormat('@');
  fb.getRange(row, 1, 1, 8).setValues([[now, idx, name, CATEGORIES[cat], details, sessionLabel, contact, 'Open']]);
  log_(now, 'Feedback: ' + CATEGORIES[cat], idx, name, details);
  notify_('[Class Portal] ' + CATEGORIES[cat] + ' – ' + name,
    [
      'New feedback from the class portal', '',
      'Student:   ' + name, 'Index No.: ' + idx, 'Category:  ' + CATEGORIES[cat],
      sessionLabel ? 'Class:     ' + sessionLabel : '', '',
      'Details:', details || '(none)', '',
      contact ? 'Reply to:  ' + contact : 'No contact email given', '',
      'Sent ' + now + ' (Accra time). Mark it resolved on the admin page.'
    ].filter(x => x !== null).join('\n'),
    contact);
  return { ok: true };
}

function missing_(d) {
  const idx = digits_(d.idx);
  if (!idx) return { ok: false, error: 'invalid_index' };
  const name = safe_(d.name, 120);
  if (!name) return { ok: false, error: 'name_required' };
  const em = emails_(d);
  if (em.error) return { ok: false, error: em.error };
  if (tooMany_(idx)) return { ok: false, error: 'rate_limited' };
  if (findRow_(tab_(T.MASTER), idx) > 0) return { ok: false, error: 'already_listed' };
  const now = now_();
  const details = 'School: ' + (em.school || '—') + ' | Personal: ' + em.personal;
  log_(now, 'Missing name', idx, name, details);
  const fb = tab_(T.FEEDBACK);
  const row = fb.getLastRow() + 1;
  fb.getRange(row, 2).setNumberFormat('@');
  fb.getRange(row, 1, 1, 8).setValues([[now, idx, name, 'Missing from list', details, '', em.personal, 'Open']]);
  notify_('[Class Portal] Missing from list – ' + name,
    'A student says they are not on the class list.\n\nName:      ' + name + '\nIndex No.: ' + idx +
    '\nSchool:    ' + (em.school || '—') + '\nPersonal:  ' + em.personal +
    '\n\nAdd them to the Master List tab if they belong to the class.', em.personal);
  return { ok: true };
}

/* ───────────────────────── admin side ───────────────────────── */
/* Admins = script properties whose name is an email address; value = that admin's password */
function admins_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(p).filter(k => k.indexOf('@') > 0).map(k => ({ email: k.trim().toLowerCase(), pass: p[k] }));
}
function adminEmail_(email, key) {
  const list = admins_();
  if (!list.length) return { error: 'admin_key_not_set' };
  email = String(email || '').trim().toLowerCase();
  const a = list.filter(x => x.email === email)[0];
  if (!a || String(key || '') !== String(a.pass)) { Utilities.sleep(800); return { error: 'wrong_key' }; }
  return { email: a.email };
}

function adminData_() {
  const sh = tab_(T.MASTER);
  const last = sh.getLastRow();
  const sessions = readSessions_();
  const att = readAttendance_();
  const per = {}; // idx -> {P,A,E}
  const perSession = {};
  const matrix = {};
  att.forEach(m => {
    (matrix[m.id] = matrix[m.id] || {})[m.idx] = m.status;
    (per[m.idx] = per[m.idx] || { Present: 0, Absent: 0, Excused: 0 })[m.status]++;
    (perSession[m.id] = perSession[m.id] || { Present: 0, Absent: 0, Excused: 0 })[m.status]++;
  });
  const thesis = readThesis_();
  const pins = pinSet_();
  const sups = readSupervisors_();
  const chaps = readChapters_();
  const rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, 10).getDisplayValues().filter(r => r[2]).map(r => {
    const c = per[r[2]] || { Present: 0, Absent: 0, Excused: 0 };
    const t = thesis[String(r[2]).trim()] || {};
    const pin = pins[String(r[2]).trim()];
    return {
      no: r[0], name: r[1], idx: r[2], status: r[3] || 'Not verified', date: r[4],
      newName: r[5], newIdx: r[6], note: r[7], schoolEmail: r[8], personalEmail: r[9],
      present: c.Present, absent: c.Absent, excused: c.Excused,
      pinSet: !!pin, pinSetOn: pin === true ? '' : (pin || ''),
      supervisor: (sups[digits_(r[2])] || {}).supervisor || '', coSupervisor: (sups[digits_(r[2])] || {}).coSupervisor || '',
      chapter: chaps[digits_(r[2])] || null,
      programme: t.programme || '', topic: t.topic || '', thesisSubmitted: t.submitted || '', thesisUpdated: t.updated || ''
    };
  });
  const fb = tab_(T.FEEDBACK);
  const fl = fb.getLastRow();
  const feedback = fl < 2 ? [] : fb.getRange(2, 1, fl - 1, 9).getDisplayValues().map((r, i) => ({
    row: i + 2, date: r[0], idx: r[1], name: r[2], category: r[3], details: r[4], session: r[5], contact: r[6], status: r[7] || 'Open', by: r[8]
  })).reverse();
  return {
    ok: true, updated: now_(), rows: rows,
    thesisDeadline: deadline_(), thesisOpen: thesisOpen_(),
    sessions: sessions.map(s => Object.assign({}, s, { counts: perSession[s.id] || { Present: 0, Absent: 0, Excused: 0 } })),
    feedback: feedback, matrix: matrix, contrib: contribData_(),
    courses: unique_(sessions.map(s => s.course))
  };
}

function getSession_(id) {
  const s = readSessions_().filter(x => x.id === String(id))[0];
  if (!s) return { ok: false, error: 'not_found' };
  const marks = {};
  readAttendance_().forEach(m => { if (m.id === s.id) marks[m.idx] = m.status; });
  return { ok: true, session: s, marks: marks };
}

function saveSession_(d, who) {
  const date = String(d.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'invalid_date' };
  const course = safe_(d.course, 80);
  if (!course) return { ok: false, error: 'course_required' };
  const topic = safe_(d.topic, 120);
  const marks = d.marks || {};
  const valid = {};
  const roster = rosterIdx_();
  Object.keys(marks).forEach(k => {
    const i = digits_(k);
    if (i && roster[i] && STATUSES.indexOf(marks[k]) >= 0) valid[i] = marks[k];
  });
  if (!Object.keys(valid).length) return { ok: false, error: 'no_marks' };

  const ss = tab_(T.SESSIONS);
  const now = now_();
  let id = String(d.id || '');
  const existing = id ? findRowBy_(ss, 1, id) : -1;
  if (id && existing < 0) return { ok: false, error: 'not_found' };
  if (!id) id = 'S' + new Date().getTime();
  const row = existing > 0 ? existing : ss.getLastRow() + 1;
  ss.getRange(row, 1, 1, 2).setNumberFormat('@');
  const created = existing > 0 ? ss.getRange(row, 5).getDisplayValue() : now;
  ss.getRange(row, 1, 1, 7).setValues([[id, date, course, topic, created, now, who || '']]);

  const keep = readAttendance_().filter(m => m.id !== id);
  Object.keys(valid).forEach(i => keep.push({ id: id, idx: i, status: valid[i] }));
  writeAttendance_(keep);
  rebuildRegister_();
  log_(now, existing > 0 ? 'Register updated' : 'Register taken', '', course, date + ' · ' + Object.keys(valid).length + ' students · by ' + (who || '?'));
  return { ok: true, id: id };
}

function deleteSession_(id, who) {
  id = String(id || '');
  const ss = tab_(T.SESSIONS);
  const r = findRowBy_(ss, 1, id);
  if (r < 0) return { ok: false, error: 'not_found' };
  const info = ss.getRange(r, 2, 1, 2).getDisplayValues()[0];
  ss.deleteRow(r);
  writeAttendance_(readAttendance_().filter(m => m.id !== id));
  rebuildRegister_();
  log_(now_(), 'Register deleted', '', info[1], info[0] + ' · by ' + (who || '?'));
  return { ok: true };
}

function setFeedback_(row, status, who) {
  const fb = tab_(T.FEEDBACK);
  row = Number(row);
  if (!(row >= 2 && row <= fb.getLastRow())) return { ok: false, error: 'not_found' };
  if (['Open', 'Resolved'].indexOf(status) < 0) return { ok: false, error: 'invalid_status' };
  fb.getRange(row, 8, 1, 2).setValues([[status, status === 'Resolved' ? (who || '') : '']]);
  return { ok: true };
}

/* Register tab: students × classes grid, rebuilt after every save */
function rebuildRegister_() {
  const reg = tab_(T.REGISTER);
  const sessions = readSessions_();
  const att = readAttendance_();
  const map = {};
  att.forEach(m => { map[m.id + '|' + m.idx] = m.status; });
  const ms = tab_(T.MASTER);
  const last = ms.getLastRow();
  const students = last < 2 ? [] : ms.getRange(2, 1, last - 1, 3).getDisplayValues().filter(r => r[2]);
  const header = ['No.', 'Name', 'Index No.'].concat(sessions.map(s => s.date + ' ' + s.course), ['Present', 'Absent', 'Excused', 'Attendance %']);
  const body = students.map(r => {
    let p = 0, a = 0, e = 0;
    const cells = sessions.map(s => {
      const st = map[s.id + '|' + r[2]] || '';
      if (st === 'Present') p++; else if (st === 'Absent') a++; else if (st === 'Excused') e++;
      return st ? st.charAt(0) : '';
    });
    const pct = (p + a) ? Math.round(p / (p + a) * 100) + '%' : '';
    return [r[0], r[1], r[2]].concat(cells, [p, a, e, pct]);
  });
  reg.clearContents();
  const all = [header].concat(body);
  reg.getRange(1, 3, all.length, 1).setNumberFormat('@');
  reg.getRange(1, 1, all.length, header.length).setValues(all);
  reg.getRange(1, 1, 1, header.length).setFontWeight('bold');
  reg.setFrozenRows(1);
}

/* ───────────────────────── data helpers ───────────────────────── */
function readSessions_() {
  const ss = tab_(T.SESSIONS);
  const l = ss.getLastRow();
  if (l < 2) return [];
  return ss.getRange(2, 1, l - 1, 7).getDisplayValues().filter(r => r[0])
    .map(r => ({ id: r[0], date: r[1], course: r[2], topic: r[3], updated: r[5], by: r[6] }))
    .sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1));
}
function readAttendance_() {
  const at = tab_(T.ATT);
  const l = at.getLastRow();
  if (l < 2) return [];
  return at.getRange(2, 1, l - 1, 3).getDisplayValues().filter(r => r[0])
    .map(r => ({ id: r[0], idx: r[1], status: r[2] }));
}
function writeAttendance_(list) {
  const at = tab_(T.ATT);
  const l = at.getLastRow();
  if (l >= 2) at.getRange(2, 1, l - 1, 3).clearContent();
  if (!list.length) return;
  at.getRange(2, 1, list.length, 2).setNumberFormat('@');
  at.getRange(2, 1, list.length, 3).setValues(list.map(m => [m.id, m.idx, m.status]));
}
function rosterIdx_() {
  const ms = tab_(T.MASTER);
  const l = ms.getLastRow();
  const o = {};
  if (l >= 2) ms.getRange(2, 3, l - 1, 1).getDisplayValues().forEach(r => { if (r[0]) o[String(r[0]).trim()] = true; });
  return o;
}

function tab_(name) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sh = book.getSheetByName(name);
  if (!sh) {
    sh = book.insertSheet(name);
    if (HEAD[name]) {
      sh.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  if (HEAD[name] && sh.getLastRow() >= 1 && sh.getRange(1, HEAD[name].length).getDisplayValue() === '') {
    sh.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]).setFontWeight('bold');
  }
  if (name === T.MASTER && sh.getRange(1, COL.school).getDisplayValue() !== 'School Email') {
    sh.getRange(1, COL.school, 1, 2).setValues([['School Email', 'Personal Email']]).setFontWeight('bold');
  }
  return sh;
}
function findRow_(sh, idx) { return findRowBy_(sh, 3, idx); }
function findRowBy_(sh, col, value) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const vals = sh.getRange(2, col, last - 1, 1).getDisplayValues();
  for (let i = 0; i < vals.length; i++) if (String(vals[i][0]).trim() === value) return i + 2;
  return -1;
}
function log_(ts, action, idx, name, details) {
  const lg = tab_(T.LOG);
  const row = lg.getLastRow() + 1;
  lg.getRange(row, 3).setNumberFormat('@');
  lg.getRange(row, 1, 1, 5).setValues([[ts, action, idx, name, details]]);
}
function notify_(subject, body, replyTo) {
  try {
    const to = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL') ||
      admins_().map(a => a.email).join(',') || Session.getEffectiveUser().getEmail();
    if (!to) return;
    const opts = { to: to, subject: subject, body: body, name: 'GCTU MSc IT Class Portal' };
    if (replyTo) opts.replyTo = replyTo;
    MailApp.sendEmail(opts);
  } catch (err) { log_(now_(), 'Email failed', '', '', String(err)); }
}
function tooMany_(idx) {
  const c = CacheService.getScriptCache();
  const k = 'fb_' + idx;
  const n = Number(c.get(k) || 0);
  if (n >= 5) return true;
  c.put(k, String(n + 1), 3600);
  return false;
}
function emails_(d) {
  const personal = cleanEmail_(d.personalEmail);
  const school = d.schoolEmail ? cleanEmail_(d.schoolEmail) : '';
  if (!String(d.personalEmail || '').trim()) return { error: 'email_required' };
  if (!personal || (String(d.schoolEmail || '').trim() && !school)) return { error: 'invalid_email' };
  return { school: school, personal: personal };
}
function cleanEmail_(s) {
  s = String(s || '').trim().toLowerCase().slice(0, 120);
  return /^[^\s@=+\-][^\s@]*@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : '';
}
function unique_(a) { const o = {}; a.forEach(x => { if (x) o[x] = 1; }); return Object.keys(o).sort(); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function digits_(s) { s = String(s || '').replace(/\s+/g, ''); return /^\d{8,12}$/.test(s) ? s : ''; }
function safe_(s, n) {
  s = String(s || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n || 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s; // stop spreadsheet formula injection
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
