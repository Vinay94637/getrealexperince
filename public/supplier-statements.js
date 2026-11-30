/* Supplier-issued April statements are independent evidence, not generated from the ledger. */
const SUPPLIER_STATEMENTS = [
  {
    id: 'calder', supplier: 'Calder Ceramics Ltd', account: 'CALDER', reference: 'CC-ST-0430',
    date: '2026-04-30', openingPence: 0,
    rows: [
      { id: 'cc-10452', journalId: 't06', date: '2026-04-07', ref: 'CC 10452', kind: 'Invoice', pence: 1440000 },
      { id: 'cc-10611', journalId: 't19', date: '2026-04-21', ref: 'CC 10611', kind: 'Invoice', pence: 960000 },
      { id: 'cc-payment', journalId: 't24', date: '2026-04-28', ref: 'FP to CALDER', kind: 'Payment received', pence: -1440000 },
    ],
    outstanding: [],
    note: 'Calder has included the Faster Payment received against CC 10452. The second invoice remains unpaid.',
  },
  {
    id: 'tameside', supplier: 'Tameside Textiles Ltd', account: 'TAMESD', reference: 'TT-ST-0430',
    date: '2026-04-30', openingPence: 0,
    rows: [
      { id: 'tt-3390', journalId: 't08', date: '2026-04-08', ref: 'TT 3390', kind: 'Invoice', pence: 840000 },
      { id: 'tt-cn071', journalId: 't20', date: '2026-04-22', ref: 'TT CN 071', kind: 'Credit note', pence: -60000 },
    ],
    outstanding: [
      { journalId: 't26', date: '2026-04-29', ref: 'Cheque 100001', pence: -200000, reason: 'payment-in-transit' },
    ],
    note: 'The statement was prepared before cheque 100001 reached Tameside. The accounts file contains the cheque stub dated 29 April for £2,000, posted against TT 3390.',
  },
];
const SUPPLIER_STATEMENT_REASONS = [
  ['payment-in-transit', 'Payment in transit to the supplier'],
  ['invoice-not-on-statement', 'Invoice not included on the statement'],
  ['credit-not-on-statement', 'Credit note not included on the statement'],
  ['query-supplier', 'Unexplained difference: query the supplier'],
];
let supplierStatementId = 'calder';
const supplierStatementNotices = {};

function supplierStatementReference(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : '';
}

