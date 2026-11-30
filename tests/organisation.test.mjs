import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccountHandler } from '../netlify/server/accounts.ts';
import { createApp } from './app-harness.mjs';

function appWithOrganisation() {
  const app = createApp();
  assert.equal(app.run('Boolean(window.kestrelOrganisation)'), true, 'the actual shell must load the source pack');
  assert.equal(app.run('typeof organisationHTML'), 'function', 'the actual shell must load the workbench');
  app.run(`state = readProgress({ done: { t01: { n: 1, r: 0, h: 0 } }, day: 0 }, { name: 'Organisation QA' });`);
  return app;
}
function invoiceInput(invoice) {
  return { invoiceId: invoice.id, reference: invoice.reference, partyId: invoice.partyId, date: invoice.date,
    ...Object.fromEntries(invoice.lines.flatMap((line, index) => [
      ['line-' + index + '-nominal', line.nominalCode], ['line-' + index + '-tax', line.taxCode || (line.vatRate === 20 ? 'T1' : 'T0')],
      ...['net', 'vat', 'gross'].map(field => ['line-' + index + '-' + field, (line[field + 'Pence'] / 100).toFixed(2)]),
    ])) };
}
function postInvoice(app, invoice) {
  return app.json(`organisationPostInvoice(${JSON.stringify(invoice.id)}, ${JSON.stringify(invoiceInput(invoice))})`);
}
function setPlain(app, name, value) { app.run(`globalThis.${name} = ${JSON.stringify(value)};`); }
function click(app, dataset) {
  const button = { dataset, isConnected: true };
  app.fire('click', { target: { closest: selector => selector === '[data-act]' ? button : null } });
}

test('large organisation source pack has the promised scale and balanced opening books', () => {
  const app = appWithOrganisation();
  const data = app.json('organisationSource()');
  assert.equal(data.sites.length, 6);
  assert.equal(data.departments.length, 8);
  assert.equal(data.staff.length, 240);
  assert.equal(data.customers.length, 120);
  assert.equal(data.suppliers.length, 48);
  assert.equal(data.products.length, 96);
  assert.equal(data.invoices.length, 720);
  assert.equal(data.invoices.filter(item => item.baselinePosted).length, 576);
  assert.equal(data.invoices.filter(item => item.type === 'sales').length, 432);
  assert.equal(data.invoices.filter(item => item.type === 'purchase').length, 288);
  const stats = app.json('organisationStats()');
  assert.equal(stats.postedInvoices, 576);
  assert.equal(stats.pendingInvoices, 144);
  assert.equal(stats.ledger.balanced, true);
  assert.equal(stats.ledger.debitPence, stats.ledger.creditPence);
  for (const entry of stats.ledger.entries) {
    assert.equal(entry.lines.reduce((sum, line) => sum + line.drPence - line.crPence, 0), 0, entry.id);
  }
  const postedIds = new Set(data.invoices.filter(item => item.baselinePosted).map(item => item.id));
  const sales = data.invoices.filter(item => item.baselinePosted && item.type === 'sales');
  const purchases = data.invoices.filter(item => item.baselinePosted && item.type === 'purchase');
  const payments = data.payments.filter(item => item.baselinePosted && postedIds.has(item.invoiceId));
  assert.equal(stats.receivablesPence, sales.reduce((n, item) => n + item.grossPence, 0) - payments.filter(item => item.type === 'receipt').reduce((n, item) => n + item.pence, 0));
  assert.equal(stats.payablesPence, purchases.reduce((n, item) => n + item.grossPence, 0) - payments.filter(item => item.type === 'payment').reduce((n, item) => n + item.pence, 0));
  assert.equal(stats.outputVatPence, sales.reduce((n, item) => n + item.vatPence, 0));
  assert.equal(stats.inputVatPence, purchases.reduce((n, item) => n + item.vatPence, 0));
  assert.equal(stats.bankBalancePence, data.openingBankPence + payments.reduce((n, item) => n + (item.type === 'receipt' ? item.pence : -item.pence), 0));
});

