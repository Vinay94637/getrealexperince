/* Source-document invoice entry for the same April books used by the daily tasks. */
const invoiceAttempts = new Map();

function invoiceTask(task) {
  if (task?.kind !== 'journal' || !Array.isArray(task.lines)) return null;
  if (['Sales invoice', 'Sales credit note'].includes(task.doc?.kind)) return 'sales';
  if (/^(Purchase invoice|Supplier credit note|Bill \(collected by direct debit\))/.test(task.doc?.kind || '')) return 'purchase';
  return null;
}

function invoiceSource(task) {
  const kind = invoiceTask(task);
  if (!kind) return null;
  const credit = /credit note/i.test(task.doc.kind);
  const party = task.party || (kind === 'sales' ? task.doc.to : task.doc.from);
  const control = kind === 'sales' ? '1100' : task.lines.some(([code]) => code === '2100') ? '2100' : '1200';
  const vatAccount = kind === 'sales' ? '2200' : '2201';
  const nominal = task.lines.find(([code]) => ![control, vatAccount].includes(code))?.[0];
  const amount = code => task.lines.reduce((sum, [account, dr, cr]) => sum + (account === code ? Math.round(Math.abs(dr - cr) * 100) : 0), 0);
  const net = amount(nominal), vat = amount(vatAccount), gross = amount(control);
  if (!party || !nominal || !net || net + vat !== gross) return null;
  return { kind, credit, party, control, vatAccount, nominal, net, vat, gross, taxCode: vat ? 'T1' : 'T0' };
}

