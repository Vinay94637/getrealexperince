import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/supplier-statements.js', import.meta.url), 'utf8');
const journal = (id, party, date, ref, pence) => ({ id, party, date, doc: { ref }, title: ref,
  lines: pence > 0 ? [['5000', pence / 100, 0], ['2100', 0, pence / 100]] :
    [['2100', -pence / 100, 0], ['1200', 0, -pence / 100]],
});
const books = () => [
  journal('t06', 'Calder Ceramics Ltd', '2026-04-07', 'CC 10452', 1440000),
  journal('t19', 'Calder Ceramics Ltd', '2026-04-21', 'CC 10611', 960000),
  journal('t24', 'Calder Ceramics Ltd', '2026-04-28', 'FP to CALDER', -1440000),
  journal('t08', 'Tameside Textiles Ltd', '2026-04-08', 'TT 3390', 840000),
  journal('t20', 'Tameside Textiles Ltd', '2026-04-22', 'TT CN 071', -60000),
  journal('t26', 'Tameside Textiles Ltd', '2026-04-29', 'Cheque 100001', -200000),
];
const calder = () => ({ matches: { 'cc-10452': 't06', 'cc-10611': 't19', 'cc-payment': 't24' }, outstanding: {}, finalized: true });
const tameside = () => ({ matches: { 'tt-3390': 't08', 'tt-cn071': 't20' }, outstanding: { t26: 'payment-in-transit' }, finalized: true });
const plain = object => JSON.parse(JSON.stringify(object));
function runtime(journals = books()) {
  const context = vm.createContext({
    state: { journals, rec: { matches: { 'apr-01': 't01:0' }, finalized: true, supplierStatements: {} } },
    view: 'supplier-statements', calls: { saved: 0, remote: 0, rendered: 0 },
    postedJournals: () => context.state.journals,
    FormData: class { constructor(form) { this.values = form.values; } get(name) { return this.values[name] ?? null; } },
    saveLocal: () => context.calls.saved++, pushRemote: () => context.calls.remote++, render: () => context.calls.rendered++,
    document: { getElementById: () => ({ focus() {} }) },
    esc: value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    gbp: value => '£' + Number(value).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    money: value => value ? Number(value).toFixed(2) : '', shortDate: value => value,
    title: (heading, summary) => `<h1>${heading}</h1><p>${summary}</p>`, US: 'Kestrel Lane Homeware Ltd', TASKS: [],
  });
  vm.runInContext(source, context);
  return context;
}
function form(id, evidence) {
  return { dataset: { statement: id }, values: Object.fromEntries([
    ...Object.entries(evidence.matches).map(([key, value]) => ['match:' + key, value]),
    ...Object.entries(evidence.outstanding).map(([key, value]) => ['outstanding:' + key, value]),
  ]) };
}

test('Calder matches independent invoices and payment to the £9,600 creditor balance', () => {
  const app = runtime();
  const result = app.supplierStatementCalc('calder', books(), calder());
  assert.equal(result.statementPence, 960000);
  assert.equal(result.ledgerPence, 960000);
  assert.equal(result.differencePence, 0);
  assert.equal(result.ready, true);
  assert.equal(result.done, true);
});

test('Tameside requires the £2,000 payment in transit, not just a zero arithmetic difference', () => {
  const app = runtime();
  const unexplained = tameside();
  unexplained.outstanding = {};
  let result = app.supplierStatementCalc('tameside', books(), unexplained);
  assert.equal(result.statementPence, 780000);
  assert.equal(result.ledgerPence, 580000);
  assert.equal(result.adjustedPence, 580000);
  assert.equal(result.differencePence, 0);
  assert.equal(result.done, false);
  assert.equal(result.invalidOutstanding.length, 1);
  unexplained.outstanding.t26 = 'query-supplier';
  assert.equal(app.supplierStatementCalc('tameside', books(), unexplained).done, false);
  result = app.supplierStatementCalc('tameside', books(), tameside());
  assert.equal(result.ready, true);
  assert.equal(result.done, true);
});

test('an unposted payment cannot be hidden by matching the statement balance alone', () => {
  const app = runtime();
  const journals = books().filter(entry => entry.id !== 't26');
  const result = app.supplierStatementCalc('tameside', journals, tameside());
  assert.equal(result.differencePence, 0);
  assert.equal(result.done, false);
  assert.deepEqual(plain(result.missingBooks).map(entry => entry.journalId), ['t26']);
});