test('source invoice form validates all evidence and posts once without changing the original company', () => {
  const app = appWithOrganisation();
  const invoice = app.json('organisationSource().invoices.find(item => !item.baselinePosted && item.type === "sales")');
  const original = app.json('({ done: state.done, journals: state.journals, campaign: state.campaign, day: state.day })');
  const start = app.json('organisationStats()');
  const valid = invoiceInput(invoice);
  for (const [field, wrong] of [['reference', 'WRONG-REFERENCE'], ['partyId', 'unknown-account'], ['date', '2026-01-01'], ['line-0-nominal', '9999'], ['line-0-tax', 'T0'], ['line-0-net', '0.01'], ['line-0-vat', '0.01'], ['line-0-gross', '0.01']]) {
    const input = { ...valid, [field]: wrong };
    assert.equal(app.json(`organisationPostInvoice(${JSON.stringify(invoice.id)}, ${JSON.stringify(input)})`).ok, false, field);
    assert.deepEqual(app.json('organisationProgress().posted'), {});
  }
  assert.equal(app.run('submitOrganisationInvoice({fields:' + JSON.stringify(valid) + '})'), true);
  const after = app.json('organisationStats()');
  assert.equal(after.postedInvoices, start.postedInvoices + 1);
  assert.equal(after.receivablesPence, start.receivablesPence + invoice.grossPence);
  assert.equal(after.outputVatPence, start.outputVatPence + invoice.vatPence);
  assert.equal(after.ledger.balanced, true);
  assert.deepEqual(app.json('({ done: state.done, journals: state.journals, campaign: state.campaign, day: state.day })'), original);
  assert.equal(postInvoice(app, invoice).ok, false, 'duplicate source posting must be blocked');
  assert.equal(app.run('organisationStats().postedInvoices'), after.postedInvoices);
});

test('payments require their invoice, allocate once, and bank matching verifies exact source evidence', () => {
  const app = appWithOrganisation();
  const payment = app.json('organisationSource().payments.find(item => !item.baselinePosted && !organisationSource().invoices.find(invoice => invoice.id === item.invoiceId).baselinePosted)');
  assert.ok(payment);
  const invoice = app.json('organisationSource().invoices.find(item => item.id === ' + JSON.stringify(payment.invoiceId) + ')');
  assert.equal(app.json('organisationPostPayment(' + JSON.stringify(payment.id) + ')').ok, false);
  assert.equal(postInvoice(app, invoice).ok, true);
  const before = app.json('organisationStats()');
  assert.equal(app.json('organisationPostPayment(' + JSON.stringify(payment.id) + ')').ok, true);
  const after = app.json('organisationStats()');
  const receipt = payment.type === 'receipt';
  assert.equal(after.bankBalancePence, before.bankBalancePence + (receipt ? payment.pence : -payment.pence));
  assert.equal(receipt ? after.receivablesPence : after.payablesPence, (receipt ? before.receivablesPence : before.payablesPence) - payment.pence);
  assert.equal(after.ledger.balanced, true);
  assert.equal(app.json('organisationPostPayment(' + JSON.stringify(payment.id) + ')').ok, false);
  const row = app.json('organisationBankRows().find(item => item.paymentId === ' + JSON.stringify(payment.id) + ')');
  const wrong = app.json('organisationSource().payments.find(item => item.id !== ' + JSON.stringify(payment.id) + ' && item.baselinePosted)');
  assert.equal(app.json('organisationMatchBank(' + JSON.stringify(row.id) + ',' + JSON.stringify(wrong.id) + ')').ok, false);
  assert.equal(app.json('organisationMatchBank(' + JSON.stringify(row.id) + ',' + JSON.stringify(payment.id) + ')').ok, true);
  assert.equal(app.json('organisationMatchBank(' + JSON.stringify(row.id) + ',' + JSON.stringify(payment.id) + ')').ok, false);
  const secondRow = app.json('organisationBankRows().find(item => item.id !== ' + JSON.stringify(row.id) + ')');
  assert.equal(app.json('organisationMatchBank(' + JSON.stringify(secondRow.id) + ',' + JSON.stringify(payment.id) + ')').ok, false, 'cash-book payment cannot be used twice');
  assert.equal(app.run('organisationStats().matchedBankRows'), 1);
});

