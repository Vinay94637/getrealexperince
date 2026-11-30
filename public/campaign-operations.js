(() => {
  const customer = 'The Copper Kettle';
  const invoice = 'c-may-sales-invoice';
  const invoiceRef = 'MAY-INV-006';
  const receiptRef = 'FP-MAY-COPPER-0522';
  const creditRef = 'MAY-CN-002';

  function source(title, rows) {
    return `<div class="doc"><h3>${title}</h3><dl>${rows.map(([label, value]) =>
      `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl></div>`;
  }

  function amount(name, label, inputmode = 'decimal') {
    return `<label>${label}<input name="${name}" inputmode="${inputmode}" required></label>`;
  }

  function choice(name, label, options) {
    return `<label>${label}<select name="${name}" required><option value="">Choose one</option>${options.map(([value, text]) =>
      `<option value="${value}">${text}</option>`).join('')}</select></label>`;
  }

  function fields(...controls) {
    return `<div class="allocation-fields">${controls.join('')}</div>`;
  }

  function posting(id, date, title, kind, ref, lines, details = {}) {
    return { id: 'c-' + id, date, title, doc: { kind, ref }, lines, ...details };
  }

  window.kestrelOperations = [
    {
      id: 'may-credit-check',
      date: '2026-05-05',
      title: 'Review the Copper Kettle order',
      role: 'Credit controller',
      module: 'Sales',
      summary: 'Check the customer’s credit limit before releasing a new trade order.',
      render(ctx) {
        const balance = ctx.ledger('2026-04-30').party(customer);
        return source('Sales order SO-0505', [
          ['Customer', customer], ['Requested quantity', '50 premium stoneware sets at £100 net each'],
          ['VAT rate', '20%'], ['Credit limit', '£10,000'],
          ['Outstanding balance at April close', ctx.money(balance)],
        ]) + '<p>Credit policy includes open invoices and the gross value of any order you release. Hold orders that would take the customer over their limit.</p>' +
          fields(amount('exposure', 'Exposure after order (£)'),
            choice('decision', 'Order decision', [['release', 'Release'], ['hold', 'Hold and ask Sales to revise'], ['write-off', 'Write off the existing balance']]));
      },
      submit(ctx, data) {
        const balance = ctx.ledger('2026-04-30').party(customer);
        if (ctx.pence(data.get('exposure')) !== Math.round(balance * 100) + 600000) {
          return { error: 'Add the open April balance to the value of the entire order including VAT.' };
        }
        if (data.get('decision') !== 'hold') return { error: 'The full order would take this account over the approved credit limit.' };
        return { result: { summary: 'Held SO-0505. Sales obtained an amended order for 45 boxes, leaving £400 in credit headroom.' } };
      },
    },
    {
      id: 'may-despatch',
      date: '2026-05-07',
      title: 'Release and despatch the amended order',
      role: 'Sales ledger assistant',
      module: 'Inventory',
      summary: 'Match the revised order to the signed delivery note and relieve stock at cost.',
      render() {
        return source('Signed delivery note DN-0507', [
          ['Order', 'SO-0505, approved revision'], ['Customer', customer], ['Item', 'DIN-STONE, premium stoneware set'],
          ['Saleable opening lot', '50 boxed sets at £40 per set'], ['Boxes ordered and delivered', '45'],
        ]) + '<p>Use the warehouse lot cost to relieve stock on despatch. Billing follows separately after Finance receives this note.</p>' +
          fields(amount('units', 'Units despatched', 'numeric'), amount('cost', 'Inventory cost released (£)'));
      },
      submit(ctx, data) {
        if (String(data.get('units') || '').trim() !== '45') return { error: 'Use the quantity on signed delivery note DN-0507.' };
        if (ctx.pence(data.get('cost')) !== 180000) return { error: 'Multiply 45 boxes by the warehouse lot cost of £40 per box.' };
        return {
          result: { summary: 'Despatched 45 sets. Recorded £1,800 in cost of sales and removed it from stock.',
            stock: { product: 'DIN-STONE', quantity: -45, costPence: -180000, quarantine: 0 } },
          journals: [posting('may-despatch', '2026-05-07', 'Cost of Copper Kettle delivery', 'Signed delivery note', 'DN-0507',
            [['5001', 1800, 0], ['1001', 0, 1800]], { type: 'JD' })],
        };
      },
    },
    {
      id: 'may-sales-invoice',
      date: '2026-05-08',
      title: 'Raise the invoice from the delivery note',
      role: 'Sales ledger assistant',
      module: 'Sales',
      summary: 'Bill for the quantity actually shipped on the approved order.',
      render() {
        return source('Invoice worksheet for MAY-INV-006', [
          ['Customer', customer], ['Signed delivery note', 'DN-0507'], ['Agreed unit price', '£100 net'],
          ['Standard VAT', '20%'], ['Credit terms', '30 days from invoice date'],
        ]) + '<p>Use the approved 45-box despatch to calculate the customer invoice.</p>' +
          fields(amount('net', 'Sales before VAT (£)'), amount('vat', 'Output VAT (£)'), amount('gross', 'Total due (£)'));
      },
      submit(ctx, data) {
        if (ctx.pence(data.get('net')) !== 450000 || ctx.pence(data.get('vat')) !== 90000 || ctx.pence(data.get('gross')) !== 540000) {
          return { error: 'Invoice the 45 boxes from the delivery note at £100 each, then add VAT at 20%.' };
        }
        return {
          result: { summary: 'Posted MAY-INV-006 for £5,400 including VAT. It is due on 7 June.' },
          journals: [posting('may-sales-invoice', '2026-05-08', 'Copper Kettle stoneware invoice', 'Sales invoice', invoiceRef,
            [['1100', 5400, 0], ['4000', 0, 4500], ['2200', 0, 900]], {
              party: customer, type: 'SI', inv: true, tax: { code: 'T1', net: 4500, vat: 900, side: 'sale' },
            })],
        };
      },
    },
    {
      id: 'may-return',
      date: '2026-05-19',
      title: 'Process damaged returns',
      role: 'Sales ledger assistant',
      module: 'Sales',
      summary: 'Credit the correct invoice and handle damaged stock according to the returns report.',
      render() {
        return source('Returns report RET-0519', [
          ['Customer', customer], ['Original invoice', invoiceRef],
          ['Returned boxes', '3 at the invoiced price of £100 net each'], ['Inspection', 'Broken and unsaleable. No recoverable value.'],
          ['Approved credit note', creditRef],
        ]) + '<p>Credit the customer for the boxes returned using the invoice VAT rate. Record where those boxes belong before the warehouse disposes of them.</p>' +
          fields(amount('net', 'Credit before VAT (£)'), amount('vat', 'VAT to credit (£)'), amount('gross', 'Total credit (£)'),
            choice('decision', 'Stock disposition', [['restock', 'Return to saleable stock'], ['quarantine', 'Quarantine at zero value']]));
      },
      submit(ctx, data) {
        if (ctx.pence(data.get('net')) !== 30000 || ctx.pence(data.get('vat')) !== 6000 || ctx.pence(data.get('gross')) !== 36000) {
          return { error: 'Use 3 boxes at the original sales price plus 20% VAT.' };
        }
        if (data.get('decision') !== 'quarantine') return { error: 'The inspection says these items are unsaleable and have no recoverable value.' };
        return {
          result: { summary: 'Applied the £360 credit to MAY-INV-006. Moved three damaged sets to quarantine at zero value.',
            stock: { product: 'DIN-STONE', quantity: 0, costPence: 0, quarantine: 3 } },
          journals: [posting('may-return', '2026-05-19', 'Copper Kettle credit for damaged returns', 'Sales credit note', creditRef,
            [['1100', 0, 360], ['4000', 300, 0], ['2200', 60, 0]], {
              party: customer, type: 'SC', inv: true, tax: { code: 'T1', net: -300, vat: -60, side: 'sale' },
            })],
          allocations: [{ debit: invoice, credit: 'c-may-return', pence: 36000, date: '2026-05-19' }],
        };
      },
    },
    {
      id: 'may-receipt',
      date: '2026-05-22',
      title: 'Allocate a partial customer receipt',
      role: 'Credit controller',
      module: 'Sales',
      summary: 'Use the incoming remittance to distinguish this cash receipt from prior invoices.',
      render(ctx) {
        return source('Customer remittance dated 22 May', [
          ['Payer', customer], ['Bank reference', receiptRef], ['Payment received', '£2,000'],
          ['Payment instruction', `Part payment of <a href="${ctx.escape(ctx.audit(invoice))}">${invoiceRef}</a> after applying ${creditRef}`],
        ]) + '<p>Apply the payment to the invoice named on the remittance. Calculate how much remains on that invoice alone.</p>' +
          fields(amount('amount', 'Cash received (£)'), choice('invoice', 'Invoice to allocate against', [
            ['t25', 'INV-0005, April invoice'], [invoice, 'MAY-INV-006, May invoice'],
          ]), amount('remaining', 'Remaining invoice balance (£)'));
      },
      submit(ctx, data) {
        if (ctx.pence(data.get('amount')) !== 200000) return { error: 'Record the amount the customer sent, not the full invoice balance.' };
        if (data.get('invoice') !== invoice) return { error: 'The remittance names the May invoice. Leave the April invoice open.' };
        if (ctx.pence(data.get('remaining')) !== 304000) return { error: 'Start with £5,400 and subtract both the credit note and this receipt.' };
        return {
          result: { summary: 'Allocated the £2,000 receipt. MAY-INV-006 has £3,040 left to collect.' },
          journals: [posting('may-receipt', '2026-05-22', 'Copper Kettle partial payment', 'Customer receipt', receiptRef,
            [['1200', 2000, 0], ['1100', 0, 2000]], { party: customer, type: 'SR' })],
          allocations: [{ debit: invoice, credit: 'c-may-receipt', pence: 200000, date: '2026-05-22' }],
        };
      },
    },
    {
      id: 'may-paye',
      date: '2026-05-22',
      title: 'Settle the April payroll liability',
      role: 'Payroll assistant',
      module: 'Payroll',
      summary: 'Record the approved payment of a liability already posted in April.',
      render(ctx) {
        const liability = -ctx.ledger('2026-04-30').bal('2210');
        return source('Approved HMRC payment instruction', [
          ['Reference', 'HMRC-PAYE-APRIL'], ['Period settled', 'April 2026'],
          ['April closing PAYE and NI payable', ctx.money(liability)], ['Bank date', '22 May 2026'],
        ]) + '<p>Use the approved payment to clear the April liability.</p>' +
          fields(amount('amount', 'Payment (£)'), choice('debit', 'Account to debit', [
            ['7000', '7000 Wages and salaries'], ['2210', '2210 PAYE and NI payable'], ['7006', '7006 Employer’s NI'],
          ]));
      },
      submit(ctx, data) {
        if (ctx.pence(data.get('amount')) !== 152000 || data.get('debit') !== '2210') {
          return { error: 'Clear the £1,520 already credited to PAYE and NI payable in April.' };
        }
        return {
          result: { summary: 'Settled £1,520 of April PAYE and NI through the bank. The payment clears the liability.' },
          journals: [posting('may-paye', '2026-05-22', 'Settle April PAYE and NI', 'Payroll liability payment', 'HMRC-PAYE-APRIL',
            [['2210', 1520, 0], ['1200', 0, 1520]], { type: 'BP' })],
        };
      },
    },
    {
      id: 'may-payroll',
      date: '2026-05-29',
      title: 'Post the approved May payroll',
      role: 'Payroll assistant',
      module: 'Payroll',
      summary: 'Reconcile payroll costs, employee deductions, the bank payment and liabilities.',
      render() {
        return source('Approved payroll bureau summary', [
          ['Period', 'May 2026'], ['Gross wages', '£5,400'], ['Employee PAYE and NI deductions', '£1,050'],
          ['Employer’s NI', '£540'], ['Payment reference', 'BACS-PAYROLL-MAY'],
        ]) + '<p>Use the approved bureau totals. Calculate the bank payment and the amount to carry as PAYE and NI payable.</p>' +
          fields(amount('net', 'Net wages paid (£)'), amount('liability', 'PAYE and NI payable (£)'));
      },
      submit(ctx, data) {
        if (ctx.pence(data.get('net')) !== 435000) return { error: 'Net wages are gross wages less the deductions withheld from staff.' };
        if (ctx.pence(data.get('liability')) !== 159000) return { error: 'The liability includes employee deductions and the employer’s NI.' };
        return {
          result: { summary: 'Posted £5,940 in payroll costs, £4,350 from the bank and £1,590 payable to HMRC.' },
          journals: [posting('may-payroll', '2026-05-29', 'May payroll and employer NI', 'Payroll bureau report', 'BACS-PAYROLL-MAY',
            [['7000', 5400, 0], ['7006', 540, 0], ['1200', 0, 4350], ['2210', 0, 1590]], { type: 'JD' })],
        };
      },
    },
    {
      id: 'may-depreciation',
      date: '2026-05-30',
      title: 'Update the fixed-asset register',
      role: 'Assistant accountant',
      module: 'Fixed assets',
      summary: 'Calculate May’s charge and pass closing carrying values to the month-end reviewer.',
      render() {
        return source('Opening fixed-asset register', [
          ['Delivery van', 'Cost £12,000 · 4 years · opening accumulated depreciation £250'],
          ['Office equipment', 'Cost £3,000 · 5 years · opening accumulated depreciation £50'],
          ['Depreciation policy', 'Straight line, monthly, zero residual value'],
          ['May additions and disposals', 'None'],
        ]) + '<p>Calculate each asset’s monthly charge and the combined net book value after May depreciation.</p>' +
          fields(amount('van', 'Van depreciation (£)'), amount('equipment', 'Equipment depreciation (£)'), amount('netBook', 'Closing net book value (£)'));
      },
      submit(ctx, data) {
        if (ctx.pence(data.get('van')) !== 25000 || ctx.pence(data.get('equipment')) !== 5000) {
          return { error: 'Divide the cost by the number of months over which each asset is depreciated.' };
        }
        if (ctx.pence(data.get('netBook')) !== 1440000) return { error: 'Subtract both April and May accumulated depreciation from the original costs.' };
        return {
          result: { summary: 'Posted £300 depreciation. The register carries the van at £11,500 and equipment at £2,900, totalling £14,400.',
            assetValues: { vanPence: 1150000, equipmentPence: 290000 } },
          journals: [posting('may-depreciation', '2026-05-30', 'May depreciation on fixed assets', 'Fixed-asset register', 'FA-MAY-2026',
            [['8000', 300, 0], ['0051', 0, 250], ['0031', 0, 50]], { type: 'JD' })],
        };
      },
    },
  ];
})();
