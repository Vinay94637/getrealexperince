import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const html = fs.readFileSync(new URL('public/index.html', root), 'utf8');
const main = html.match(/<script>\s*(\/\* Kestrel Lane[\s\S]*?)<\/script>/)[1];
const data = main.slice(0, main.indexOf('/* Interface for the Kestrel Lane practice ledger. */'));
const context = vm.createContext({ console, Date, FormData, Map, Set });
vm.runInContext(data + `
let state = { done: {}, journals: [] }, view = 'invoice-entry', invoiceId = '', draft = {};
let testDate = '2026-04-30', saves = 0, remotes = 0, renders = 0, lastError = '';
const today = () => testDate;
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => n ? gbp(n) : '';
const shortDate = d => d;
const fmtDate = d => d;
const title = (h, sub) => '<h1>' + h + '</h1><p>' + (sub || '') + '</p>';
const accountOptions = () => Object.entries(ACC).map(([code, a]) => '<option value="' + code + '">' + a.name + '</option>').join('');
const docHTML = t => '<article>' + esc(t.doc.ref) + '</article>';
const saveLocal = () => { saves++; };
const pushRemote = () => { remotes++; };
const render = () => { renders++; };
const showPostingError = (id, error) => { lastError = error; };
const document = { getElementById: () => ({ focus() {} }) };
`, context);
vm.runInContext(fs.readFileSync(new URL('public/invoices.js', root), 'utf8'), context);
vm.runInContext(`
globalThis.testAPI = {
  ids: () => TASKS.filter(invoiceTask).map(t => t.id),
  source: id => invoiceSource(TASKS.find(t => t.id === id)),
  fields(id) {
    const t = TASKS.find(t => t.id === id), s = invoiceSource(t), f = new FormData();
    Object.entries({party:s.party,reference:t.doc.ref,date:t.date,nominal:s.nominal,taxCode:s.taxCode,
      net:String(s.net/100),vat:String(s.vat/100),gross:String(s.gross/100),settlement:s.control}).forEach(([k,v]) => f.set(k,v));
    return f;
  },
  validate(id, overrides = {}, extra = []) {
    const f = this.fields(id); Object.entries(overrides).forEach(([k,v]) => f.set(k,v));
    return validateInvoiceEntry(TASKS.find(t => t.id === id), f, state.journals.concat(extra), testDate);
  },
  reset() { state = { done:{}, journals:[] }; testDate = '2026-04-30'; saves = remotes = renders = 0; lastError = ''; invoiceAttempts.clear(); },
  setDate: date => { testDate = date; },
  post(id, overrides = {}) {
    invoiceId = id;
    const f = this.fields(id); Object.entries(overrides).forEach(([k,v]) => f.set(k,v));
    const oldFormData = FormData; FormData = function() { return f; };
    try { return submitInvoice({dataset:{task:id}}); } finally { FormData = oldFormData; }
  },
  journal: id => state.journals.find(j => j.id === id),
  task: id => TASKS.find(t => t.id === id),
  snapshot: () => JSON.stringify({state,saves,remotes,renders,lastError}),
  register: kind => invoiceRegisterHTML(kind),
  detail: id => invoiceDetailHTML(id),
};
`, context);
const api = context.testAPI;
const snapshot = () => JSON.parse(api.snapshot());
const clone = value => JSON.parse(JSON.stringify(value));

const ids = Array.from(api.ids());
assert.equal(ids.length, 13, 'all April sales/purchase invoices, credit notes and paid VAT bills classified');
for (const id of ids) {
  api.reset();
  const result = api.validate(id);
  assert.equal(result.error, undefined, `${id} should accept its actual source`);
  assert.equal(result.lines.reduce((sum, [, dr, cr]) => sum + Math.round(dr * 100) - Math.round(cr * 100), 0), 0);
  assert.equal(api.post(id), true, `${id} should post through the same guided task`);
  const after = snapshot();
  assert.equal(after.state.journals.length, 1);
  assert.equal(after.state.journals[0].id, id);
  assert.equal(after.state.journals[0].mode, 'guided');
  assert.equal(after.state.done[id].n, 1);
  assert.equal(after.saves, 1); assert.equal(after.remotes, 1);
  assert.equal(api.post(id), false, 'double submission must not duplicate journals');
  assert.equal(snapshot().state.journals.length, 1);
}

api.reset();
const rejected = [
  { party: 'Hollins & Reed Interiors' }, { reference: 'INV-WRONG' }, { date: '2026-04-08' },
  { nominal: '5000' }, { settlement: '1200' }, { taxCode: 'T0' },
  { net: '4200.001' }, { vat: '-840' }, { gross: '5040.001' },
  { net: '4000', vat: '800', gross: '4800' }, { net: '4200', vat: '0', gross: '4200' },
  { net: '4200', vat: '840', gross: '5041' },
];
for (const invalid of rejected) {
  assert.ok(api.validate('t10', invalid).error, `reject invalid invoice field ${JSON.stringify(invalid)}`);
  assert.equal(snapshot().state.journals.length, 0, 'validation never mutates the ledger');
}
api.setDate('2026-04-08');
assert.ok(api.validate('t10').error, 'future invoices cannot be posted');
assert.match(api.detail('t10'), /has not arrived|document arrives/i);
assert.doesNotMatch(api.detail('t10'), /id="invoice-entry-form"/);
api.setDate('2026-04-30');

const duplicate = clone(api.task('t10'));
duplicate.id = 'another-id';
assert.ok(api.validate('t10', {}, [duplicate]).error, 'same-party duplicate reference rejected even with another ID');
duplicate.party = 'Hollins & Reed Interiors';
assert.equal(api.validate('t10', {}, [duplicate]).error, undefined, 'references belong to a party, not a global namespace');

api.reset();
assert.equal(api.post('t10', { vat: '1' }), false);
assert.equal(api.post('t10'), true);
assert.equal(snapshot().state.done.t10.n, 2, 'corrected invoice records the prior failed attempt');

for (const [id, code, debit, credit] of [['t14', '1100', 0, 240], ['t20', '2100', 600, 0], ['t04', '1200', 0, 14400]]) {
  api.reset(); api.post(id);
  assert.deepEqual(Array.from(api.journal(id).lines.find(line => line[0] === code)), [code, debit, credit], 'credit notes and already-paid purchases use the correct ledger direction');
}
api.reset();
api.setDate('2026-04-01');
assert.match(api.register('sales'), /Scheduled/);
assert.doesNotMatch(api.register('sales'), /href="#invoice-t10"/);
assert.match(api.detail('not-an-invoice'), /Invoice unavailable/);
api.setDate('2026-04-30');
api.post('t05');
assert.match(api.detail('t05'), /Document posted/);
assert.match(api.detail('t05'), /href="#journal-t05"/);
assert.doesNotMatch(api.detail('t05'), /id="invoice-entry-form"/);

console.log(`PASS: ${ids.length} real source-document posting cases, duplicate/future guards, VAT/coding/amount validation, credit notes, cash settlement and shared task completion (${fileURLToPath(root)})`);