function invoiceReference(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function invoiceParties(kind) {
  return [...new Set(TASKS.filter(task => invoiceTask(task) === kind).map(task => invoiceSource(task)?.party).filter(Boolean))].sort();
}

function invoiceRegisterHTML(kind) {
  if (!['sales', 'purchase'].includes(kind)) return '';
  const sales = kind === 'sales';
  const tasks = TASKS.filter(task => invoiceTask(task) === kind);
  const posted = tasks.filter(task => state.journals.some(journal => journal.id === task.id));
  const open = tasks.filter(task => !state.done[task.id] && task.date <= today());
  const rows = tasks.map(task => {
    const source = invoiceSource(task);
    const journal = state.journals.find(item => item.id === task.id);
    const available = task.date <= today() || journal;
    const status = journal ? 'Posted' : task.date > today() ? 'Scheduled' : 'Ready to post';
    return `<tr><td>${shortDate(task.date)}</td><td class="code">${available ? `<a href="#invoice-${task.id}">${esc(task.doc.ref)}</a>` : esc(task.doc.ref)}</td>
      <td>${esc(source.party)}</td><td>${source.credit ? 'Credit note' : 'Invoice'}</td>
      <td class="num">${source.credit ? '−' : ''}${gbp(source.net / 100)}</td>
      <td class="num">${source.credit ? '−' : ''}${gbp(source.vat / 100)}</td>
      <td class="num">${source.credit ? '−' : ''}${gbp(source.gross / 100)}</td><td>${status}</td></tr>`;
  }).join('');
  const future = tasks.filter(task => task.date > today() && !state.done[task.id]);
  return title(sales ? 'Sales invoices and credit notes' : 'Purchase invoices and credit notes',
    'Work from the original document, choose the account and VAT code, then post it to the company books.') +
    `<div class="tiles"><div class="tile"><b>${open.length}</b><span>ready to post</span></div><div class="tile"><b>${posted.length}</b><span>documents posted</span></div><div class="tile"><b>${future.length}</b><span>arrive later in April</span></div></div>
    <section class="sheet prose"><h2>${sales ? 'From customer invoice to receipt' : 'From supplier invoice to payment'}</h2>
      <p>${sales ? 'Posting a credit sale updates the customer account, sales and output VAT. A later receipt clears the customer balance; it does not record the sale again.' : 'Check the supplier, reference and invoice date, then separate net cost and input VAT. Credit invoices update the supplier account. Documents already paid by card or direct debit update the bank instead.'}</p>
      <p>Invoices and credit notes below are realistic fictional source documents. Posting here completes the same item in Daily tasks and updates the ledgers, reports and saved account progress.</p>
      <div class="actions"><a class="btn" href="#${sales ? 'customers' : 'suppliers'}">${sales ? 'Customer accounts' : 'Supplier accounts'}</a>
      <a class="btn" href="#${sales ? 'aged-debtors' : 'supplier-statements'}">${sales ? 'Aged debtors' : 'Supplier statement reconciliation'}</a>
      <a class="btn" href="#inbox">Daily tasks</a></div></section>
    <section class="sheet"><h2>April document register</h2><p class="quiet">Program date ${fmtDate(today())}. Scheduled documents become available as you move through the working days.</p>
      <div class="scroll"><table><thead><tr><th>Date</th><th>Reference</th><th>${sales ? 'Customer' : 'Supplier'}</th><th>Document</th><th class="num">Net</th><th class="num">VAT</th><th class="num">Total</th><th>Status</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="8">No invoices are scheduled.</td></tr>'}</tbody></table></div></section>`;
}

function invoicePostingLines(source, nominal, net, vat, gross, control) {
  const positive = (source.kind === 'purchase') !== source.credit;
  const lines = [[nominal, positive ? net / 100 : 0, positive ? 0 : net / 100]];
  if (vat) lines.push([source.vatAccount, positive ? vat / 100 : 0, positive ? 0 : vat / 100]);
  lines.push([control, positive ? 0 : gross / 100, positive ? gross / 100 : 0]);
  return lines;
}

function invoiceDetailHTML(id) {
  const task = TASKS.find(item => item.id === id);
  const source = invoiceSource(task);
  if (!source) return title('Invoice unavailable') + '<div class="locked-note">Choose a document from <a href="#sales-invoices">Sales invoices</a> or <a href="#purchase-invoices">Purchase invoices</a>.</div>';
  const sales = source.kind === 'sales', partyLabel = sales ? 'Customer' : 'Supplier';
  const back = `<a class="btn" href="#${sales ? 'sales-invoices' : 'purchase-invoices'}">Document register</a>`;
  const heading = title(esc(task.doc.kind + ' · ' + task.doc.ref), esc(source.party) + ' · ' + fmtDate(task.date));
  if (task.date > today() && !state.done[task.id]) return heading + `<div class="locked-note">This document arrives on ${fmtDate(task.date)}. Continue the working days in <a href="#inbox">Daily tasks</a> first.</div><div class="actions">${back}</div>`;
  const journal = state.journals.find(item => item.id === task.id);
  const document = `<section class="sheet"><h2>Original ${sales ? 'customer' : 'supplier'} document</h2>${docHTML(task)}<p class="quiet">Fictional practice document · amounts in GBP.</p></section>`;
  if (journal) {
    const lines = journal.lines.map(([code, dr, cr]) => `<tr><td>${esc(code)} ${esc(ACC[code].name)}</td><td class="num">${money(dr)}</td><td class="num">${money(cr)}</td></tr>`).join('');
    return heading + `<div class="grid2">${document}<section class="sheet prose"><h2 id="invoice-posted" tabindex="-1">Document posted</h2><p>This ${source.credit ? 'credit note' : 'invoice'} is recorded once in the company books.</p>
      <div class="scroll"><table><thead><tr><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${lines}</tbody></table></div>
      <p>${esc(task.why)}</p><div class="actions">${back}<a class="btn" href="#journal-${task.id}">View audit entry</a><a class="btn" href="#${sales ? 'customers' : 'suppliers'}">${partyLabel} accounts</a></div></section></div>`;
  }
  const parties = invoiceParties(source.kind).map(party => `<option value="${esc(party)}">${esc(party)}</option>`).join('');
  const taxOptions = TAX_CODES.map(([code, label]) => `<option value="${code}">${code} · ${esc(label)}</option>`).join('');
  const controls = sales ? [['1100', '1100 Trade debtors · credit customer'], ['1200', '1200 Bank · already received']]
    : [['2100', '2100 Trade creditors · pay supplier later'], ['1200', '1200 Bank · already paid']];
  return heading + `<div class="grid2">${document}<form id="invoice-entry-form" class="sheet prose" data-task="${task.id}">
    <h2>Post ${source.credit ? 'the credit note' : 'the invoice'}</h2><p>${esc(task.brief)}</p>
    <p class="quiet">Read the source on the left. Enter positive amounts below; the document type sets the debit and credit direction.</p>
    <div class="allocation-fields">
      <label>${partyLabel}<select name="party" required><option value="">Choose ${partyLabel.toLowerCase()}</option>${parties}</select></label>
      <label>Document reference<input name="reference" maxlength="40" autocomplete="off" required></label>
      <label>${source.credit ? 'Credit note date' : 'Invoice date'}<input name="date" type="date" min="2026-04-01" max="${today()}" required></label>
      <label>${sales ? 'Sales' : 'Cost or asset'} nominal account<select name="nominal" required>${accountOptions('')}</select></label>
      <label>VAT code<select name="taxCode" required><option value="">Choose VAT code</option>${taxOptions}</select></label>
      <label>Net amount (£)<input name="net" inputmode="decimal" autocomplete="off" required></label>
      <label>VAT amount (£)<input name="vat" inputmode="decimal" autocomplete="off" required></label>
      <label>Total ${source.credit ? 'credited' : sales ? 'invoiced' : 'payable'} (£)<input name="gross" inputmode="decimal" autocomplete="off" required></label>
      <label>${source.credit ? 'Account to reduce' : 'Settlement account'}<select name="settlement" required><option value="">Choose account</option>${controls.map(([code, label]) => `<option value="${code}">${label}</option>`).join('')}</select></label>
    </div><p id="invoice-message" role="status" aria-live="polite"></p>
    <div class="actions"><button class="btn primary" type="submit">Post ${source.credit ? 'credit note' : sales ? 'sales invoice' : 'purchase invoice'}</button>${back}</div>
    <p class="quiet">A successful posting updates the original daily task, the account balance, VAT detail and the audit trail together.</p>
  </form></div>`;
}

function validateInvoiceEntry(task, data, journals = state.journals, date = today()) {
  const source = invoiceSource(task);
  if (!source) return { error: 'Choose a source invoice or credit note.' };
  if (task.date > date) return { error: 'This document has not arrived yet. Continue the working days first.' };
  if (state.done[task.id] || journals.some(journal => journal.id === task.id)) return { error: 'This document is already posted. Review its audit entry instead of posting it twice.' };
  const party = String(data.get('party') || '');
  const reference = String(data.get('reference') || '').trim();
  if (party !== source.party) return { error: 'Choose the customer or supplier named on the original document.' };
  if (invoiceReference(reference) !== invoiceReference(task.doc.ref)) return { error: 'Copy the reference from the original invoice or credit note.' };
  const duplicate = journals.some(journal => {
    const other = invoiceSource(journal);
    return other && other.party === party && invoiceReference(journal.doc?.ref) === invoiceReference(reference);
  });
  if (duplicate) return { error: 'That reference is already posted for this customer or supplier. Check the audit trail before continuing.' };
  if (data.get('date') !== task.date) return { error: 'Use the date printed on the original document.' };
  const nominal = String(data.get('nominal') || ''), control = String(data.get('settlement') || '');
  if (nominal !== source.nominal) return { error: 'Check the nominal code for what was sold or bought. Goods for resale, running costs and fixed assets use different accounts.' };
  if (control !== source.control) return { error: source.credit ? 'Reduce the customer or supplier control account for this credit note.' : source.control === '1200' ? 'The source says this document is already paid. Use the bank settlement account.' : 'This is a credit invoice. Post the full amount to the customer or supplier account; record the bank payment separately.' };
  if (data.get('taxCode') !== source.taxCode) return { error: 'Use the VAT treatment printed on the document. T1 is standard-rated at 20%.' };
  const net = parsePence(data.get('net')), vat = parsePence(data.get('vat')), gross = parsePence(data.get('gross'));
  if (![net, vat, gross].every(Number.isSafeInteger) || net <= 0 || vat < 0 || gross <= 0) return { error: 'Enter positive net and total amounts, and zero or positive VAT, using no more than two decimal places.' };
  if (net + vat !== gross) return { error: 'The net amount plus VAT must equal the document total.' };
  if (source.taxCode === 'T1' && Math.round(net / 5) !== vat) return { error: 'For T1, calculate VAT at 20% of the net amount.' };
  if (net !== source.net || vat !== source.vat || gross !== source.gross) return { error: 'The amounts balance, but they do not agree with the original document. Check the net, VAT and total again.' };
  const lines = invoicePostingLines(source, nominal, net, vat, gross, control);
  if (!journalMatches(lines, task.lines)) return { error: 'The entry does not agree with this source document.' };
  return { lines, source };
}

function submitInvoice(form) {
  const task = TASKS.find(item => item.id === form.dataset.task);
  if (view !== 'invoice-entry' || typeof invoiceId === 'undefined' || task?.id !== invoiceId) return;
  const result = validateInvoiceEntry(task, new FormData(form));
  if (result.error) {
    invoiceAttempts.set(task.id, (invoiceAttempts.get(task.id) || 0) + 1);
    showPostingError('invoice-message', result.error);
    return false;
  }
  state.journals.push(guidedPosting(task, result.lines, new Date().toISOString()));
  state.done[task.id] = { n: (invoiceAttempts.get(task.id) || 0) + 1, r: 0, h: 0 };
  invoiceAttempts.delete(task.id);
  draft = null;
  saveLocal(); pushRemote(); render();
  document.getElementById('invoice-posted')?.focus();
  return true;
}