test('compact organisation progress survives save and restore while forged or dependent IDs are discarded', () => {
  const app = appWithOrganisation();
  const invoice = app.json('organisationSource().invoices.find(item => !item.baselinePosted)');
  assert.equal(postInvoice(app, invoice).ok, true);
  app.run('state.rec.supplierStatements = { existingEvidence: { finalized: false } }; saveLocal();');
  const before = app.json('organisationProgress()');
  const storageSize = app.run('JSON.stringify(state.rec.organisation).length');
  assert.ok(storageSize < 500, 'the dataset must not be copied into saved progress');
  app.run('state.rec.organisation = {}; loadLocal();');
  assert.deepEqual(app.json('organisationProgress()'), before);
  assert.equal(app.run('organisationStats().postedInvoices'), 577);
  const unpostedPayment = app.json('organisationSource().payments.find(item => !item.baselinePosted && !organisationInvoicePosted(organisationSource().invoices.find(invoice => invoice.id === item.invoiceId), organisationProgress()))');
  const baseline = app.json('organisationSource().invoices.find(item => item.baselinePosted)');
  const forged = { posted: { [invoice.id]: true, [baseline.id]: true, inventedInvoice: true }, payments: { [unpostedPayment.id]: true, unknownPayment: true }, bankMatches: { inventedRow: unpostedPayment.id }, supplierChecks: { unknownStatement: true } };
  setPlain(app, 'forgedOrganisation', forged);
  assert.deepEqual(app.json('readOrganisation(forgedOrganisation)'), { posted: { [invoice.id]: true }, payments: {}, bankMatches: {}, supplierChecks: {} });
  assert.equal(app.run('organisationLedger(readOrganisation(forgedOrganisation)).balanced'), true);
});

test('supplier statement signoff requires all its source documents and records evidence without extra journals', () => {
  const app = appWithOrganisation();
  const statement = app.json('organisationSource().supplierStatements.find(item => !organisationSupplierCalc(item).ready)');
  assert.ok(statement);
  app.run('organisationAction("organisation-statement-check", {dataset:{id:' + JSON.stringify(statement.id) + '}});');
  assert.equal(app.run('organisationProgress().supplierChecks[' + JSON.stringify(statement.id) + '] === true'), false);
  const invoices = app.json('organisationSupplierCalc(organisationSource().supplierStatements.find(item => item.id === ' + JSON.stringify(statement.id) + ')).missingInvoices');
  for (const invoice of invoices) assert.equal(postInvoice(app, invoice).ok, true);
  const payments = app.json('organisationSupplierCalc(organisationSource().supplierStatements.find(item => item.id === ' + JSON.stringify(statement.id) + ')).missingPayments');
  for (const payment of payments) assert.equal(app.json('organisationPostPayment(' + JSON.stringify(payment.id) + ')').ok, true);
  const calc = app.json('organisationSupplierCalc(organisationSource().supplierStatements.find(item => item.id === ' + JSON.stringify(statement.id) + '))');
  assert.equal(calc.ready, true);
  assert.equal(calc.differencePence, 0);
  const entriesBefore = app.run('organisationLedger().entries.length'), originalCount = app.run('state.journals.length');
  app.run('organisationAction("organisation-statement-check", {dataset:{id:' + JSON.stringify(statement.id) + '}});');
  assert.equal(app.run('organisationProgress().supplierChecks[' + JSON.stringify(statement.id) + ']'), true);
  assert.equal(app.run('organisationLedger().entries.length'), entriesBefore);
  assert.equal(app.run('state.journals.length'), originalCount);
  app.run('saveLocal(); loadLocal();');
  assert.equal(app.run('organisationProgress().supplierChecks[' + JSON.stringify(statement.id) + ']'), true);
});

test('organisation screens paginate source records, filter directories and expose authored procedures', () => {
  const app = appWithOrganisation();
  app.run('organisationPane = "invoices";');
  const first = app.run('organisationHTML()');
  assert.ok(first.includes('1–25 of 720'));
  assert.equal((first.match(/data-act="organisation-invoice"/g) || []).length, 25);
  app.run('organisationAction("organisation-page", {dataset:{step:"1"}});');
  assert.ok(app.run('organisationHTML()').includes('26–50 of 720'));
  app.run('organisationAction("organisation-pane", {dataset:{pane:"directory"}}); organisationAction("organisation-directory", {dataset:{directory:"staff"}});');
  const staff = app.json('organisationSource().staff[0]');
  app.run('organisationChange({dataset:{f:"organisation-search"},value:' + JSON.stringify(staff.name) + '});');
  assert.ok(app.run('organisationHTML()').includes(staff.name));
  app.run('organisationAction("organisation-clear", {dataset:{}}); organisationAction("organisation-pane", {dataset:{pane:"resources"}});');
  const resource = app.json('organisationSource().resources[0]');
  assert.ok(app.run('organisationHTML()').includes(resource.title));
  assert.ok(app.run('organisationHTML()').includes('Finance resource library'));
  assert.ok(app.run('organisationHTML()').includes('Separate practice books.'));
});

