/* The day-to-day desk uses the same source documents and ledger as the journey. */
function bookkeepingCounts(kind) {
  const documents = TASKS.filter(task => invoiceTask(task) === kind);
  return {
    total: documents.length,
    posted: documents.filter(task => state.done[task.id]).length,
    ready: documents.filter(task => !state.done[task.id] && task.date <= today()).length,
  };
}

function bookkeepingSkillDone(label) {
  if (label.startsWith('Sales invoices')) { const count = bookkeepingCounts('sales'); return count.posted === count.total; }
  if (label.startsWith('Purchase invoices')) { const count = bookkeepingCounts('purchase'); return count.posted === count.total; }
  if (label.startsWith('Bank reconciliation')) return recCalc().done;
  if (label.startsWith('Supplier statement reconciliation')) return ['calder', 'tameside'].every(id => supplierStatementCalc(id).done);
  return null;
}

function bookkeepingChecksHTML() {
  const sales = bookkeepingCounts('sales'), purchases = bookkeepingCounts('purchase');
  const statements = ['calder', 'tameside'].filter(id => supplierStatementCalc(id).done).length;
  const rows = [
    ['sales-invoices', 'Sales invoices and credit notes', `${sales.posted} of ${sales.total} posted`],
    ['purchase-invoices', 'Purchase invoices and credit notes', `${purchases.posted} of ${purchases.total} posted`],
    ['bank-reconciliation', 'Bank reconciliation', recCalc().done ? 'April reconciled' : 'April to reconcile'],
    ['supplier-statements', 'Supplier statement reconciliations', `${statements} of 2 reconciled`],
  ];
  return `<section class="sheet"><h2>Day-to-day bookkeeping</h2><div class="scroll"><table>
    <thead><tr><th>Work</th><th>Progress</th></tr></thead><tbody>${rows.map(([route, label, status]) =>
      `<tr><td><a href="#${route}">${label}</a></td><td>${status}</td></tr>`).join('')}</tbody></table></div>
    <p class="quiet">Invoice postings, VAT, customer and supplier balances, and reconciliation evidence stay with your saved company workspace.</p></section>`;
}

function bookkeepingHTML() {
  const sales = bookkeepingCounts('sales'), purchases = bookkeepingCounts('purchase');
  const due = TASKS.filter(task => invoiceTask(task) && task.date <= today() && !state.done[task.id]);
  const cards = [
    ['sales-invoices', 'Sales invoices', 'Raise invoices and credit notes from the customer documents. Check the customer, reference, date, nominal code and VAT before posting.', `${sales.ready} ready to post`],
    ['purchase-invoices', 'Purchase invoices', 'Record supplier invoices, credit notes and paid bills. The supplier account and VAT controls update with the posting.', `${purchases.ready} ready to post`],
    ['bank-reconciliation', 'Bank reconciliation', 'Compare the independent bank statement with the cash book, post missing entries, and identify cheques that have not cleared.', recCalc().done ? 'April reconciled' : 'April statement available'],
    ['supplier-statements', 'Supplier statements', 'Match invoices, credit notes and payments to supplier-issued statements. Explain differences before signing off the account.', 'Two April statements'],
  ];
  return title('Daily bookkeeping', 'Work through realistic fictional invoices and statements, then trace every posting through Kestrel Lane’s books.') +
    `<div class="grid2">${cards.map(([route, heading, description, status]) =>
      `<section class="sheet prose"><span class="chip">${status}</span><h2>${heading}</h2><p>${description}</p><a class="btn primary" href="#${route}">Open ${heading.toLowerCase()}</a></section>`).join('')}</div>` +
    `<section class="sheet"><h2>Invoice documents ready for you</h2><div class="scroll"><table>
      <thead><tr><th>Date</th><th>Document</th><th>Work item</th></tr></thead><tbody>${due.map(task =>
        `<tr><td>${shortDate(task.date)}</td><td><a class="code" href="#invoice-${task.id}">${esc(task.doc.ref)}</a></td><td>${esc(task.title)}</td></tr>`).join('') ||
        '<tr><td colspan="3">No invoice documents are due yet. Continue the inbox to reach the next trading day.</td></tr>'}</tbody></table></div></section>` +
    bookkeepingChecksHTML() + `<section class="sheet prose"><h2>Work with a larger organisation</h2><p>Move into a six-site wholesale group with 720 source invoices, linked settlements, customer and supplier directories, product records, staff responsibilities, and finance procedures. These separate practice books keep the guided April case intact.</p><a class="btn primary" href="#organisation">Open organisation operations</a></section>` +
    `<section class="sheet prose"><h2>Follow the whole transaction</h2><p>Post the invoice first. Record and allocate the later receipt or payment in the inbox and customer or supplier account. Reconcile the cash book and supplier statement, then review the aged balances and financial reports.</p>
      <p>General journals remain available for entries such as accruals, depreciation and corrections.</p><div class="actions"><a class="btn" href="#inbox">Daily inbox</a><a class="btn" href="#journey">Company journey</a><a class="btn" href="#audit-trail">Audit trail</a></div></section>`;
}
