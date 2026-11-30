/* July's larger practice organisation has separate books inside the learner's workspace. */
let organisationPane = 'overview';
let organisationDirectory = 'customers';
let organisationSearch = '';
let organisationSite = '';
let organisationDepartment = '';
let organisationType = '';
let organisationStatus = '';
let organisationPage = 0;
let organisationInvoiceId = '';
let organisationStatementId = '';
let organisationInvoiceDraft = {};
let organisationMessage = '';
let organisationErrors = [];
const organisationPageSize = 25;

function organisationSource() {
  return window.kestrelOrganisation;
}
function organisationBankRows() {
  const data = organisationSource();
  return data.bankStatement || data.bankStatements || [];
}
function organisationPaymentDirection(payment) {
  return payment.direction || (payment.type === 'receipt' ? 'in' : 'out');
}
function organisationPaymentPence(payment) {
  return payment.pence ?? payment.amountPence;
}
function organisationBankPence(row) {
  return row.amountPence ?? (row.moneyInPence || row.moneyOutPence || 0);
}
function organisationBankDirection(row) {
  return row.direction || (row.moneyInPence ? 'in' : 'out');
}
function organisationInvoicePosted(invoice, saved) {
  return Boolean(invoice && (invoice.baselinePosted || saved.posted[invoice.id]));
}
function organisationPaymentPosted(payment, saved) {
  const invoice = organisationSource().invoices.find(item => item.id === payment?.invoiceId);
  return Boolean(payment && organisationInvoicePosted(invoice, saved) && (payment.baselinePosted || saved.payments[payment.id]));
}
function organisationBankCompatible(row, payment) {
  return Boolean(row && payment && row.paymentId === payment.id &&
    organisationBankPence(row) === organisationPaymentPence(payment) &&
    organisationBankDirection(row) === organisationPaymentDirection(payment) && row.date === payment.date);
}

function readOrganisation(saved) {
  const source = organisationSource();
  const input = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const result = { posted: {}, payments: {}, bankMatches: {}, supplierChecks: {} };
  if (!source) return result;
  const invoices = new Map(source.invoices.map(item => [item.id, item]));
  const payments = new Map(source.payments.map(item => [item.id, item]));
  for (const invoice of source.invoices) {
    if (!invoice.baselinePosted && Object.hasOwn(input.posted || {}, invoice.id) && input.posted[invoice.id] === true) result.posted[invoice.id] = true;
  }
  for (const payment of source.payments) {
    if (!payment.baselinePosted && Object.hasOwn(input.payments || {}, payment.id) && input.payments[payment.id] === true &&
      organisationInvoicePosted(invoices.get(payment.invoiceId), result)) result.payments[payment.id] = true;
  }
  const used = new Set();
  for (const row of organisationBankRows()) {
    const id = Object.hasOwn(input.bankMatches || {}, row.id) ? input.bankMatches[row.id] : null;
    const payment = payments.get(id);
    if (!used.has(id) && organisationBankCompatible(row, payment) && organisationPaymentPosted(payment, result)) {
      result.bankMatches[row.id] = id;
      used.add(id);
    }
  }
  for (const statement of source.supplierStatements || []) {
    if (input.supplierChecks?.[statement.id] === true && organisationSupplierCalc(statement, result).ready) result.supplierChecks[statement.id] = true;
  }
  return result;
}
function organisationProgress() {
  return readOrganisation(state.rec?.organisation);
}
function organisationStore(saved) {
  state.rec = { ...state.rec, organisation: readOrganisation(saved) };
  saveLocal();
  pushRemote();
}