test('the actual shell routes the organisation, forms, search and locked mutation actions', () => {
  const app = appWithOrganisation();
  app.run(`location.hash = '#organisation'; route();
    let organisationMutationCalls = 0; const originalOrganisationChange = changeProgress;
    changeProgress = callback => { organisationMutationCalls++; return originalOrganisationChange(callback); };`);
  assert.equal(app.run('view'), 'organisation');
  assert.equal(app.run('moduleOf(view).id'), 'organisation');
  assert.equal(app.run('MODULES[0].id'), 'organisation');
  assert.equal(app.run("progressForms.get('organisation-invoice-form') === submitOrganisationInvoice"), true);
  assert.ok(app.elements.get('main').innerHTML.includes('Large organisation scenario'));
  click(app, { act: 'organisation-pane', pane: 'invoices' });
  assert.equal(app.run('organisationPane'), 'invoices');
  assert.equal(app.run('organisationMutationCalls'), 0, 'navigation must not start a progress write');
  const invoice = app.json('organisationSource().invoices.find(item => !item.baselinePosted)');
  let prevented = false;
  app.fire('submit', { target: { id: 'organisation-invoice-form', fields: invoiceInput(invoice), isConnected: true }, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(app.run('organisationStats().postedInvoices'), 577);
  assert.equal(app.run('organisationMutationCalls'), 1);
  const payment = app.json('organisationSource().payments.find(item => !item.baselinePosted && organisationInvoicePosted(organisationSource().invoices.find(invoice => invoice.id === item.invoiceId), organisationProgress()))');
  click(app, { act: 'organisation-payment', id: payment.id });
  assert.equal(app.run('organisationMutationCalls'), 2);
  const row = app.json('organisationBankRows().find(item => item.paymentId === ' + JSON.stringify(payment.id) + ')');
  app.run('document.getElementById(' + JSON.stringify('org-bank-' + row.id) + ').value = ' + JSON.stringify(payment.id) + ';');
  click(app, { act: 'organisation-bank-match', id: row.id });
  assert.equal(app.run('organisationMutationCalls'), 3);
  assert.equal(app.json('organisationProgress().bankMatches')[row.id], payment.id);
  const filter = { dataset: { f: 'organisation-type' }, value: 'purchase', isConnected: true };
  app.fire('change', { target: filter });
  assert.equal(app.run('organisationType'), 'purchase');
  app.fire('keydown', { key: 'Enter', target: { dataset: { f: 'organisation-search' }, value: 'supplier' }, preventDefault() {} });
  assert.equal(app.run('organisationSearch'), 'supplier');
  assert.equal(app.run('organisationMutationCalls'), 3, 'filters must not alter progress');
});

test('April bank and supplier reconciliation actions preserve restored organisation evidence', () => {
  const app = appWithOrganisation();
  const invoice = app.json('organisationSource().invoices.find(item => !item.baselinePosted)');
  assert.equal(postInvoice(app, invoice).ok, true);
  app.run(`const restoredCompany = JSON.parse(JSON.stringify(state));
    restoredCompany.done = Object.fromEntries(TASKS.filter(task => task.date <= APRIL_END).map(task => [task.id, { n: 1, r: 0, h: 0 }]));
    restoredCompany.day = DAYS.indexOf(APRIL_END);
    state = readProgress(restoredCompany, state.me);`);
  const organisation = app.json('organisationProgress()');
  app.run(`const originalBankMatches = Object.fromEntries(BANK_STATEMENT.map(row => [row[4], recCalc().lines.find(line => bankMatch(row, line)).id]));
    updateRec(originalBankMatches, true); updateRec(originalBankMatches, false); updateRec(originalBankMatches, true);`);
  assert.equal(app.run('recCalc().done'), true);
  assert.deepEqual(app.json('organisationProgress()'), organisation);
  app.run(`view = 'supplier-statements'; submitSupplierStatement({ dataset: { statement: 'calder' }, fields: {
    'match:cc-10452': 't06', 'match:cc-10611': 't19', 'match:cc-payment': 't24' } });`);
  assert.equal(app.run('supplierStatementCalc("calder").done'), true);
  assert.deepEqual(app.json('organisationProgress()'), organisation);
  click(app, { act: 'supplier-statement-reopen', id: 'calder' });
  assert.equal(app.run('supplierStatementCalc("calder").done'), false);
  assert.deepEqual(app.json('organisationProgress()'), organisation);
  app.run('saveLocal(); loadLocal();');
  assert.deepEqual(app.json('organisationProgress()'), organisation);
  assert.equal(app.run('recCalc().done'), true);
});

test('finishing the source packet agrees every supplier and bank control and passes the real account payload validator', async () => {
  const app = appWithOrganisation();
  const original = app.json('({ done: state.done, journals: state.journals, campaign: state.campaign })');
  for (const invoice of app.json('organisationSource().invoices.filter(item => !item.baselinePosted)')) assert.equal(postInvoice(app, invoice).ok, true);
  for (const payment of app.json('organisationSource().payments.filter(item => !item.baselinePosted)')) {
    assert.equal(app.json('organisationPostPayment(' + JSON.stringify(payment.id) + ')').ok, true);
  }
  app.run(`const completeOrganisation = organisationProgress();
    completeOrganisation.bankMatches = Object.fromEntries(organisationBankRows().map(row => [row.id, row.paymentId]));
    completeOrganisation.supplierChecks = Object.fromEntries(organisationSource().supplierStatements.map(statement => [statement.id, true]));
    organisationStore(completeOrganisation);`);
  const stats = app.json('organisationStats()');
  assert.equal(stats.postedInvoices, 720);
  assert.equal(stats.postedPayments, 576);
  assert.equal(stats.matchedBankRows, 576);
  assert.equal(stats.bankBalancePence, app.run('organisationSource().closingBankPence'));
  assert.equal(stats.ledger.balanced, true);
  assert.equal(app.run('Object.keys(organisationProgress().supplierChecks).length'), 48);
  assert.equal(app.run('organisationSource().supplierStatements.every(statement => organisationSupplierCalc(statement).ready)'), true);
  assert.deepEqual(app.json('({ done: state.done, journals: state.journals, campaign: state.campaign })'), original);
  assert.ok(app.run('JSON.stringify(state.rec.organisation).length') < 60000);
  app.run('saveLocal(); loadLocal();');
  assert.equal(app.run('organisationStats().bankBalancePence'), stats.bankBalancePence);
  assert.equal(app.run('organisationStats().matchedBankRows'), 576);
  const progress = app.json('savedWork()');
  const workspace = { workspaceId: '4b09e4f9-cfa9-46d1-ab60-981911e167b9', firstName: 'Organisation QA', version: 0, progress: null };
  let capturedProgress;
  const database = {
    select() { return { from() { return this; }, innerJoin() { return this; }, where() { return this; }, limit() { return Promise.resolve([workspace]); } }; },
    update() { return { set(value) { capturedProgress = value.progress; return this; }, where() { return this; }, returning() { return Promise.resolve([{ version: 1 }]); } }; },
    insert() { throw new Error('No account creation expected in payload validation'); },
    delete() { throw new Error('No session changes expected in payload validation'); },
  };
  const handler = createAccountHandler(database);
  const payload = { workspaceId: workspace.workspaceId, version: 0, progress };
  const body = JSON.stringify(payload);
  assert.ok(Buffer.byteLength(body) < 512 * 1024);
  const request = new Request('https://organisation-qa.example.invalid/api/workspace', { method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: '__Host-kestrel_session=' + 'a'.repeat(43) }, body });
  const response = await handler(request, '/api/workspace', '192.0.2.1');
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(capturedProgress, progress, 'the actual backend validator accepts the full nested progress, including its depth and ID maps');
  assert.deepEqual(await response.json(), { version: 1 });
});
