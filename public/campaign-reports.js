(function () {
  'use strict';

  const APRIL_END = '2026-04-30';
  const MAY_START = '2026-05-01';
  const MAY_END = '2026-05-31';
  const JUNE_END = '2026-06-30';

  const MAY_STATEMENT = {
    openingPence: 2663200,
    movements: [
      ['5 May', 'Moorside April cheque clears', 500000, 't27'],
      ['6 May', 'Tameside April cheque clears', -200000, 't26'],
      ['22 May', 'FP-MAY-COPPER-0522', 200000, 'c-may-receipt'],
      ['22 May', 'HMRC-PAYE-APRIL', -152000, 'c-may-paye'],
      ['29 May', 'BACS-PAYROLL-MAY', -435000, 'c-may-payroll'],
    ],
  };
  const MAY_BUDGET = { sales: 5000, profitBeforeTax: -3000 };
  const CASH_FORECAST = { receipt: 3040, payrollAndTax: 5940, stockDeposit: 4900 };

  const VAT_BOXES = [
    'VAT due on sales and other outputs',
    'VAT due on qualifying acquisitions into Northern Ireland from the EU',
    'Total VAT due',
    'VAT reclaimed on purchases and other inputs',
    'Net VAT to pay or reclaim',
    'Total value of sales and other outputs, excluding VAT',
    'Total value of purchases and other inputs, excluding VAT',
    'Qualifying supplies of goods from Northern Ireland to the EU',
    'Qualifying acquisitions of goods into Northern Ireland from the EU',
  ];

  const toPence = pounds => Math.round(pounds * 100);
  const numberInput = name => `<input name="${name}" inputmode="decimal" required>`;
  const table = (head, rows) => `<div class="scroll"><table>
    <thead><tr>${head.map(cell => `<th scope="col">${cell}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;

  function signedAmount(ctx, text) {
    const value = String(text ?? '').trim();
    const parentheses = /^\(.+\)$/.test(value);
    const negative = value.startsWith('-') || parentheses;
    const digits = parentheses ? value.slice(1, -1) : negative ? value.slice(1) : value;
    return (negative ? -1 : 1) * ctx.pence(digits);
  }

  function tradeSchedule(journals, account, sign) {
    const balances = new Map();
    for (const journal of journals) {
      if (!journal.party) continue;
      const movement = journal.lines.reduce((sum, [code, debit, credit]) =>
        sum + (code === account ? toPence(debit) - toPence(credit) : 0), 0);
      if (movement) balances.set(journal.party, (balances.get(journal.party) || 0) + movement * sign);
    }
    const rows = [...balances].filter(([, balance]) => balance !== 0).sort(([a], [b]) => a.localeCompare(b));
    return { rows, total: rows.reduce((sum, [, pence]) => sum + pence, 0) };
  }

  function mayCloseEvidence(ctx) {
    const ledger = ctx.ledger(MAY_END);
    const journals = ctx.journals(MAY_END);
    const goods = ctx.get('goods-accrual');
    const bankPostings = new Map();
    const bankLines = ledger.lines.filter(line => line.code === '1200');
    const statementIds = new Set(MAY_STATEMENT.movements.map(row => row[3]));
    for (const line of bankLines) {
      const movement = toPence(line.dr) - toPence(line.cr);
      bankPostings.set(line.task, (bankPostings.get(line.task) || 0) + movement);
    }
    const statementContainsMayPostings = bankLines.every(line => line.date < MAY_START || statementIds.has(line.task));
    return {
      ledger,
      bank: MAY_STATEMENT.openingPence + MAY_STATEMENT.movements.reduce((sum, row) => sum + row[2], 0),
      bankMatched: statementContainsMayPostings && MAY_STATEMENT.movements.every(row => bankPostings.get(row[3]) === row[2]),
      debtors: tradeSchedule(journals, '1100', 1),
      creditors: tradeSchedule(journals, '2100', -1),
      grni: goods?.netPence,
      grniRef: goods?.receiptRef,
    };
  }

  const mayClose = {
    id: 'may-close',
    date: '2026-06-01',
    title: 'Review and approve May close',
    role: 'Financial controller',
    module: 'Month end',
    summary: 'Review the bank, the trade ledgers and the unmatched stock receipt before signing off May.',
    render(ctx) {
      const evidence = mayCloseEvidence(ctx);
      const pounds = pence => ctx.money(pence / 100);
      const contactRows = [
        ...evidence.debtors.rows.map(([contact, balance]) => ['Receivables', ctx.escape(contact), pounds(balance)]),
        ...evidence.creditors.rows.map(([contact, balance]) => ['Payables', ctx.escape(contact), pounds(balance)]),
      ];
      const ledgerRows = [
        ['1200 Bank current account', ctx.money(evidence.ledger.bal('1200'))],
        ['1100 Trade debtors', ctx.money(evidence.ledger.bal('1100'))],
        ['2100 Trade creditors', ctx.money(-evidence.ledger.bal('2100'))],
        ['2112 Goods received not invoiced', ctx.money(-evidence.ledger.bal('2112'))],
      ];
      return `<h3>May bank statement</h3>
        ${table(['Date', 'Reference or description', 'Movement', 'Book evidence'], [
          ['1 May', 'Opening statement balance', pounds(MAY_STATEMENT.openingPence), 'April statement'],
          ...MAY_STATEMENT.movements.map(([date, reference, amount, id]) => [
            date, reference, pounds(amount), `<a href="${ctx.escape(ctx.audit(id))}">Journal ${ctx.escape(id)}</a>`,
          ]),
        ])}
        <h3>Trade ledger balances at 31 May</h3>
        ${table(['Schedule', 'Contact', 'Balance'], contactRows)}
        <h3>Close evidence</h3>
        <p>The Calder receipt <a href="${ctx.escape(ctx.audit('c-goods-accrual'))}">${ctx.escape(evidence.grniRef || 'GRN-0529')}</a> supports ${pounds(evidence.grni ?? 0)} of accepted goods received before month end. The corrected supplier invoice is still outstanding.</p>
        ${table(['General ledger account', 'Balance for review'], ledgerRows)}
        <div class="allocation-fields">
          <label>May bank closing balance (£) ${numberInput('bank')}</label>
          <label>Total trade debtors (£) ${numberInput('debtors')}</label>
          <label>Total trade creditors (£) ${numberInput('creditors')}</label>
          <label>Goods received not invoiced (£) ${numberInput('grni')}</label>
          <label>April cheque clearances <select name="timing" required>
            <option value="">Choose the treatment</option>
            <option value="already-posted">Match the May statement lines to the April book entries</option>
            <option value="post-again">Post both amounts again in May</option>
            <option value="ignore">Remove the April book entries</option>
          </select></label>
          <label>Controller decision <select name="approval" required>
            <option value="">Choose a decision</option>
            <option value="approved">Approve with the Calder accrual and payment hold documented</option>
            <option value="release">Approve and release payment for the original supplier invoice</option>
            <option value="wait">Hold the entire close until the corrected invoice arrives</option>
          </select></label>
        </div>`;
    },
    submit(ctx, data) {
      const { ledger, bank, bankMatched, debtors, creditors, grni, grniRef } = mayCloseEvidence(ctx);
      if (data.get('timing') !== 'already-posted') {
        return { error: 'Both cheques are already in the April books. Their May clearance does not create a new posting.' };
      }
      if (!bankMatched || bank !== toPence(ledger.bal('1200')) || ctx.pence(data.get('bank')) !== bank) {
        return { error: 'Recalculate the bank statement from its opening balance and all five movements. Check it against account 1200.' };
      }
      if (debtors.total !== toPence(ledger.bal('1100')) || ctx.pence(data.get('debtors')) !== debtors.total) {
        return { error: 'Add the receivables schedule and check it against account 1100.' };
      }
      if (creditors.total !== toPence(-ledger.bal('2100')) || ctx.pence(data.get('creditors')) !== creditors.total) {
        return { error: 'Add the payables schedule and check it against account 2100. The unbilled Calder receipt has its own account.' };
      }
      if (grni !== toPence(-ledger.bal('2112')) || ctx.pence(data.get('grni')) !== grni) {
        return { error: 'Check the value of the accepted goods on the Calder receipt and reconcile it to account 2112.' };
      }
      if (data.get('approval') !== 'approved') {
        return { error: 'Approve the close once the receipt is accrued and documented. The disputed original invoice stays off the payment run.' };
      }
      return { result: {
        summary: `May approved. Bank, trade debtors and trade creditors agree with their schedules. The ${ctx.money(grni / 100)} Calder accrual stays open pending the corrected invoice.`,
        approvedThrough: MAY_END,
        bankPence: bank,
        debtorsPence: debtors.total,
        creditorsPence: creditors.total,
        grniPence: grni,
        grniRef,
        bankStatementOpeningPence: MAY_STATEMENT.openingPence,
        followUp: 'Accounts payable to clear the accrual against the corrected invoice',
      } };
    },
  };

  const quarterVat = {
    id: 'quarter-vat',
    date: JUNE_END,
    title: 'Reconcile the April–June VAT return',
    role: 'Assistant accountant',
    module: 'VAT',
    summary: 'Check the transaction totals against the VAT control accounts and prepare a simulated nine-box return.',
    render(ctx) {
      const boxes = ctx.vat();
      const ledger = ctx.ledger(JUNE_END);
      const evidence = [
        ['2200 Output VAT control balance', ctx.money(-ledger.bal('2200'))],
        ['2201 Input VAT control balance', ctx.money(ledger.bal('2201'))],
        ['Net sales and other outputs in the VAT schedule', ctx.money(boxes[5])],
        ['Net purchases and other inputs in the VAT schedule', ctx.money(boxes[6])],
      ];
      return `<p>Kestrel Lane uses standard VAT accounting and trades domestically in this case. Its April–June return is due on 7 August 2026. Use the quarter control accounts and VAT schedule. Enter zero for the Northern Ireland–EU boxes, then calculate the total and the difference.</p>
        ${table(['Quarter evidence', 'Balance'], evidence)}
        ${table(['Box', 'Amount (£)'], VAT_BOXES.map((label, i) => [
          `<label for="campaign-vat-${i + 1}">Box ${i + 1} · ${label}</label>`,
          `<input id="campaign-vat-${i + 1}" name="box${i + 1}" inputmode="decimal" required>`,
        ]))}
        <div class="allocation-fields">
          <label>Box 5 direction <select name="direction" required>
            <option value="">Choose a direction</option>
            <option value="repayment">Repayment from HMRC</option>
            <option value="payment">Payment due to HMRC</option>
            <option value="nil">Nil balance</option>
          </select></label>
          <label>Calder input VAT evidence <select name="evidence" required>
            <option value="">Choose the supporting document</option>
            <option value="corrected-invoice">Corrected supplier VAT invoice</option>
            <option value="goods-receipt">Warehouse goods received note</option>
            <option value="supplier-payment">Bank payment record</option>
          </select></label>
        </div>
        <p><a href="${ctx.escape(ctx.audit('c-corrected-invoice'))}">Review the corrected Calder invoice posting</a>.</p>`;
    },
    submit(ctx, data) {
      const boxes = ctx.vat();
      const ledger = ctx.ledger(JUNE_END);
      if (toPence(boxes[0]) !== toPence(-ledger.bal('2200')) || toPence(boxes[3]) !== toPence(ledger.bal('2201'))) {
        return { error: 'The VAT schedule and ledger controls disagree. Review the tax coding and included postings before approving this return.' };
      }
      const mismatch = boxes.findIndex((value, i) => ctx.pence(data.get('box' + (i + 1))) !== toPence(value));
      if (mismatch !== -1) return { error: `Check Box ${mismatch + 1} again using the quarter evidence.` };
      const direction = boxes[2] < boxes[3] ? 'repayment' : boxes[2] > boxes[3] ? 'payment' : 'nil';
      if (data.get('direction') !== direction) {
        return { error: 'Compare the total VAT due with VAT reclaimed to determine who owes the difference.' };
      }
      if (data.get('evidence') !== 'corrected-invoice') {
        return { error: 'Use the corrected VAT invoice as evidence of input VAT. The delivery and payment records support the purchase but do not show the VAT charge.' };
      }
      return { result: {
        summary: direction === 'nil' ? 'The simulated VAT return reconciles to nil.'
          : `The simulated VAT return reconciles to a ${ctx.money(boxes[4])} ${direction === 'repayment' ? 'repayment from HMRC' : 'payment to HMRC'}.`,
        from: '2026-04-01',
        to: JUNE_END,
        due: '2026-08-07',
        boxes: [...boxes],
        direction,
        evidence: 'c-corrected-invoice',
      } };
    },
  };

  function boardFigures(ctx) {
    const april = ctx.ledger(APRIL_END).m;
    const may = ctx.range(MAY_START, MAY_END).m;
    const june = ctx.ledger(JUNE_END).m;
    const outflows = toPence(june.creditors + CASH_FORECAST.payrollAndTax + CASH_FORECAST.stockDeposit);
    const delayCash = toPence(june.bank) - outflows;
    return {
      april, may, june, delayCash,
      baseCash: delayCash + toPence(CASH_FORECAST.receipt),
      salesVariance: toPence(may.sales - MAY_BUDGET.sales),
      profitVariance: toPence(may.np - MAY_BUDGET.profitBeforeTax),
      cashAfterDeferral: delayCash + toPence(CASH_FORECAST.stockDeposit),
    };
  }

  const boardDecision = {
    id: 'board-decision',
    date: '2026-07-02',
    title: 'Recommend a cash action to the board',
    role: 'Management accountant',
    module: 'Management reporting',
    summary: 'Compare trading with the previous month and budget, then quantify the impact of a late customer payment.',
    render(ctx) {
      const { april, may, june } = boardFigures(ctx);
      return `<h3>Trading comparison</h3>
        ${table(['Measure', 'April actual', 'May actual', 'May budget'], [
          ['Sales', ctx.money(april.sales), ctx.money(may.sales), ctx.money(MAY_BUDGET.sales)],
          ['Profit before tax', ctx.money(april.np), ctx.money(may.np), ctx.money(MAY_BUDGET.profitBeforeTax)],
        ])}
        <h3>Cash to 9 July</h3>
        ${table(['Forecast item', 'Cash movement'], [
          ['Opening cash at June close', ctx.money(june.bank)],
          ['The Copper Kettle promises to pay the remaining May invoice balance', ctx.money(CASH_FORECAST.receipt)],
          ['Scheduled supplier run', ctx.money(-june.creditors)],
          ['Scheduled payroll and tax', ctx.money(-CASH_FORECAST.payrollAndTax)],
          ['Discretionary replenishment deposit', ctx.money(-CASH_FORECAST.stockDeposit)],
        ])}
        <p>Keep the scheduled supplier, payroll and tax payments in the forecast. The board can defer the replenishment deposit if the receipt slips. Enter negative figures with a minus sign.</p>
        <div class="allocation-fields">
          <label>May actual sales less May budget (£) ${numberInput('salesVariance')}</label>
          <label>Closing cash if customer pays on time (£) ${numberInput('baseCash')}</label>
          <label>Closing cash if customer payment slips past 9 July (£) ${numberInput('delayCash')}</label>
          <label>Action if payment slips <select name="decision" required>
            <option value="">Choose a recommendation</option>
            <option value="defer-deposit">Defer the replenishment deposit</option>
            <option value="skip-payroll">Delay the scheduled payroll and tax payments</option>
            <option value="unchanged">Keep all outflows unchanged</option>
          </select></label>
          <label>Note to directors <textarea name="rationale" required minlength="20" maxlength="500" rows="4" placeholder="Explain what changed, why the action helps, and who should follow up."></textarea></label>
        </div>`;
    },
    submit(ctx, data) {
      const figures = boardFigures(ctx);
      if (signedAmount(ctx, data.get('salesVariance')) !== figures.salesVariance) {
        return { error: 'Subtract the approved May sales budget from May actual sales.' };
      }
      if (signedAmount(ctx, data.get('baseCash')) !== figures.baseCash || signedAmount(ctx, data.get('delayCash')) !== figures.delayCash) {
        return { error: 'Start with June closing cash, subtract the planned payments and only include the customer receipt in the on-time scenario.' };
      }
      if (data.get('decision') !== 'defer-deposit') {
        return { error: 'Keep the committed supplier, payroll and tax payments as planned. Defer the discretionary deposit to avoid the forecast shortfall.' };
      }
      const rationale = String(data.get('rationale') || '').trim();
      if (rationale.length < 20 || rationale.length > 500) {
        return { error: 'Enter a short note for the directors explaining your recommendation and follow-up.' };
      }
      return { result: {
        summary: `Recommendation recorded. Deferring the stock deposit leaves forecast cash of ${ctx.money(figures.cashAfterDeferral / 100)} if the receipt is late.`,
        salesVariancePence: figures.salesVariance,
        profitVariancePence: figures.profitVariance,
        baseCashPence: figures.baseCash,
        delayCashPence: figures.delayCash,
        cashAfterDeferralPence: figures.cashAfterDeferral,
        decision: 'defer-deposit',
        rationale,
      } };
    },
  };

  window.kestrelReports = [mayClose, quarterVat, boardDecision];
})();