function organisationLedger(saved = organisationProgress()) {
  const source = organisationSource();
  const entries = [];
  const line = (code, drPence, crPence, partyId = null) => ({ code, drPence, crPence, partyId });
  if (source.openingBankPence) entries.push({ id: 'organisation-opening-bank', sourceType: 'opening', reference: 'Opening practice bank balance', date: '2026-07-01',
    lines: [line('1200', source.openingBankPence, 0), line('3000', 0, source.openingBankPence)] });
  for (const invoice of source.invoices) {
    if (!organisationInvoicePosted(invoice, saved)) continue;
    const sales = invoice.type === 'sales';
    const lines = [line(sales ? '1100' : '2100', sales ? invoice.grossPence : 0, sales ? 0 : invoice.grossPence, invoice.partyId)];
    for (const item of invoice.lines) lines.push(line(item.nominalCode, sales ? 0 : item.netPence, sales ? item.netPence : 0));
    if (invoice.vatPence) lines.push(line(sales ? '2200' : '2201', sales ? 0 : invoice.vatPence, sales ? invoice.vatPence : 0));
    entries.push({ id: invoice.id, sourceType: 'invoice', reference: invoice.reference, date: invoice.date, siteId: invoice.siteId, lines });
  }
  for (const payment of source.payments) {
    if (!organisationPaymentPosted(payment, saved)) continue;
    const receipt = organisationPaymentDirection(payment) === 'in', pence = organisationPaymentPence(payment);
    entries.push({ id: payment.id, sourceType: 'payment', reference: payment.reference, date: payment.date, siteId: payment.siteId,
      lines: receipt ? [line('1200', pence, 0), line('1100', 0, pence, payment.partyId)] : [line('2100', pence, 0, payment.partyId), line('1200', 0, pence)] });
  }
  const balances = {}, parties = {};
  let debitPence = 0, creditPence = 0;
  for (const entry of entries) {
    for (const item of entry.lines) {
      debitPence += item.drPence; creditPence += item.crPence;
      balances[item.code] = (balances[item.code] || 0) + item.drPence - item.crPence;
      if (item.partyId) parties[item.partyId] = (parties[item.partyId] || 0) + item.drPence - item.crPence;
    }
  }
  return { entries, balances, parties, debitPence, creditPence, balanced: debitPence === creditPence && entries.every(entry =>
    entry.lines.reduce((n, item) => n + item.drPence - item.crPence, 0) === 0) };
}
function organisationStats(saved = organisationProgress()) {
  const source = organisationSource(), ledger = organisationLedger(saved);
  const posted = source.invoices.filter(item => organisationInvoicePosted(item, saved));
  return { invoiceCount: source.invoices.length, postedInvoices: posted.length, pendingInvoices: source.invoices.length - posted.length,
    postedPayments: source.payments.filter(item => organisationPaymentPosted(item, saved)).length, paymentCount: source.payments.length,
    bankRows: organisationBankRows().length, matchedBankRows: Object.keys(saved.bankMatches).length,
    customerCount: source.customers.length, supplierCount: source.suppliers.length, productCount: source.products.length, staffCount: source.staff.length,
    receivablesPence: ledger.balances['1100'] || 0, payablesPence: -(ledger.balances['2100'] || 0),
    outputVatPence: -(ledger.balances['2200'] || 0), inputVatPence: ledger.balances['2201'] || 0,
    bankBalancePence: ledger.balances['1200'] || 0, bankMovementPence: (ledger.balances['1200'] || 0) - (source.openingBankPence || 0), ledger,
    salesNetPence: posted.filter(item => item.type === 'sales').reduce((n, item) => n + item.netPence, 0),
    purchasesNetPence: posted.filter(item => item.type === 'purchase').reduce((n, item) => n + item.netPence, 0) };
}
function organisationSupplierCalc(statement, saved = organisationProgress()) {
  const source = organisationSource();
  const invoices = source.invoices.filter(item => item.type === 'purchase' && item.partyId === statement.supplierId && item.date <= statement.date);
  const payments = source.payments.filter(item => item.partyId === statement.supplierId && item.date <= statement.date && organisationPaymentDirection(item) === 'out');
  const missingInvoices = invoices.filter(item => !organisationInvoicePosted(item, saved));
  const missingPayments = payments.filter(item => !organisationPaymentPosted(item, saved));
  const booksPence = (statement.openingBalancePence || 0) + invoices.filter(item => organisationInvoicePosted(item, saved)).reduce((n, item) => n + item.grossPence, 0) -
    payments.filter(item => organisationPaymentPosted(item, saved)).reduce((n, item) => n + organisationPaymentPence(item), 0);
  const differencePence = booksPence - statement.closingBalancePence;
  return { invoices, payments, missingInvoices, missingPayments, booksPence, differencePence,
    ready: !missingInvoices.length && !missingPayments.length && differencePence === 0, checked: Boolean(saved.supplierChecks[statement.id]) };
}

function organisationValidateInvoice(invoice, input) {
  const errors = [];
  if (!invoice) return ['Choose a source invoice.'];
  if (String(input.reference || '').trim() !== invoice.reference) errors.push('The invoice reference must agree with the source document.');
  if (input.partyId !== invoice.partyId) errors.push('Select the customer or supplier named on the source invoice.');
  if (input.date !== invoice.date) errors.push('Use the invoice date shown on the source document.');
  invoice.lines.forEach((line, index) => {
    const prefix = 'line-' + index + '-';
    if (input[prefix + 'nominal'] !== line.nominalCode) errors.push('Line ' + (index + 1) + ': select the correct nominal account.');
    if (input[prefix + 'tax'] !== (line.taxCode || (line.vatRate === 20 ? 'T1' : 'T0'))) errors.push('Line ' + (index + 1) + ': the tax code must agree with the source VAT rate.');
    for (const field of ['net', 'vat', 'gross']) {
      if (parsePence(input[prefix + field]) !== line[field + 'Pence']) errors.push('Line ' + (index + 1) + ': check the ' + field.toUpperCase() + ' amount.');
    }
  });
  return errors;
}
function organisationPostInvoice(id, input) {
  const invoice = organisationSource().invoices.find(item => item.id === id), saved = organisationProgress();
  if (!invoice) return { ok: false, errors: ['Choose a source invoice.'] };
  if (organisationInvoicePosted(invoice, saved)) return { ok: false, errors: ['This source invoice is already posted. It cannot be posted twice.'] };
  const errors = organisationValidateInvoice(invoice, input);
  if (errors.length) return { ok: false, errors };
  saved.posted[id] = true;
  organisationStore(saved);
  return { ok: true, errors: [] };
}
function submitOrganisationInvoice(form) {
  const fields = Object.fromEntries(new FormData(form));
  organisationInvoiceDraft = fields;
  const result = organisationPostInvoice(fields.invoiceId, fields);
  organisationErrors = result.errors;
  organisationMessage = result.ok ? 'Invoice posted once. The organisation receivables, payables and VAT controls are updated.' : '';
  if (result.ok) organisationInvoiceDraft = {};
  render();
  return result.ok;
}
function organisationPostPayment(id) {
  const payment = organisationSource().payments.find(item => item.id === id), saved = organisationProgress();
  if (!payment) return { ok: false, error: 'Choose a source payment.' };
  if (!organisationInvoicePosted(organisationSource().invoices.find(item => item.id === payment.invoiceId), saved)) return { ok: false, error: 'Post the linked invoice before recording its payment.' };
  if (organisationPaymentPosted(payment, saved)) return { ok: false, error: 'This payment is already in the organisation cash book.' };
  saved.payments[id] = true;
  organisationStore(saved);
  return { ok: true };
}
function organisationMatchBank(rowId, paymentId) {
  const saved = organisationProgress();
  const row = organisationBankRows().find(item => item.id === rowId), payment = organisationSource().payments.find(item => item.id === paymentId);
  if (saved.bankMatches[rowId]) return { ok: false, error: 'This statement line is already matched.' };
  if (Object.values(saved.bankMatches).includes(paymentId)) return { ok: false, error: 'This cash-book payment is already used by another bank match.' };
  if (!organisationBankCompatible(row, payment)) return { ok: false, error: 'Match the same payment reference, amount, direction and date as the statement line.' };
  if (!organisationPaymentPosted(payment, saved)) return { ok: false, error: 'Record this payment in the organisation cash book before matching it.' };
  saved.bankMatches[rowId] = paymentId;
  organisationStore(saved);
  return { ok: true };
}

