/* The scripted company calendar. All figures are derived from the learner's case postings. */
const campaignSteps = [
  ...(window.kestrelOperations || []),
  ...(window.kestrelPurchasing || []),
  ...(window.kestrelReports || []),
].sort((a, b) => a.date.localeCompare(b.date));
const campaignById = new Map(campaignSteps.map(step => [step.id, step]));
const QUARTER_END = '2026-06-30';
let campaignId = '';

function caseJournals(asOf = QUARTER_END) {
  return postedJournals(asOf).filter(journal => journal.mode !== 'practice');
}
function caseLedger(asOf) {
  return makeLedger(caseJournals(asOf).flatMap(linesFor));
}
function caseRange(from, to) {
  return makeLedger(caseJournals(to).filter(j => j.date >= from).flatMap(linesFor));
}
function nextCampaignStep() {
  return campaignSteps.find(step => !state.campaign[step.id]);
}
function aprilReady() {
  return Boolean(state.done.m12 && recCalc().done);
}
function campaignStarted() {
  return Object.keys(state.campaign).length > 0;
}
function campaignDate() {
  if (!state.done.m12 || (!campaignStarted() && view !== 'campaign')) return '';
  return nextCampaignStep()?.date || campaignSteps.at(-1)?.date || '';
}
function campaignContext() {
  return {
    get: id => state.campaign[id], ledger: caseLedger, range: caseRange, journals: caseJournals,
    money: gbp, escape: esc, pence: parsePence, audit: id => '#journal-' + id, vat: campaignVatBoxes,
  };
}
function campaignVatDetails(asOf = QUARTER_END) {
  return caseJournals(asOf).flatMap(j => {
    if (j.tax) return [{ ...j.tax, id: j.id, date: j.date, ref: j.doc.ref }];
    if (j.mode !== 'guided') return [];
    const delta = code => j.lines.reduce((n, [account, dr, cr]) => account === code ? n + dr - cr : n, 0);
    const output = -delta('2200'), input = delta('2201');
    const sale = -delta('4000');
    const exemptPurchase = { t03: 4500, t07: 1200, m01: 25 }[j.id];
    let tax;
    if (sale) tax = { side: 'sale', code: 'T1', net: sale, vat: output };
    else if (input) {
      const net = j.lines.reduce((n, [code, dr, cr]) => ['2201', '1200', '1230', '2100'].includes(code) ? n : n + dr - cr, 0);
      tax = { side: 'purchase', code: 'T1', net, vat: input };
    } else if (exemptPurchase) tax = { side: 'purchase', code: 'T2', net: exemptPurchase, vat: 0 };
    return tax ? [{ ...tax, id: j.id, date: j.date, ref: j.doc.ref || j.doc.kind }] : [];
  });
}
function campaignVatBoxes(asOf = QUARTER_END) {
  const details = campaignVatDetails(asOf);
  const total = (side, field) => details.reduce((sum, line) => line.side === side ? sum + Math.round(line[field] * 100) : sum, 0) / 100;
  const output = total('sale', 'vat'), input = total('purchase', 'vat');
  return [output, 0, output, input, Math.abs(Math.round((output - input) * 100)) / 100, total('sale', 'net'), total('purchase', 'net'), 0, 0];
}
function readCampaign(saved) {
  const campaign = {};
  for (const step of campaignSteps) {
    const result = saved?.[step.id];
    if (!result || typeof result.summary !== 'string' || result.summary.length > 1200) break;
    campaign[step.id] = result;
  }
  return campaign;
}
function normalCampaignJournal(item, step, createdAt = new Date().toISOString()) {
  const cents = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 999999999 &&
    value === Math.round(value * 100) / 100;
  const string = value => typeof value === 'string' ? value.trim() : '';
  const title = string(item.title), ref = string(item.doc?.ref), kind = string(item.doc?.kind);
  const id = item.id;
  if (typeof id !== 'string' || !/^[a-z0-9-]{3,80}$/.test(id) || !(id === 'c-' + step.id || id.startsWith('c-' + step.id + '-')) ||
      !title || title.length > 120 || !ref || ref.length > 80 || !kind || kind.length > 80 ||
      !isAllocationDate(item.date) || item.date < MAY_START || item.date > step.date || item.date > QUARTER_END ||
      (item.party && !Object.hasOwn(PARTY, item.party)) ||
      !Array.isArray(item.lines) || item.lines.length < 2 || item.lines.length > 20) return null;
  let total = 0;
  for (const line of item.lines) {
    if (!Array.isArray(line) || line.length !== 3) return null;
    const [code, dr, cr] = line;
    if (!Object.hasOwn(ACC, code) || !cents(dr) || !cents(cr) || !((dr > 0 && cr === 0) || (cr > 0 && dr === 0))) return null;
    if (['1100', '2100'].includes(code) && !item.party) return null;
    total += Math.round(dr * 100) - Math.round(cr * 100);
  }
  if (total !== 0) return null;
  let tax;
  if (item.tax) {
    const { code, side, net, vat } = item.tax;
    if (!TAX_CODES.some(([value]) => value === code) || !['purchase', 'sale'].includes(side) || !cents(net) || !cents(vat)) return null;
    const control = side === 'sale' ? '2200' : '2201';
    const sign = side === 'sale' ? -1 : 1;
    if (item.lines.reduce((sum, [account, dr, cr]) => account === control ? sum + sign * (Math.round(dr * 100) - Math.round(cr * 100)) : sum, 0) !== Math.round(vat * 100)) return null;
    tax = { code, side, net, vat };
  }
  return { id, date: item.date, title, doc: { ref, kind }, kind: 'journal', mode: 'campaign', stepId: step.id,
    party: item.party || null, type: typeof item.type === 'string' ? item.type.slice(0, 10) : null,
    inv: Boolean(item.inv), lines: item.lines, tax, createdAt };
}
function campaignCanAllocate(allocations, journals) {
  for (const a of allocations) {
    const debit = journals.find(j => j.id === a.debit);
    if (!debit?.party) return false;
    const kind = PARTY[debit.party].kind;
    const data = contactOpenData(kind, a.date, journals, state.allocations.concat(allocations.slice(0, allocations.indexOf(a))));
    if (!applyAllocation(a, data.byId)) return false;
  }
  return true;
}
function submitCampaign(form) {
  const step = campaignById.get(form.dataset.step);
  if (!step || view !== 'campaign' || campaignId !== step.id || !aprilReady() || step !== nextCampaignStep()) return;
  const response = step.submit(campaignContext(), new FormData(form));
  if (response.error) return showPostingError('campaign-message', response.error);
  const journals = (response.journals || []).map(item => normalCampaignJournal(item, step));
  const ids = new Set(state.journals.map(j => j.id));
  for (const j of journals) {
    if (!j || ids.has(j.id) || (state.campaign['may-close'] && j.date <= MAY_END)) {
      throw new Error('Campaign generated an invalid, duplicate or backdated journal for ' + step.id);
    }
    ids.add(j.id);
  }
  const allocations = response.allocations || [];
  if (!response.result?.summary || !campaignCanAllocate(allocations, state.journals.concat(journals))) {
    return showPostingError('campaign-message', 'Check that the selected invoices have enough open balance for this allocation.');
  }
  state.journals.push(...journals);
  state.allocations.push(...allocations);
  state.campaign[step.id] = response.result;
  saveLocal();
  pushRemote();
  render();
  document.getElementById('campaign-complete')?.focus();
}
function journeyHTML() {
  const ready = aprilReady(), next = nextCampaignStep();
  const april = state.done.m12 && !ready ? '#bank-reconciliation' : '#inbox';
  const label = ready ? next ? 'Open next task' : 'Download practice portfolio' : state.done.m12 ? 'Confirm April reconciliation' : 'Open April inbox';
  const cta = ready && !next
    ? '<button class="btn primary" data-act="portfolio">Download practice portfolio</button>'
    : `<a class="btn primary" href="${ready ? '#campaign-' + next.id : april}">${label}</a>`;
  const sections = [
    ['May trading and close', campaignSteps.filter(s => s.date.slice(5, 7) === '05' || s.id === 'may-close')],
    ['June and the VAT quarter', campaignSteps.filter(s => s.date.slice(5, 7) === '06' && s.id !== 'may-close')],
    ['Management decision', campaignSteps.filter(s => s.date.slice(5, 7) === '07')],
  ];
  const status = step => state.campaign[step.id] ? 'Completed' : ready && step === next ? 'Ready' : 'Scheduled';
  const rows = steps => steps.map(step => {
    const summary = state.campaign[step.id];
    const available = ready && step === next || summary;
    return `<tr><td>${shortDate(step.date)}</td><td>${available ? `<a href="#campaign-${step.id}">${esc(step.title)}</a>` : esc(step.title)}</td>
      <td>${esc(step.role)}</td><td>${status(step)}</td></tr>`;
  }).join('');
  return title('Company journey', 'Work from opening the books through quarterly reporting and a recommendation to the directors.') +
    `<section class="sheet prose"><div class="panel-head"><h2>April · Open the books</h2><span class="chip ${ready ? 'done' : ''}">${ready ? 'Completed' : 'In progress'}</span></div>
      <p>Post the founders’ investment, sales invoices, purchase invoices, credit notes and payments. Reconcile the bank and supplier statements, then prepare the April accounts.</p>
      <div class="actions">${cta}<a class="btn" href="#bookkeeping">Daily bookkeeping desk</a>${ready ? '<a class="btn" href="#inbox">Review April inbox</a>' : ''}</div></section>` + bookkeepingChecksHTML() +
    sections.map(([heading, steps]) => `<section class="sheet"><h2>${heading}</h2><div class="scroll"><table>
      <thead><tr><th>Date</th><th>Work item</th><th>Role</th><th>Status</th></tr></thead><tbody>${rows(steps)}</tbody></table></div></section>`).join('');
}
function campaignHTML() {
  const step = campaignById.get(campaignId);
  if (!step) return journeyHTML();
  const heading = title(esc(step.title), `${fmtDate(step.date)} · ${esc(step.role)}`);
  if (!aprilReady()) return heading + '<div class="locked-note">Complete the <a href="#journey">April opening month</a> to start the trading case.</div>';
  const result = state.campaign[step.id], next = nextCampaignStep();
  if (result) {
    const journals = state.journals.filter(j => j.stepId === step.id);
    return heading + `<section class="sheet prose"><h2 id="campaign-complete" tabindex="-1">Work recorded</h2><p>${esc(result.summary)}</p>
      ${journals.length ? `<p>Posted journals ${journals.map(journalLink).join(', ')}</p>` : ''}
      <div class="actions">${next ? `<a class="btn primary" href="#campaign-${next.id}">Next task</a>` :
        '<button class="btn primary" data-act="portfolio">Download practice portfolio</button>'}
      <a class="btn" href="#journey">Company journey</a></div>
      <details class="ref"><summary>Review the worksheet and source documents</summary><fieldset disabled>${step.render(campaignContext())}</fieldset></details></section>`;
  }
  if (step !== next) return heading + '<div class="locked-note">This work is scheduled later in the <a href="#journey">company journey</a>.</div>';
  return heading + `<form id="campaign-form" class="sheet prose" data-step="${step.id}">
    <p>${esc(step.summary)}</p>
    ${step.render(campaignContext())}
    <p id="campaign-message" role="status"></p>
    <div class="actions"><button type="submit" class="btn primary">Save and continue</button><a class="btn" href="#journey">Work queue</a></div>
  </form>`;
}
function downloadPortfolio() {
  if (!aprilReady() || nextCampaignStep()) return;
  const rows = ['Kestrel Lane Homeware Ltd', 'Practice portfolio', '',
    `April bank reconciliation · Statement ${gbp(recCalc().stmtClose)} · Ledger ${gbp(recCalc().ledgerBal)}`,
    ...['calder', 'tameside'].map(id => { const check = supplierStatementCalc(id); return `April supplier statement · ${id === 'calder' ? 'Calder Ceramics' : 'Tameside Textiles'} · ${check.done ? 'Reconciled' : 'Not yet reconciled'}`; }),
    `May results · Sales ${gbp(caseRange(MAY_START, MAY_END).m.sales)} · Profit before tax ${gbp(caseRange(MAY_START, MAY_END).m.np)}`,
    `Quarter closing balances · Bank ${gbp(caseLedger().m.bank)} · Debtors ${gbp(caseLedger().m.debtors)} · Creditors ${gbp(caseLedger().m.creditors)}`,
    'Quarter VAT worksheet', ...campaignVatBoxes().map((value, i) => `Box ${i + 1} · ${gbp(value)}`), '',
    ...campaignSteps.flatMap(step => {
      const record = state.campaign[step.id];
      const journals = state.journals.filter(j => j.stepId === step.id).map(j => `${j.id} ${j.doc.ref}`);
      return [`${step.date} · ${step.title}`, record.summary, ...(record.rationale ? ['Note to directors', record.rationale] : []), ...(journals.length ? ['Journals ' + journals.join(', ')] : []), ''];
    })];
  browserDownload('kestrel-lane-practice-portfolio.txt', rows.join('\n'), 'text/plain;charset=utf-8');
}
