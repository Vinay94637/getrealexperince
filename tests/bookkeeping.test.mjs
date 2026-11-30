import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from './app-harness.mjs';

function april(app) {
  app.run(`state = readProgress({ done: Object.fromEntries(TASKS.filter(t => t.date <= APRIL_END).map(t => [t.id, { n: 1, r: 0, h: 0 }])), day: DAYS.indexOf(APRIL_END) }, { name: 'QA learner' });`);
}

test('April bank matching and outstanding cheques preserve supplier reconciliation evidence', () => {
  const app = createApp(); april(app);
  app.run(`state.rec.supplierStatements = { calder: { matches: {}, outstanding: {}, finalized: false } };
    const bankMatches = Object.fromEntries(BANK_STATEMENT.map(row => [row[4], recCalc().lines.find(line => bankMatch(row, line)).id]));
    updateRec(bankMatches, true);`);
  const bank = app.json('recCalc()');
  assert.equal(bank.done, true);
  assert.equal(bank.diff, 0);
  assert.deepEqual(bank.lines.filter(line => line.status === 'unmatched').map(line => line.task).sort(), ['t26', 't27']);
  assert.equal(app.json('state.rec.supplierStatements.calder.finalized'), false);
  const count = app.run('state.journals.length');
  app.run('updateRec(recCalc().matches, false); updateRec(recCalc().matches, true);');
  assert.equal(app.run('state.journals.length'), count, 'matching/finalizing must never post a second payment');
  assert.equal(app.json('state.rec.supplierStatements.calder.finalized'), false);
});

test('existing completed bank reconciliation survives restore without supplier data', () => {
  const app = createApp(); april(app);
  app.run(`state.rec = { matches: Object.fromEntries(BANK_STATEMENT.map(row => [row[4], recCalc().lines.find(line => bankMatch(row, line)).id])), finalized: true };
    const oldBackup = JSON.parse(JSON.stringify(state)); state = readProgress(oldBackup, state.me);`);
  assert.equal(app.run('recCalc().done'), true);
  assert.deepEqual(app.json('state.rec.supplierStatements'), {});
});

test('bookkeeping routes and submission handlers are integrated with the actual app shell', () => {
  const app = createApp(); april(app);
  for (const [hash, view, module] of [
    ['bookkeeping', 'bookkeeping', 'tasks'], ['sales-invoices', 'sales-invoices', 'customers'],
    ['purchase-invoices', 'purchase-invoices', 'suppliers'], ['supplier-statements', 'supplier-statements', 'suppliers'],
    ['invoice-t10', 'invoice-entry', 'customers'], ['invoice-t06', 'invoice-entry', 'suppliers'],
  ]) {
    app.run(`location.hash = '#${hash}'; route();`);
    assert.equal(app.run('view'), view);
    assert.equal(app.run('moduleOf(view).id'), module);
    assert.ok(app.elements.get('main').innerHTML.includes('<h1>'));
  }
  assert.equal(app.run("progressForms.get('invoice-entry-form') === submitInvoice"), true);
  assert.equal(app.run("progressForms.get('supplier-statement-form') === submitSupplierStatement"), true);
  assert.equal(app.run("progressActions.has('supplier-statement-reopen')"), true);
});

test('bank screen distinguishes missing postings from timing differences', () => {
  const app = createApp(); april(app);
  app.run("state.journals = state.journals.filter(j => j.id !== 'm01'); delete state.done.m01;");
  const html = app.run('reconcileHTML()');
  assert.ok(html.includes('Missing from your cash book'));
  assert.ok(html.includes('Unpresented cheque at 30 April'));
  assert.equal(app.run('recCalc().ready'), false);
});