function organisationName(collection, id) {
  return organisationSource()[collection]?.find(item => item.id === id)?.name || id || '—';
}
function organisationParty(invoice) {
  return (invoice.type === 'sales' ? organisationSource().customers : organisationSource().suppliers).find(item => item.id === invoice.partyId);
}
function organisationMoney(pence) { return gbp(pence / 100); }
function organisationDate(date) { return shortDate(date); }
function organisationButton(label, action, attrs = '', primary = false) {
  return `<button type="button" class="btn${primary ? ' primary' : ' small'}" data-act="organisation-${action}" ${attrs}>${esc(label)}</button>`;
}
function organisationInvoiceLink(invoice) {
  return organisationButton(invoice.reference, 'invoice', `data-id="${esc(invoice.id)}"`);
}
function organisationPagination(total) {
  const pages = Math.max(1, Math.ceil(total / organisationPageSize));
  organisationPage = Math.min(organisationPage, pages - 1);
  return `<div class="actions"><span class="quiet">${total ? organisationPage * organisationPageSize + 1 : 0}–${Math.min((organisationPage + 1) * organisationPageSize, total)} of ${total}</span>
    ${organisationButton('Previous', 'page', `data-step="-1"${organisationPage ? '' : ' disabled'}`)}
    <span>Page ${organisationPage + 1} of ${pages}</span>${organisationButton('Next', 'page', `data-step="1"${organisationPage < pages - 1 ? '' : ' disabled'}`)}</div>`;
}
function organisationPageItems(items) {
  organisationPage = Math.min(organisationPage, Math.max(0, Math.ceil(items.length / organisationPageSize) - 1));
  return items.slice(organisationPage * organisationPageSize, (organisationPage + 1) * organisationPageSize);
}
function organisationSearchMatches(values) {
  return !organisationSearch.trim() || values.filter(value => value != null).join(' ').toLowerCase().includes(organisationSearch.trim().toLowerCase());
}
function organisationFiltersHTML({ type = false, status = false, department = false, site = true, statusLabels = ['Ready to post', 'Posted'] } = {}) {
  const options = (items, selected) => items.map(item => `<option value="${esc(item.id)}"${selected === item.id ? ' selected' : ''}>${esc(item.name)}</option>`).join('');
  return `<div class="sheet"><div class="allocation-fields">
    <label>Search <input data-f="organisation-search" value="${esc(organisationSearch)}" placeholder="Reference, name, code or description"></label>
    ${site ? `<label>Site <select data-f="organisation-site"><option value="">All sites</option>${options(organisationSource().sites, organisationSite)}</select></label>` : ''}
    ${department ? `<label>Department <select data-f="organisation-department"><option value="">All departments</option>${options(organisationSource().departments, organisationDepartment)}</select></label>` : ''}
    ${type ? `<label>Invoice type <select data-f="organisation-type"><option value="">Sales and purchases</option><option value="sales"${organisationType === 'sales' ? ' selected' : ''}>Sales invoices</option><option value="purchase"${organisationType === 'purchase' ? ' selected' : ''}>Purchase invoices</option></select></label>` : ''}
    ${status ? `<label>Status <select data-f="organisation-status"><option value="">All statuses</option><option value="pending"${organisationStatus === 'pending' ? ' selected' : ''}>${esc(statusLabels[0])}</option><option value="posted"${organisationStatus === 'posted' ? ' selected' : ''}>${esc(statusLabels[1])}</option></select></label>` : ''}
    </div><p class="quiet">Apply search by pressing Enter or leaving the field. ${organisationButton('Clear filters', 'clear')}</p></div>`;
}