test('wrong supplier, reference, date, amount and creditor sign each prevent completion', () => {
  const app = runtime();
  for (const mutate of [
    entry => { entry.party = 'Calder Ceramics Ltd'; },
    entry => { entry.doc.ref = 'TT CN 072'; },
    entry => { entry.date = '2026-04-23'; },
    entry => { entry.lines[0][1] = 599; },
    entry => { entry.lines = entry.lines.map(([code, debit, credit]) => [code, credit, debit]); },
  ]) {
    const journals = books();
    mutate(journals.find(entry => entry.id === 't20'));
    assert.equal(app.supplierStatementCalc('tameside', journals, tameside()).done, false);
  }
});

test('duplicate ledger IDs and reusing one match do not count as reconciled', () => {
  const app = runtime();
  const journals = books();
  journals.push(structuredClone(journals[0]));
  assert.equal(app.supplierStatementCalc('calder', journals, calder()).done, false);
  const duplicateMatch = calder();
  duplicateMatch.matches['cc-10611'] = 't06';
  const result = app.supplierStatementCalc('calder', books(), duplicateMatch);
  assert.equal(result.done, false);
  assert.equal(result.unmatchedStatements.length, 1);
});

test('unexpected offsetting entries cannot be classified away, and later months stay outside April', () => {
  const app = runtime();
  const journals = books().concat(
    journal('extra-invoice', 'Calder Ceramics Ltd', '2026-04-30', 'EXTRA-1', 12000),
    journal('extra-payment', 'Calder Ceramics Ltd', '2026-04-30', 'EXTRA-2', -12000),
  );
  const evidence = calder();
  evidence.outstanding = { 'extra-invoice': 'invoice-not-on-statement', 'extra-payment': 'payment-in-transit' };
  const result = app.supplierStatementCalc('calder', journals, evidence);
  assert.equal(result.differencePence, 0);
  assert.equal(result.done, false);
  const future = books().concat(journal('future', 'Calder Ceramics Ltd', '2026-06-02', 'JUNE-PI', 60000));
  assert.equal(app.supplierStatementCalc('calder', future, calder()).done, true);
});

test('restore revalidates completion against supplied journals and preserves valid partial choices', () => {
  const app = runtime([]);
  const restored = app.readSupplierStatements({ calder: calder(), tameside: tameside(), unknown: { finalized: true } }, books());
  assert.equal(restored.calder.finalized, true);
  assert.equal(restored.tameside.finalized, true);
  assert.equal(restored.unknown, undefined);
  const missing = books().filter(entry => entry.id !== 't26');
  const checked = app.readSupplierStatements({ tameside: tameside() }, missing);
  assert.equal(checked.tameside.finalized, false);
  const tampered = app.readSupplierStatements({ calder: { matches: {}, outstanding: {}, finalized: true } }, books());
  assert.equal(tampered.calder.finalized, false);
  const partial = calder();
  delete partial.matches['cc-payment'];
  const reread = app.readSupplierStatements({ calder: partial }, books());
  assert.deepEqual(plain(reread.calder.matches), { 'cc-10452': 't06', 'cc-10611': 't19' });
  assert.equal(reread.calder.finalized, false);
});

test('submit and reopen save only reconciliation evidence and preserve existing bank matches', () => {
  const app = runtime();
  const originalBooks = JSON.stringify(app.state.journals);
  app.submitSupplierStatement(form('tameside', { matches: { 'tt-3390': 't08' }, outstanding: {}, finalized: false }));
  assert.equal(app.state.rec.supplierStatements.tameside.finalized, false);
  assert.equal(app.state.rec.supplierStatements.tameside.matches['tt-3390'], 't08');
  app.submitSupplierStatement(form('tameside', tameside()));
  assert.equal(app.state.rec.supplierStatements.tameside.finalized, true);
  assert.equal(JSON.stringify(app.state.journals), originalBooks);
  assert.deepEqual(plain(app.state.rec.matches), { 'apr-01': 't01:0' });
  assert.equal(app.state.rec.finalized, true);
  assert.equal(app.calls.saved, 2);
  assert.equal(app.calls.remote, 2);
  app.supplierStatementAction('supplier-statement-reopen', 'tameside');
  assert.equal(app.state.rec.supplierStatements.tameside.finalized, false);
  assert.equal(app.state.rec.supplierStatements.tameside.outstanding.t26, 'payment-in-transit');
  assert.equal(JSON.stringify(app.state.journals), originalBooks);
  assert.equal(app.calls.saved, 3);
});

test('the UI shows independent source documents, accessible selectors and missing posting links', () => {
  const app = runtime([]);
  const html = app.supplierStatementsHTML();
  assert.match(html, /CC-ST-0430/);
  assert.match(html, /name="match:cc-10452"/);
  assert.match(html, /aria-label="Ledger match for CC 10452"/);
  assert.match(html, /href="#invoice-t06"/);
  assert.match(html, /Check and finalize reconciliation/);
});