function supplierStatementEntries(statement, journals) {
  const through = (Array.isArray(journals) ? journals : []).filter(j => j && typeof j.id === 'string' &&
    typeof j.date === 'string' && j.date >= '2026-04-01' && j.date <= statement.date);
  const canceled = new Set(through.filter(j => j.reverses).flatMap(j => [j.id, j.reverses]));
  return through.filter(j => j.party === statement.supplier && !canceled.has(j.id)).flatMap(j => {
    if (!Array.isArray(j.lines)) return [];
    let pence = 0;
    for (const line of j.lines) {
      if (!Array.isArray(line) || line[0] !== '2100') continue;
      const [, debit, credit] = line;
      if (typeof debit !== 'number' || typeof credit !== 'number' || !Number.isFinite(debit) ||
        !Number.isFinite(credit) || debit < 0 || credit < 0 || (debit && credit) ||
        debit !== Math.round(debit * 100) / 100 || credit !== Math.round(credit * 100) / 100) return [];
      pence += Math.round(credit * 100) - Math.round(debit * 100);
    }
    if (!Number.isSafeInteger(pence) || !pence) return [];
    return [{ id: j.id, date: j.date, ref: typeof j.doc?.ref === 'string' ? j.doc.ref : '',
      title: typeof j.title === 'string' ? j.title : 'Purchase ledger entry', party: j.party, pence }];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

function supplierStatementEntryMatches(source, entry, statement) {
  return Boolean(entry && entry.id === source.journalId && entry.party === statement.supplier &&
    entry.date === source.date && supplierStatementReference(entry.ref) === supplierStatementReference(source.ref) &&
    entry.pence === source.pence);
}

function supplierStatementCalc(id, journals = postedJournals('2026-04-30'), saved = state.rec?.supplierStatements?.[id]) {
  const statement = SUPPLIER_STATEMENTS.find(item => item.id === id);
  if (!statement) return null;
  const entries = supplierStatementEntries(statement, journals);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const duplicateIds = entries.filter((entry, i) => entries.findIndex(other => other.id === entry.id) !== i).map(entry => entry.id);
  const selections = {}, matches = {}, matchedIds = new Set(), selectedIds = new Set(), invalidMatches = [];
  for (const row of statement.rows) {
    const selected = saved?.matches?.[row.id];
    if (typeof selected !== 'string' || !selected) continue;
    if (byId.has(selected)) selections[row.id] = selected;
    const entry = byId.get(selected);
    if (selectedIds.has(selected) || !supplierStatementEntryMatches(row, entry, statement)) {
      invalidMatches.push(row);
    } else {
      matches[row.id] = entry.id;
      matchedIds.add(entry.id);
    }
    selectedIds.add(selected);
  }
  const unmatched = entries.filter(entry => !matchedIds.has(entry.id));
  const outstanding = {};
  const allowedReasons = new Set(SUPPLIER_STATEMENT_REASONS.map(([reason]) => reason));
  for (const entry of unmatched) {
    const reason = saved?.outstanding?.[entry.id];
    if (allowedReasons.has(reason)) outstanding[entry.id] = reason;
  }
  const missingBooks = statement.rows.concat(statement.outstanding).filter(source =>
    !entries.some(entry => supplierStatementEntryMatches(source, entry, statement)));
  const invalidOutstanding = unmatched.filter(entry => {
    const source = statement.outstanding.find(item => supplierStatementEntryMatches(item, entry, statement));
    return !source || outstanding[entry.id] !== source.reason;
  });
  const unmatchedStatements = statement.rows.filter(row => !matches[row.id]);
  const statementPence = statement.openingPence + statement.rows.reduce((total, row) => total + row.pence, 0);
  const ledgerPence = entries.reduce((total, entry) => total + entry.pence, 0);
  const unmatchedInvoicesPence = unmatched.reduce((total, entry) => total + Math.max(0, entry.pence), 0);
  const unmatchedCreditsPence = unmatched.reduce((total, entry) => total - Math.min(0, entry.pence), 0);
  const adjustedPence = statementPence + unmatchedInvoicesPence - unmatchedCreditsPence;
  const differencePence = adjustedPence - ledgerPence;
  const ready = !duplicateIds.length && !missingBooks.length && !unmatchedStatements.length && !invalidMatches.length &&
    unmatched.length === statement.outstanding.length && !invalidOutstanding.length && differencePence === 0;
  return { statement, entries, selections, matches, outstanding, unmatched, unmatchedStatements, missingBooks,
    invalidMatches, invalidOutstanding, duplicateIds, statementPence, ledgerPence, unmatchedInvoicesPence,
    unmatchedCreditsPence, adjustedPence, differencePence, ready, done: ready && saved?.finalized === true };
}

/* Re-evaluate stored evidence against restored journals before accepting completion. */
function readSupplierStatements(saved, journals) {
  const restored = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return restored;
  for (const statement of SUPPLIER_STATEMENTS) {
    const record = saved[statement.id];
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    const calc = supplierStatementCalc(statement.id, journals, record);
    restored[statement.id] = { matches: calc.selections, outstanding: calc.outstanding, finalized: calc.done };
  }
  return restored;
}

function supplierStatementStatus(calc) {
  if (calc.done) return 'Reconciled';
  if (calc.missingBooks.length) return 'Source documents still to post';
  if (calc.unmatchedStatements.length) return calc.unmatchedStatements.length + ' statement lines to match';
  if (calc.invalidOutstanding.length) return 'Explain the unmatched ledger items';
  if (calc.ready) return 'Ready to finalize';
  return 'Check the difference';
}

function supplierStatementEvidenceKey(calc) {
  return JSON.stringify([calc.entries.map(entry => [entry.id, entry.date, entry.ref, entry.pence]),
    calc.selections, calc.outstanding]);
}

function supplierStatementsHTML() {
  const calc = supplierStatementCalc(supplierStatementId) || supplierStatementCalc('calder');
  const statement = calc.statement, id = statement.id;
  const selectors = SUPPLIER_STATEMENTS.map(item => {
    const result = supplierStatementCalc(item.id);
    return `<button type="button" class="btn ${item.id === id ? 'primary' : ''}" data-act="supplier-statement-select" data-id="${item.id}" aria-pressed="${item.id === id}">${esc(item.supplier)} · ${result.done ? 'Reconciled' : 'To reconcile'}</button>`;
  }).join('');
  let running = statement.openingPence;
  const statementRows = statement.rows.map(row => {
    running += row.pence;
    const options = calc.entries.map(entry => `<option value="${esc(entry.id)}"${calc.selections[row.id] === entry.id ? ' selected' : ''}>${esc(shortDate(entry.date) + ' · ' + entry.ref + ' · ' + gbp(entry.pence / 100))}</option>`).join('');
    const control = calc.done ? esc(calc.entries.find(entry => entry.id === calc.matches[row.id])?.ref || '') :
      `<label class="sr-only" for="supplier-match-${row.id}">Ledger match for ${esc(row.ref)}</label><select id="supplier-match-${row.id}" name="match:${row.id}" aria-label="Ledger match for ${esc(row.ref)}"><option value="">Select a purchase ledger entry</option>${options}</select>`;
    return `<tr class="${calc.matches[row.id] ? 'matched' : ''}"><td>${shortDate(row.date)}</td><td class="code">${esc(row.ref)}</td><td>${esc(row.kind)}</td><td class="num">${row.pence > 0 ? money(row.pence / 100) : ''}</td><td class="num">${row.pence < 0 ? money(-row.pence / 100) : ''}</td><td class="num">${money(running / 100) || '0.00'}</td><td>${control}</td></tr>`;
  }).join('');
  const ledgerRows = calc.entries.map(entry => {
    const matched = Object.values(calc.matches).includes(entry.id);
    const reasonOptions = SUPPLIER_STATEMENT_REASONS.map(([value, label]) => `<option value="${value}"${calc.outstanding[entry.id] === value ? ' selected' : ''}>${label}</option>`).join('');
    const explanation = matched ? 'Matched to statement' : calc.done ?
      esc(SUPPLIER_STATEMENT_REASONS.find(([value]) => value === calc.outstanding[entry.id])?.[1] || '') :
      `<label class="sr-only" for="supplier-reason-${entry.id}">Explain unmatched entry ${esc(entry.ref)}</label><select id="supplier-reason-${entry.id}" name="outstanding:${esc(entry.id)}" aria-label="Explain unmatched entry ${esc(entry.ref)}"><option value="">Choose an explanation</option>${reasonOptions}</select>`;
    return `<tr class="${matched ? 'matched' : ''}"><td>${shortDate(entry.date)}</td><td><a href="#journal-${esc(entry.id)}">${esc(entry.ref)}</a></td><td>${esc(entry.title)}</td><td class="num">${entry.pence > 0 ? money(entry.pence / 100) : ''}</td><td class="num">${entry.pence < 0 ? money(-entry.pence / 100) : ''}</td><td>${explanation}</td></tr>`;
  }).join('');
  const missing = calc.missingBooks.length ? `<div class="fb hint"><p>Post these source documents before finalizing this statement:</p><ul>${calc.missingBooks.map(item => {
    const taskIndex = TASKS.findIndex(task => task.id === item.journalId);
    const invoice = item.kind === 'Invoice' || item.kind === 'Credit note';
    const link = invoice ? `<a href="#invoice-${item.journalId}">${esc(item.ref)}</a>` :
      `<a href="#inbox" data-act="open" data-i="${taskIndex}">${esc(item.ref)}</a>`;
    return `<li>${link} · ${gbp(item.pence / 100)}</li>`;
  }).join('')}</ul><p>Use the original invoice, credit note or payment evidence. A supplier statement is a check on the account.</p></div>` : '';
  const savedNotice = supplierStatementNotices[id];
  const notice = savedNotice?.[2] === supplierStatementEvidenceKey(calc) ? savedNotice : null;
  const status = calc.done ? 'The supplier statement agrees with your purchase ledger' +
    (calc.unmatched.length ? ' after the explained timing difference.' : '.') : supplierStatementStatus(calc) + '.';
  return title('Supplier statement reconciliation', 'Compare the supplier’s own statement with the invoices, credit notes and payments in your books.') +
    `<div class="sheet"><div class="actions" role="group" aria-label="Choose supplier statement">${selectors}</div><p class="quiet">Fictional supplier documents for the April company case. Reconciliation records your checks and explanations; the source postings remain in the ledger.</p></div>` +
    `<form id="supplier-statement-form" data-statement="${id}">
      <section class="sheet doc"><div class="panel-head"><h2>${esc(statement.supplier)} · Statement of account</h2><span class="chip ${calc.done ? 'done' : ''}">${calc.done ? 'Reconciled' : 'To reconcile'}</span></div>
        <div class="parties"><div><small>From</small>${esc(statement.supplier)}</div><div><small>To</small>${esc(US)}</div><div><small>Statement date</small>30 April 2026</div><div><small>Reference</small>${statement.reference}</div></div>
        <p>Opening balance: ${gbp(statement.openingPence / 100)}. Supplier account ${statement.account}.</p>
        <div class="scroll"><table class="rec-table"><caption class="sr-only">Independent supplier statement and purchase ledger matches</caption><thead><tr><th scope="col">Date</th><th scope="col">Reference</th><th scope="col">Document</th><th scope="col" class="num">Invoices £</th><th scope="col" class="num">Payments / credits £</th><th scope="col" class="num">Balance £</th><th scope="col">Ledger match</th></tr></thead><tbody>${statementRows}<tr class="tot"><td colspan="5">Supplier statement balance</td><td class="num">${money(calc.statementPence / 100)}</td><td></td></tr></tbody></table></div>
        <p class="note">${esc(statement.note)}</p>
      </section>
      ${missing}
      <section class="sheet"><h2>Your purchase ledger · ${esc(statement.supplier)}</h2><p>Use reference, date, amount and whether the entry increases or reduces the supplier balance. Explain any item in your books that is missing from the statement.</p>
        <div class="scroll"><table class="rec-table"><thead><tr><th scope="col">Date</th><th scope="col">Reference</th><th scope="col">Details</th><th scope="col" class="num">Invoices £</th><th scope="col" class="num">Payments / credits £</th><th scope="col">Match or explanation</th></tr></thead><tbody>${ledgerRows || '<tr><td colspan="6" class="quiet">No purchase ledger entries posted for this supplier yet.</td></tr>'}</tbody></table></div>
      </section>
      <section class="sheet narrow"><h2>Reconciliation at 30 April 2026</h2><div class="scroll"><table><tbody>
        <tr><td>Balance per supplier statement</td><td class="num">${money(calc.statementPence / 100)}</td></tr>
        <tr><td>Add unmatched invoice entries</td><td class="num">${money(calc.unmatchedInvoicesPence / 100) || '0.00'}</td></tr>
        <tr><td>Less unmatched payments and credits</td><td class="num">${calc.unmatchedCreditsPence ? '(' + money(calc.unmatchedCreditsPence / 100) + ')' : '0.00'}</td></tr>
        <tr class="sub"><td>Adjusted statement balance</td><td class="num">${money(calc.adjustedPence / 100) || '0.00'}</td></tr>
        <tr><td>Balance per purchase ledger</td><td class="num">${money(calc.ledgerPence / 100) || '0.00'}</td></tr>
        <tr class="tot"><td>Difference</td><td class="num">${money(calc.differencePence / 100) || '0.00'}</td></tr>
      </tbody></table></div><p class="quiet">Unmatched items are proposed adjustments until you have matched every statement line and checked each explanation. A timing difference does not require another journal.</p>
      <div id="supplier-statement-status" class="fb ${calc.done ? 'good' : notice ? notice[0] : 'hint'}" role="status" tabindex="-1">${esc(notice ? notice[1] : status)}</div>
      <div class="actions">${calc.done ? `<button type="button" class="btn" data-act="supplier-statement-reopen" data-id="${id}">Reopen reconciliation</button>` : '<button class="btn primary" type="submit">Check and finalize reconciliation</button>'}<a class="btn" href="#record-${statement.account.toLowerCase()}">Open supplier account</a><a class="btn" href="#bank-reconciliation">Bank reconciliation</a></div></section>
    </form>`;
}

function submitSupplierStatement(form) {
  if (view !== 'supplier-statements') return;
  const id = form.dataset.statement;
  const statement = SUPPLIER_STATEMENTS.find(item => item.id === id);
  if (!statement || supplierStatementCalc(id).done) return;
  const data = new FormData(form), matches = {}, outstanding = {};
  for (const row of statement.rows) {
    const selected = data.get('match:' + row.id);
    if (typeof selected === 'string' && selected.length <= 100) matches[row.id] = selected;
  }
  const journals = postedJournals(statement.date);
  for (const entry of supplierStatementEntries(statement, journals)) {
    const reason = data.get('outstanding:' + entry.id);
    if (typeof reason === 'string') outstanding[entry.id] = reason;
  }
  const proposed = { matches, outstanding, finalized: true };
  const calc = supplierStatementCalc(id, journals, proposed);
  const record = readSupplierStatements({ [id]: proposed }, journals)[id];
  state.rec = { ...state.rec, supplierStatements: { ...state.rec?.supplierStatements, [id]: record } };
  if (calc.done) {
    supplierStatementNotices[id] = ['good', statement.supplier + ' reconciled. Adjusted statement and purchase ledger both show ' + gbp(calc.ledgerPence / 100) + '.'];
  } else if (calc.missingBooks.length) {
    supplierStatementNotices[id] = ['hint', 'The books are missing source documents. Post the listed invoice, credit note or payment, then match the statement again. Your choices have been saved.'];
  } else if (calc.invalidMatches.length || calc.unmatchedStatements.length) {
    supplierStatementNotices[id] = ['bad', 'Match every statement line to its own entry using supplier, reference, date and amount. Each entry can be matched only once. Your choices have been saved.'];
  } else if (calc.invalidOutstanding.length) {
    supplierStatementNotices[id] = ['hint', 'Explain the unmatched item using the supplier statement and the cheque stub. A payment sent but not yet received by the supplier is a payment in transit. Your choices have been saved.'];
  } else {
    supplierStatementNotices[id] = ['bad', 'The reconciliation is incomplete. Check the ledger entries and the difference before finalizing. Your choices have been saved.'];
  }
  supplierStatementNotices[id].push(supplierStatementEvidenceKey(calc));
  saveLocal(); pushRemote(); render();
  document.getElementById('supplier-statement-status')?.focus();
}

function supplierStatementAction(action, id) {
  if (!SUPPLIER_STATEMENTS.some(statement => statement.id === id)) return;
  if (action === 'supplier-statement-select') {
    supplierStatementId = id;
    render();
  } else if (action === 'supplier-statement-reopen' && supplierStatementCalc(id).done) {
    const record = state.rec.supplierStatements[id];
    state.rec = { ...state.rec, supplierStatements: { ...state.rec.supplierStatements, [id]: { ...record, finalized: false } } };
    delete supplierStatementNotices[id];
    saveLocal(); pushRemote(); render();
    document.getElementById('supplier-statement-status')?.focus();
  }
}