function organisationOverviewHTML(saved) {
  const data = organisationSource(), totals = organisationStats(saved);
  const kpis = [
    ['Customer receivables', organisationMoney(totals.receivablesPence)], ['Supplier payables', organisationMoney(totals.payablesPence)],
    ['Output VAT', organisationMoney(totals.outputVatPence)], ['Input VAT', organisationMoney(totals.inputVatPence)],
    ['Practice bank balance', organisationMoney(totals.bankBalancePence)], ['Invoices awaiting entry', String(totals.pendingInvoices)],
  ];
  return `<div class="grid2">${kpis.map(([name, value]) => `<section class="sheet"><span class="quiet">${name}</span><h2>${esc(value)}</h2></section>`).join('')}</div>
    <section class="sheet prose"><h2>A business with a working backlog</h2><p>${data.sites.length} sites, ${data.departments.length} departments and ${data.staff.length} staff support ${data.customers.length} customers, ${data.suppliers.length} suppliers and ${data.products.length} products.</p>
      <p>${totals.postedInvoices} of ${totals.invoiceCount} source invoices are posted, including ${data.invoices.filter(item => item.baselinePosted).length} brought-forward practice postings. ${totals.postedPayments} of ${totals.paymentCount} source receipts and payments are in the cash book. You have matched ${totals.matchedBankRows} of ${totals.bankRows} bank statement lines.</p>
      <p>Enter the remaining source invoices, record their receipts or payments, then match the independent bank and supplier statements. Figures above are calculated from these organisation books.</p>
      <div class="actions">${organisationButton('Open invoice queue', 'pane', 'data-pane="invoices"', true)}${organisationButton('Find a customer or supplier', 'pane', 'data-pane="directory"')}${organisationButton('Read the procedures', 'pane', 'data-pane="resources"')}</div></section>
    <section class="sheet"><h2>Control account check</h2><div class="totals"><span>Debits <b>${organisationMoney(totals.ledger.debitPence)}</b></span><span>Credits <b>${organisationMoney(totals.ledger.creditPence)}</b></span><span>${totals.ledger.balanced ? 'Books balance' : 'Books do not balance'}</span></div>
      <div class="scroll"><table><thead><tr><th>Nominal account</th><th>Debit balance</th><th>Credit balance</th></tr></thead><tbody>${(data.nominals || []).filter(item => totals.ledger.balances[item.code]).map(item => {
        const pence = totals.ledger.balances[item.code];
        return `<tr><td>${esc(item.code)} · ${esc(item.name)}</td><td>${pence > 0 ? organisationMoney(pence) : '—'}</td><td>${pence < 0 ? organisationMoney(-pence) : '—'}</td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="quiet">The practice bank begins at ${organisationMoney(data.openingBankPence || 0)}. The current balance includes recorded source receipts and payments. Opening bank funds are balanced by practice capital. These books are separate from the guided April company and the May–June journey.</p></section>`;
}

function organisationDirectoryHTML(saved) {
  const data = organisationSource(), type = organisationDirectory, totals = organisationStats(saved);
  const collection = data[type] || [];
  const rows = collection.filter(item => (type === 'products' || !organisationSite || item.siteId === organisationSite) &&
    (type === 'products' || !organisationDepartment || item.departmentId === organisationDepartment) &&
    organisationSearchMatches([item.name, item.code, item.sku, item.email, item.role, item.contact, item.address, organisationName('sites', item.siteId), organisationName('departments', item.departmentId)]));
  const headings = type === 'products' ? ['SKU / product', 'Supplier', 'Purchase price', 'Sale price', 'VAT / stock'] : type === 'staff' ?
    ['Colleague', 'Role', 'Site', 'Department', 'Contact'] : ['Account / name', 'Contact', 'Site / department', 'Terms', type === 'customers' ? 'Receivable' : 'Payable'];
  const content = organisationPageItems(rows).map(item => {
    if (type === 'products') return `<tr><td><span class="code">${esc(item.sku)}</span><br>${esc(item.name)}</td><td>${esc(organisationName('suppliers', item.supplierId))}</td><td>${organisationMoney(item.unitCostPence)}</td><td>${organisationMoney(item.unitPricePence)}</td><td>${item.vatRate}%${item.stock == null ? '' : ' · ' + esc(item.stock) + ' in stock'}</td></tr>`;
    if (type === 'staff') return `<tr><td>${esc(item.name)}</td><td>${esc(item.role)}</td><td>${esc(organisationName('sites', item.siteId))}</td><td>${esc(organisationName('departments', item.departmentId))}</td><td>${esc(item.email || '')}</td></tr>`;
    const balance = (totals.ledger.parties[item.id] || 0) * (type === 'suppliers' ? -1 : 1);
    return `<tr><td><span class="code">${esc(item.code)}</span><br>${organisationButton(item.name, 'party', `data-id="${esc(item.id)}" data-type="${type === 'customers' ? 'sales' : 'purchase'}"`)}</td><td>${esc(item.contact || '')}<br>${esc(item.email || '')}<br>${esc(item.phone || '')}</td><td>${esc(organisationName('sites', item.siteId))}<br>${esc(organisationName('departments', item.departmentId))}</td><td>${item.termsDays} days</td><td>${organisationMoney(balance)}</td></tr>`;
  }).join('');
  return `<section class="sheet"><h2>Organisation directory</h2><div class="actions">${[['customers', 'Customers'], ['suppliers', 'Suppliers'], ['products', 'Products'], ['staff', 'Staff']].map(([id, name]) => organisationButton(name, 'directory', `data-directory="${id}"`, type === id)).join('')}</div></section>` +
    organisationFiltersHTML({ department: type !== 'products', site: type !== 'products' }) + `<section class="sheet"><h2>${esc(type[0].toUpperCase() + type.slice(1))}</h2><div class="scroll"><table><thead><tr>${headings.map(name => `<th>${esc(name)}</th>`).join('')}</tr></thead><tbody>${content || '<tr><td colspan="5">No directory records match these filters.</td></tr>'}</tbody></table></div>${organisationPagination(rows.length)}</section>`;
}

function organisationInvoiceFormHTML(invoice, saved) {
  const party = organisationParty(invoice), posted = organisationInvoicePosted(invoice, saved), draft = organisationInvoiceDraft;
  const value = key => esc(draft[key] || '');
  const sourceLines = invoice.lines.map(line => `<tr><td>${esc(line.description)}<br><span class="quiet">${esc(line.productId || '')}</span></td><td>${line.quantity}</td><td>${organisationMoney(line.unitPence)}</td><td>${organisationMoney(line.netPence)}</td><td>${line.vatRate}% · ${organisationMoney(line.vatPence)}</td><td>${organisationMoney(line.grossPence)}</td></tr>`).join('');
  const nominals = organisationSource().nominals || [];
  const options = (items, selected, getValue, getLabel) => items.map(item => `<option value="${esc(getValue(item))}"${getValue(item) === selected ? ' selected' : ''}>${esc(getLabel(item))}</option>`).join('');
  const parties = invoice.type === 'sales' ? organisationSource().customers : organisationSource().suppliers;
  const fields = posted ? `<div class="fb good" role="status">${invoice.baselinePosted ? 'This invoice is included in the opening practice postings.' : 'Posted to your organisation books.'} Duplicate entry is blocked.</div>` :
    `<form id="organisation-invoice-form"><input type="hidden" name="invoiceId" value="${esc(invoice.id)}"><h2>Enter this ${invoice.type === 'sales' ? 'sales' : 'purchase'} invoice</h2>
      <div class="allocation-fields"><label>Reference <input name="reference" value="${value('reference')}" maxlength="80" required></label>
        <label>${invoice.type === 'sales' ? 'Customer' : 'Supplier'} <select name="partyId" required><option value="">Choose an account</option>${options(parties, draft.partyId, item => item.id, item => item.code + ' · ' + item.name)}</select></label>
        <label>Invoice date <input type="date" name="date" value="${value('date')}" required></label></div>
      ${invoice.lines.map((line, index) => `<fieldset style="margin:16px 0;padding:12px;border:1px solid var(--rule)"><legend>Line ${index + 1}: ${esc(line.description)}</legend><div class="allocation-fields">
        <label>Nominal account <select name="line-${index}-nominal" required><option value="">Choose an account</option>${options(nominals, draft['line-' + index + '-nominal'], item => item.code, item => item.code + ' · ' + item.name)}</select></label>
        <label>Tax code <select name="line-${index}-tax" required><option value="">Choose a tax code</option><option value="T1"${draft['line-' + index + '-tax'] === 'T1' ? ' selected' : ''}>T1 · standard 20%</option><option value="T0"${draft['line-' + index + '-tax'] === 'T0' ? ' selected' : ''}>T0 · zero rated</option></select></label>
        ${['net', 'vat', 'gross'].map(field => `<label>${field.toUpperCase()} £ <input name="line-${index}-${field}" inputmode="decimal" value="${value('line-' + index + '-' + field)}" required></label>`).join('')}</div></fieldset>`).join('')}
      <button class="btn primary" type="submit">Post organisation invoice</button><p class="quiet">Check the source reference, account, date, nominal and tax amounts. A successful posting updates only this organisation’s books.</p></form>`;
  const payments = organisationSource().payments.filter(item => item.invoiceId === invoice.id);
  return `<section class="sheet prose"><div class="actions">${organisationButton('Back to invoice queue', 'invoice-back')}</div><h2>Source ${invoice.type === 'sales' ? 'sales invoice' : 'supplier invoice'} ${esc(invoice.reference)}</h2>
      <p><b>${esc(party?.name || invoice.partyId)}</b><br>${esc(party?.address || '')}</p><p>Invoice date ${organisationDate(invoice.date)} · Due ${organisationDate(invoice.dueDate)} · ${esc(organisationName('sites', invoice.siteId))}<br>${esc(organisationName('departments', invoice.departmentId))} · Order ${esc(invoice.orderReference || '—')} · Delivery ${esc(invoice.deliveryReference || '—')}</p>
      <div class="scroll"><table><thead><tr><th>Description</th><th>Qty</th><th>Unit net</th><th>Net</th><th>VAT</th><th>Gross</th></tr></thead><tbody>${sourceLines}</tbody></table></div>
      <div class="totals"><span>Net <b>${organisationMoney(invoice.netPence)}</b></span><span>VAT <b>${organisationMoney(invoice.vatPence)}</b></span><span>Total <b>${organisationMoney(invoice.grossPence)}</b></span></div>
      <p class="quiet">Nominal policy: ${invoice.lines.map(line => line.nominalCode + ' ' + (nominals.find(item => item.code === line.nominalCode)?.name || '')).map(esc).join('; ')}.</p></section>
    <section class="sheet">${fields}</section><section class="sheet"><h2>Linked receipts and payments</h2>${payments.length ? organisationPaymentsTable(payments, saved) : '<p>This source invoice has no receipt or payment in the period. It remains an open item.</p>'}</section>`;
}
function organisationInvoicesHTML(saved) {
  const source = organisationSource();
  if (organisationInvoiceId) {
    const invoice = source.invoices.find(item => item.id === organisationInvoiceId);
    if (invoice) return organisationInvoiceFormHTML(invoice, saved);
  }
  const rows = source.invoices.filter(item => (!organisationType || item.type === organisationType) && (!organisationSite || item.siteId === organisationSite) &&
    (!organisationStatus || (organisationStatus === 'posted') === organisationInvoicePosted(item, saved)) &&
    organisationSearchMatches([item.reference, item.description, organisationParty(item)?.name, item.orderReference, item.deliveryReference, item.id]));
  return organisationFiltersHTML({ type: true, status: true }) + `<section class="sheet"><h2>Source invoice queue</h2><p class="quiet">Sales and supplier invoices for July 2026. Opening postings are marked; enter the remaining backlog from the source document.</p>
    <div class="scroll"><table><thead><tr><th>Reference / date</th><th>Type / account</th><th>Site</th><th>Net</th><th>VAT</th><th>Gross</th><th>Status</th></tr></thead><tbody>${organisationPageItems(rows).map(item => `<tr><td>${organisationInvoiceLink(item)}<br>${organisationDate(item.date)}</td><td>${item.type === 'sales' ? 'Sales' : 'Purchase'}<br>${esc(organisationParty(item)?.name || item.partyId)}</td><td>${esc(organisationName('sites', item.siteId))}</td><td>${organisationMoney(item.netPence)}</td><td>${organisationMoney(item.vatPence)}</td><td>${organisationMoney(item.grossPence)}</td><td>${organisationInvoicePosted(item, saved) ? (item.baselinePosted ? 'Opening posting' : 'Posted by you') : 'Ready to post'}</td></tr>`).join('') || '<tr><td colspan="7">No invoices match these filters.</td></tr>'}</tbody></table></div>${organisationPagination(rows.length)}</section>`;
}
function organisationPaymentsTable(payments, saved) {
  const source = organisationSource();
  return `<div class="scroll"><table><thead><tr><th>Date / reference</th><th>Source invoice</th><th>Direction</th><th>Amount</th><th>Cash-book status</th></tr></thead><tbody>${payments.map(item => {
    const invoice = source.invoices.find(invoice => invoice.id === item.invoiceId), posted = organisationPaymentPosted(item, saved), ready = organisationInvoicePosted(invoice, saved);
    return `<tr><td>${organisationDate(item.date)}<br>${esc(item.reference)}<br><span class="quiet">${esc(item.bankReference || '')}</span></td><td>${invoice ? organisationInvoiceLink(invoice) : esc(item.invoiceId)}</td><td>${organisationPaymentDirection(item) === 'in' ? 'Receipt' : 'Payment'}</td><td>${organisationMoney(organisationPaymentPence(item))}</td><td>${posted ? 'Recorded' : organisationButton('Record source payment', 'payment', `data-id="${esc(item.id)}"${ready ? '' : ' disabled'}`)}${!ready ? '<br><span class="quiet">Post invoice first</span>' : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function organisationPaymentsHTML(saved) {
  const rows = organisationSource().payments.filter(item => (!organisationSite || item.siteId === organisationSite) &&
    (!organisationStatus || (organisationStatus === 'posted') === organisationPaymentPosted(item, saved)) &&
    organisationSearchMatches([item.reference, item.bankReference, item.invoiceId, organisationName(organisationPaymentDirection(item) === 'in' ? 'customers' : 'suppliers', item.partyId)]));
  return organisationFiltersHTML({ status: true, statusLabels: ['Not recorded', 'Recorded'] }) + `<section class="sheet"><h2>Receipts and payments</h2><p>Record the source payment after its invoice. A payment allocates to that invoice and updates the organisation cash book; bank matching is the next step.</p>${organisationPaymentsTable(organisationPageItems(rows), saved)}${organisationPagination(rows.length)}</section>`;
}
function organisationBankHTML(saved) {
  const source = organisationSource();
  const totals = organisationStats(saved);
  const rows = organisationBankRows().filter(item => (!organisationSite || source.payments.find(payment => payment.id === item.paymentId)?.siteId === organisationSite) &&
    (!organisationStatus || (organisationStatus === 'posted') === Boolean(saved.bankMatches[item.id])) &&
    organisationSearchMatches([item.reference, item.ref, item.paymentId, item.invoiceId, item.partyId]));
  return organisationFiltersHTML({ status: true, statusLabels: ['Unmatched', 'Matched'] }) + `<section class="sheet"><h2>Independent bank statement</h2><p>Match a recorded cash-book receipt or payment to the exact statement line. Amount, direction and date must agree. A payment can be used once.</p>
    <div class="totals"><span>Statement closing <b>${organisationMoney(source.closingBankPence)}</b></span><span>Your cash book <b>${organisationMoney(totals.bankBalancePence)}</b></span><span>Difference <b>${organisationMoney(totals.bankBalancePence - source.closingBankPence)}</b></span><span>${totals.matchedBankRows} of ${totals.bankRows} lines matched</span></div>
    <p class="quiet">Opening bank ${organisationMoney(source.openingBankPence)} · Statement through ${organisationDate(source.asOf)}. Unrecorded source payments explain the cash-book difference; matching does not create a payment.</p>
    <div class="scroll"><table class="rec-table"><thead><tr><th>Date / bank reference</th><th>Money in</th><th>Money out</th><th>Statement balance</th><th>Source / matching</th></tr></thead><tbody>${organisationPageItems(rows).map(row => {
      const payment = source.payments.find(item => item.id === row.paymentId), invoice = source.invoices.find(item => item.id === row.invoiceId || item.id === payment?.invoiceId);
      const matched = saved.bankMatches[row.id];
      const candidates = source.payments.filter(item => organisationPaymentPosted(item, saved) && organisationPaymentDirection(item) === organisationBankDirection(row) &&
        organisationPaymentPence(item) === organisationBankPence(row) && !Object.values(saved.bankMatches).includes(item.id));
      return `<tr><td>${organisationDate(row.date)}<br>${esc(row.reference || row.ref)}</td><td>${organisationBankDirection(row) === 'in' ? organisationMoney(organisationBankPence(row)) : '—'}</td><td>${organisationBankDirection(row) === 'out' ? organisationMoney(organisationBankPence(row)) : '—'}</td><td>${organisationMoney(row.balancePence)}</td><td>${invoice ? organisationInvoiceLink(invoice) : ''}<br>${matched ? '<span class="chip">Matched · ' + esc(payment?.reference || matched) + '</span>' : `<label class="quiet" for="org-bank-${esc(row.id)}">Cash-book payment</label><select id="org-bank-${esc(row.id)}"><option value="">Choose a recorded payment</option>${candidates.map(item => `<option value="${esc(item.id)}">${esc(item.reference)} · ${organisationDate(item.date)} · ${organisationMoney(organisationPaymentPence(item))}</option>`).join('')}</select> ${organisationButton('Match', 'bank-match', `data-id="${esc(row.id)}"`)}${payment && !organisationPaymentPosted(payment, saved) ? '<p class="quiet">The source payment must be recorded first. Open its invoice above.</p>' : ''}`}</td></tr>`;
    }).join('') || '<tr><td colspan="5">No statement lines match these filters.</td></tr>'}</tbody></table></div>${organisationPagination(rows.length)}</section>`;
}
function organisationSuppliersHTML(saved) {
  const source = organisationSource(), statements = source.supplierStatements || [];
  const selected = statements.find(item => item.id === organisationStatementId);
  if (selected) {
    const calc = organisationSupplierCalc(selected, saved);
    return `<section class="sheet"><div class="actions">${organisationButton('All supplier statements', 'statement-back')}</div><h2>${esc(organisationName('suppliers', selected.supplierId))}</h2><p>Supplier statement ${esc(selected.id)} at ${organisationDate(selected.date)}.</p>
      <div class="totals"><span>Statement balance <b>${organisationMoney(selected.closingBalancePence)}</b></span><span>Your supplier account <b>${organisationMoney(calc.booksPence)}</b></span><span>Difference <b>${organisationMoney(calc.differencePence)}</b></span></div>
      <div class="scroll"><table><thead><tr><th>Date / reference</th><th>Source document</th><th>Charge</th><th>Payment</th><th>Evidence in books</th></tr></thead><tbody>${selected.lines.map(line => {
        const invoice = source.invoices.find(item => item.id === line.invoiceId), payment = source.payments.find(item => item.id === line.paymentId);
        const posted = payment ? organisationPaymentPosted(payment, saved) : organisationInvoicePosted(invoice, saved);
        return `<tr><td>${organisationDate(line.date)}<br>${esc(line.reference || line.id)}</td><td>${invoice ? organisationInvoiceLink(invoice) : esc(line.invoiceId || '')}</td><td>${!payment && invoice ? organisationMoney(invoice.grossPence) : '—'}</td><td>${payment ? organisationMoney(organisationPaymentPence(payment)) : '—'}</td><td>${posted ? 'Agrees with posted source' : 'Missing posting'}</td></tr>`;
      }).join('')}</tbody></table></div><p>${calc.missingInvoices.length} invoices and ${calc.missingPayments.length} payments still need posting.</p>
      ${calc.checked ? '<p class="fb good" role="status">Statement checked and agreed to your organisation supplier account.</p>' : organisationButton('Confirm statement agreement', 'statement-check', `data-id="${esc(selected.id)}"${calc.ready ? '' : ' disabled'}`, true)}<p class="quiet">Checking the statement records evidence. It never posts a second invoice or payment.</p></section>`;
  }
  const rows = statements.filter(item => (!organisationSite || source.suppliers.find(supplier => supplier.id === item.supplierId)?.siteId === organisationSite) &&
    organisationSearchMatches([item.id, organisationName('suppliers', item.supplierId)]));
  return organisationFiltersHTML() + `<section class="sheet"><h2>Supplier-issued statements</h2><div class="scroll"><table><thead><tr><th>Supplier</th><th>Statement date</th><th>Closing balance</th><th>Reconciliation</th></tr></thead><tbody>${organisationPageItems(rows).map(item => {
    const calc = organisationSupplierCalc(item, saved);
    return `<tr><td>${organisationButton(organisationName('suppliers', item.supplierId), 'statement', `data-id="${esc(item.id)}"`)}</td><td>${organisationDate(item.date)}</td><td>${organisationMoney(item.closingBalancePence)}</td><td>${calc.checked ? 'Checked and agreed' : calc.ready ? 'Ready to confirm' : calc.missingInvoices.length + calc.missingPayments.length + ' missing postings'}</td></tr>`;
  }).join('') || '<tr><td colspan="4">No supplier statements match your search.</td></tr>'}</tbody></table></div>${organisationPagination(rows.length)}</section>`;
}
function organisationResourcesHTML() {
  const resources = (organisationSource().resources || []).filter(item => organisationSearchMatches([item.title, item.category, item.body, ...(item.paragraphs || [])]));
  return organisationFiltersHTML({ site: false }) + `<section class="sheet prose"><h2>Finance resource library</h2><p>Use these fictional company procedures while you process the organisation’s transactions.</p></section>` +
    (resources.map(item => `<section class="sheet prose"><span class="chip">${esc(item.category || 'Procedure')}</span><h2>${esc(item.title)}</h2>${(item.paragraphs || String(item.body || '').split(/\n\s*\n/)).map(paragraph => `<p>${esc(paragraph)}</p>`).join('')}</section>`).join('') || '<section class="sheet"><p>No procedures match your search.</p></section>');
}
function organisationHTML() {
  const source = organisationSource();
  if (!source) return title('Organisation operations', 'The source pack is unavailable. Reload this page.');
  const saved = organisationProgress();
  const tabs = [['overview', 'Overview'], ['directory', 'Directory'], ['invoices', 'Invoice queue'], ['payments', 'Receipts & payments'], ['bank', 'Bank matching'], ['suppliers', 'Supplier statements'], ['resources', 'Resource library']];
  const panes = { overview: organisationOverviewHTML, directory: organisationDirectoryHTML, invoices: organisationInvoicesHTML, payments: organisationPaymentsHTML,
    bank: organisationBankHTML, suppliers: organisationSuppliersHTML, resources: organisationResourcesHTML };
  return title('Organisation operations', `${esc(source.name || 'Kestrel Lane Group')} · Large organisation scenario · July 2026 source pack`) +
    `<section class="sheet prose"><p><b>Separate practice books.</b> This fictional organisation starts with 80% of its July invoices posted. Your work is saved with your learner workspace and leaves the guided April exercises and May–June journey intact.</p><div class="actions">${tabs.map(([id, label]) => organisationButton(label, 'pane', `data-pane="${id}"`, organisationPane === id)).join('')}</div></section>` +
    (organisationErrors.length ? `<div class="sheet fb bad" role="alert"><p>Check the source before posting:</p><ul>${organisationErrors.map(error => `<li>${esc(error)}</li>`).join('')}</ul></div>` : '') +
    (organisationMessage ? `<p class="sheet fb good" role="status">${esc(organisationMessage)}</p>` : '') + (panes[organisationPane] || organisationOverviewHTML)(saved);
}
function organisationChange(el) {
  const field = el.dataset?.f;
  if (!field?.startsWith('organisation-')) return false;
  const value = String(el.value || '');
  if (field === 'organisation-search') organisationSearch = value.slice(0, 120);
  else if (field === 'organisation-site') organisationSite = organisationSource().sites.some(item => item.id === value) ? value : '';
  else if (field === 'organisation-department') organisationDepartment = organisationSource().departments.some(item => item.id === value) ? value : '';
  else if (field === 'organisation-type') organisationType = ['sales', 'purchase'].includes(value) ? value : '';
  else if (field === 'organisation-status') organisationStatus = ['posted', 'pending'].includes(value) ? value : '';
  organisationPage = 0;
  render();
  return true;
}
function organisationAction(action, el) {
  if (!action.startsWith('organisation-')) return false;
  const data = el.dataset || {}, source = organisationSource();
  organisationMessage = ''; organisationErrors = [];
  if (action === 'organisation-pane') {
    if (data.pane !== organisationPane) { organisationSearch = ''; organisationSite = ''; organisationDepartment = ''; organisationType = ''; organisationStatus = ''; }
    if (['overview', 'directory', 'invoices', 'payments', 'bank', 'suppliers', 'resources'].includes(data.pane)) organisationPane = data.pane;
    organisationInvoiceId = ''; organisationStatementId = ''; organisationPage = 0;
  } else if (action === 'organisation-clear') {
    organisationSearch = ''; organisationSite = ''; organisationDepartment = ''; organisationType = ''; organisationStatus = ''; organisationPage = 0;
  } else if (action === 'organisation-directory') {
    if (['customers', 'suppliers', 'products', 'staff'].includes(data.directory)) organisationDirectory = data.directory;
    organisationPage = 0; organisationSite = ''; organisationDepartment = ''; organisationSearch = '';
  } else if (action === 'organisation-party') {
    const party = [...source.customers, ...source.suppliers].find(item => item.id === data.id);
    if (party) { organisationSearch = party.name; organisationType = data.type; organisationStatus = ''; organisationSite = ''; organisationPane = 'invoices'; organisationInvoiceId = ''; organisationPage = 0; }
  } else if (action === 'organisation-page') organisationPage = Math.max(0, organisationPage + (data.step === '-1' ? -1 : 1));
  else if (action === 'organisation-invoice') {
    if (source.invoices.some(item => item.id === data.id)) { organisationInvoiceId = data.id; organisationInvoiceDraft = {}; organisationPane = 'invoices'; }
  } else if (action === 'organisation-invoice-back') { organisationInvoiceId = ''; organisationInvoiceDraft = {}; }
  else if (action === 'organisation-payment') {
    const result = organisationPostPayment(data.id);
    organisationMessage = result.ok ? 'Source payment recorded and allocated to its invoice. The organisation cash book is updated.' : '';
    if (!result.ok) organisationErrors = [result.error];
  } else if (action === 'organisation-bank-match') {
    const result = organisationMatchBank(data.id, document.getElementById('org-bank-' + data.id)?.value);
    organisationMessage = result.ok ? 'Bank statement line matched to its exact cash-book payment.' : '';
    if (!result.ok) organisationErrors = [result.error];
  } else if (action === 'organisation-statement') {
    if (source.supplierStatements.some(item => item.id === data.id)) { organisationStatementId = data.id; organisationPane = 'suppliers'; }
  } else if (action === 'organisation-statement-back') organisationStatementId = '';
  else if (action === 'organisation-statement-check') {
    const statement = source.supplierStatements.find(item => item.id === data.id), saved = organisationProgress();
    if (statement && organisationSupplierCalc(statement, saved).ready) { saved.supplierChecks[statement.id] = true; organisationStore(saved); organisationMessage = 'Supplier statement checked and agreed to the organisation books.'; }
    else organisationErrors = ['Post the missing source invoices and payments and resolve the balance difference before confirming.'];
  }
  render();
  return true;
}
