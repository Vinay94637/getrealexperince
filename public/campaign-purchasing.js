(() => {
  const supplier = 'Calder Ceramics Ltd';
  const item = 'Stoneware serving bowl';
  const sku = 'SW-BOWL';
  const orderRef = 'PO-0526';
  const receiptRef = 'GRN-0529';
  const disputedInvoiceRef = 'CAL-437';
  const correctedInvoiceRef = 'CAL-437-R';
  const paymentRef = 'PAY-CAL-0608';
  const orderQty = 100;
  const unitPence = 2000;
  const receivedQty = 80;
  const vatRate = 20;
  const junePayment = { date: '2026-06-08', reference: paymentRef, pence: 192000 };

  function source(title, header, rows) {
    return `<section class="prose">
      <h3>${title}</h3>
      <div class="scroll"><table>
        <thead><tr>${header.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => '<tr>' + row.map(value => `<td>${value}</td>`).join('') + '</tr>').join('')}</tbody>
      </table></div>
    </section>`;
  }

  function fields(items) {
    return '<div class="allocation-fields">' + items.join('') + '</div>';
  }

  function amount(name, label) {
    return `<label>${label} <input name="${name}" inputmode="decimal" required></label>`;
  }

  function quantity(name, label) {
    return `<label>${label} <input name="${name}" type="number" min="0" step="1" required></label>`;
  }

  function choose(name, label, options) {
    return `<label>${label} <select name="${name}" required>
      <option value="">Choose</option>${options.map(([value, text]) => `<option value="${value}">${text}</option>`).join('')}
    </select></label>`;
  }

  function enterQuantity(data, name) {
    const value = String(data.get(name) ?? '').trim();
    return /^\d+$/.test(value) ? Number(value) : NaN;
  }

  function journal(id, date, title, kind, ref, type, lines, tax) {
    return {
      id: 'c-' + id, date, title, doc: { kind, ref }, party: supplier, type, inv: false, lines, ...(tax ? { tax } : {}),
    };
  }

  window.kestrelPurchasing = [
    {
      id: 'po', date: '2026-05-26', title: 'Register the approved purchase order', role: 'Purchasing assistant', module: 'Purchasing',
      summary: 'Create the order record the warehouse and accounts payable team will use to check the delivery and invoice.',
      render(ctx) {
        return source('Approved order ' + orderRef, ['Supplier', 'Item', 'Ordered', 'Unit cost before VAT', 'Approved by'], [
          [supplier, sku + ' · ' + item, orderQty, ctx.money(unitPence / 100), 'Purchasing manager'],
        ]) + fields([
          quantity('qty', 'Units ordered'),
          amount('net', 'Order total before VAT (£)'),
        ]) + '<p class="quiet">The approved order records the buying commitment. The stock and supplier ledger update when the later evidence supports a posting.</p>';
      },
      submit(ctx, data) {
        if (enterQuantity(data, 'qty') !== orderQty) return { error: 'Use the quantity on the approved purchase order.' };
        const netPence = ctx.pence(data.get('net'));
        if (netPence !== orderQty * unitPence) return { error: 'Multiply the ordered quantity by the unit cost before VAT.' };
        return { result: { summary: `Registered ${orderRef} for ${orderQty} units and ${ctx.money(netPence / 100)} before VAT.`,
          orderRef, supplier, sku, qtyOrdered: orderQty, unitPence, netPence } };
      },
    },
    {
      id: 'goods-receipt', date: '2026-05-29', title: 'Record a partial delivery', role: 'Warehouse assistant', module: 'Stock',
      summary: 'Use the warehouse count to record the units accepted and the balance still due from Calder.',
      render(ctx) {
        const order = ctx.get('po');
        return source('Warehouse evidence ' + receiptRef, ['Order', 'Item', 'Ordered', 'Accepted at goods-in', 'Delivery note'], [
          [order?.orderRef || orderRef, sku, order?.qtyOrdered || orderQty, receivedQty, 'The balance will follow separately.'],
        ]) + fields([
          quantity('received', 'Units accepted'),
          quantity('outstanding', 'Units still open on the order'),
        ]);
      },
      submit(ctx, data) {
        const order = ctx.get('po');
        if (!order) return { error: 'Register the approved purchase order first.' };
        const qtyReceived = enterQuantity(data, 'received');
        const qtyOutstanding = enterQuantity(data, 'outstanding');
        if (qtyReceived !== receivedQty) return { error: 'Use the accepted quantity on the warehouse evidence.' };
        if (qtyOutstanding !== order.qtyOrdered - qtyReceived) return { error: 'Subtract the accepted units from the order quantity to find the balance still open.' };
        return { result: { summary: `Recorded ${receiptRef} for ${qtyReceived} accepted units. ${qtyOutstanding} units remain open on ${order.orderRef}.`,
          orderRef: order.orderRef, receiptRef, supplier, sku, qtyReceived, qtyOutstanding, unitPence: order.unitPence } };
      },
    },
    {
      id: 'invoice-dispute', date: '2026-05-29', title: 'Review the supplier invoice against the delivery', role: 'Accounts payable clerk', module: 'Purchasing',
      summary: 'Compare the price and quantity across the purchase order, goods received note, and supplier invoice.',
      render(ctx) {
        const order = ctx.get('po');
        const receipt = ctx.get('goods-receipt');
        return source('Three-way match', ['Evidence', 'Reference', 'Quantity', 'Unit cost before VAT'], [
          ['Purchase order', orderRef, order?.qtyOrdered ?? 'Pending', ctx.money(unitPence / 100)],
          ['Goods received note', receiptRef, receipt?.qtyReceived ?? 'Pending', 'From linked order'],
          ['Supplier invoice', disputedInvoiceRef, orderQty, ctx.money(unitPence / 100)],
        ]) + fields([
          quantity('variance', 'Units billed above the quantity received'),
          choose('action', 'Invoice action', [
            ['hold', 'Hold for correction'],
            ['approve', 'Approve the full invoice'],
            ['pay-part', 'Release a partial payment against this invoice'],
          ]),
        ]);
      },
      submit(ctx, data) {
        const receipt = ctx.get('goods-receipt');
        if (!receipt) return { error: 'Record the goods received note first.' };
        const units = orderQty - receipt.qtyReceived;
        if (enterQuantity(data, 'variance') !== units) return { error: 'Compare the invoiced units with the quantity on the goods received note.' };
        if (data.get('action') !== 'hold') return { error: 'The invoice quantity exceeds the accepted delivery. Hold the invoice and ask Calder to correct it.' };
        return { result: { summary: `Held ${disputedInvoiceRef} and sent a simulated query to Calder for a corrected invoice for the accepted units.`,
          supplier, receiptRef, invoiceRef: disputedInvoiceRef, qtyDisputed: units, status: 'held' } };
      },
    },
    {
      id: 'goods-accrual', date: '2026-05-31', title: 'Accrue the goods received before close', role: 'Assistant accountant', module: 'Month end',
      summary: 'Record the accepted bowls as closing stock and recognise the amount owed before the corrected invoice arrives.',
      render(ctx) {
        const receipt = ctx.get('goods-receipt');
        return source('May cut-off evidence', ['Receipt', 'Units in stock at close', 'Cost per unit', 'Invoice position'], [
          [receiptRef, receipt?.qtyReceived ?? 'Pending', ctx.money(unitPence / 100), disputedInvoiceRef + ' held for correction'],
        ]) + '<p class="quiet">Kestrel Lane records accepted stock at cost and uses account 2112 for goods received before a valid supplier invoice arrives. Record input VAT when the corrected VAT invoice is posted.</p>' + fields([
          choose('debit', 'Debit account', [
            ['1001', '1001 Stock'],
            ['5000', '5000 Purchases'],
            ['2201', '2201 VAT on purchases'],
          ]),
          choose('credit', 'Credit account', [
            ['2100', '2100 Trade creditors'],
            ['2112', '2112 Goods received not invoiced'],
            ['1200', '1200 Bank current account'],
          ]),
          amount('net', 'Accrual before VAT (£)'),
        ]);
      },
      submit(ctx, data) {
        const receipt = ctx.get('goods-receipt');
        const dispute = ctx.get('invoice-dispute');
        if (!receipt || dispute?.status !== 'held') return { error: 'Complete the goods received note and invoice review first.' };
        const netPence = ctx.pence(data.get('net'));
        if (netPence !== receipt.qtyReceived * receipt.unitPence) return { error: 'Use the accepted quantity at the approved unit cost before VAT.' };
        if (data.get('debit') !== '1001' || data.get('credit') !== '2112') {
          return { error: 'Debit stock for the bowls on hand and credit goods received not invoiced for the accrued amount.' };
        }
        const net = netPence / 100;
        return {
          result: { summary: `Accrued ${ctx.money(net)} at 31 May against ${receiptRef}.`, supplier, receiptRef, netPence, qtyReceived: receipt.qtyReceived },
          journals: [journal('goods-accrual', '2026-05-31', 'Accrue Calder stock received', 'Goods received accrual', receiptRef, 'JD', [
            ['1001', net, 0], ['2112', 0, net],
          ])],
        };
      },
    },
    {
      id: 'corrected-invoice', date: '2026-06-02', title: 'Post the corrected invoice and clear the accrual', role: 'Accounts payable clerk', module: 'Purchasing',
      summary: 'Use the corrected invoice for the delivered quantity. Clear the May accrual as you recognise the invoice and input VAT.',
      render(ctx) {
        const receipt = ctx.get('goods-receipt');
        return source('Corrected supplier VAT invoice', ['Invoice', 'Receipt', 'Billed units', 'Unit cost before VAT', 'VAT rate', 'Payment date'], [
          [correctedInvoiceRef, receiptRef, receipt?.qtyReceived ?? receivedQty, ctx.money(unitPence / 100), vatRate + '%', '8 June 2026'],
        ]) + `<p class="quiet">This invoice replaces the held invoice ${disputedInvoiceRef}. The undelivered units remain open on the purchase order.</p>` + fields([
          choose('net-account', 'Account to debit for the net amount', [
            ['1001', '1001 Stock'],
            ['5000', '5000 Purchases'],
            ['2112', '2112 Goods received not invoiced'],
          ]),
          amount('net', 'Net amount (£)'),
          amount('vat', 'Input VAT (£)'),
          amount('gross', 'Trade creditors credit (£)'),
        ]);
      },
      submit(ctx, data) {
        const accrual = ctx.get('goods-accrual');
        if (!accrual) return { error: 'Post the May goods received accrual first.' };
        if (data.get('net-account') !== '2112') return { error: 'Debit the May accrual account so the corrected invoice clears the existing liability and leaves stock at its recorded cost.' };
        const netPence = ctx.pence(data.get('net'));
        const vatPence = ctx.pence(data.get('vat'));
        const grossPence = ctx.pence(data.get('gross'));
        if (netPence !== accrual.netPence) return { error: 'The corrected net invoice should match the accrued cost of the accepted units.' };
        if (vatPence !== netPence * vatRate / 100) return { error: 'Apply the standard VAT rate shown on the corrected invoice.' };
        if (grossPence !== netPence + vatPence) return { error: 'Add net and VAT to calculate the credit to Calder’s trade creditors account.' };
        const net = netPence / 100;
        const vat = vatPence / 100;
        const gross = grossPence / 100;
        return {
          result: { summary: `Posted ${correctedInvoiceRef} for ${ctx.money(gross)} and cleared the May accrual.`,
            supplier, receiptRef, invoiceRef: correctedInvoiceRef, netPence, vatPence, grossPence, status: 'approved' },
          journals: [journal('corrected-invoice', '2026-06-02', 'Post corrected Calder supplier invoice', 'Supplier VAT invoice',
            correctedInvoiceRef, 'PI', [['2112', net, 0], ['2201', vat, 0], ['2100', 0, gross]],
            { code: 'T1', net, vat, side: 'purchase' })],
        };
      },
    },
    {
      id: 'supplier-payment', date: '2026-06-08', title: 'Release the approved supplier payment', role: 'Finance manager', module: 'Payables',
      summary: 'Review the payment proposal. Release the amount due on the corrected invoice and record the allocation to Calder.',
      render(ctx) {
        const invoice = ctx.get('corrected-invoice');
        return source('Simulated payment proposal', ['Invoice', 'Evidence', 'Review status'], [
          [disputedInvoiceRef, 'Invoiced units exceeded the delivery', 'Held and replaced'],
          [correctedInvoiceRef, receiptRef + ' · ' + (invoice ? ctx.money(invoice.grossPence / 100) : 'Awaiting review'), 'Approved for payment on 8 June'],
        ]) + fields([
          choose('invoice', 'Invoice to pay', [[disputedInvoiceRef, disputedInvoiceRef], [correctedInvoiceRef, correctedInvoiceRef]]),
          amount('gross', 'Payment amount (£)'),
        ]) + `<p class="quiet">The simulated payment uses reference ${paymentRef}. The entry reduces Calder’s trade creditors balance and the bank ledger.</p>`;
      },
      submit(ctx, data) {
        const invoice = ctx.get('corrected-invoice');
        if (invoice?.status !== 'approved') return { error: 'Post and approve the corrected supplier invoice first.' };
        if (data.get('invoice') !== invoice.invoiceRef) return { error: 'Release payment against the approved corrected invoice.' };
        const pence = ctx.pence(data.get('gross'));
        if (pence !== invoice.grossPence) return { error: 'Use the approved invoice’s outstanding gross balance.' };
        const gross = pence / 100;
        return {
          result: { summary: `Released the simulated ${ctx.money(gross)} payment against ${invoice.invoiceRef}.`,
            supplier, invoiceRef: invoice.invoiceRef, invoiceJournalId: 'c-corrected-invoice', paymentRef, pence },
          journals: [journal('supplier-payment', junePayment.date, 'Pay approved Calder supplier invoice', 'Approved supplier payment', paymentRef,
            'PP', [['2100', gross, 0], ['1200', 0, gross]])],
          allocations: [{ debit: 'c-corrected-invoice', credit: 'c-supplier-payment', pence, date: junePayment.date }],
        };
      },
    },
    {
      id: 'supplier-bank-match', date: '2026-06-09', title: 'Match the payment to the June statement', role: 'Bank reconciliation clerk', module: 'Bank',
      summary: 'Use the bank’s statement advice to tie the cash movement to the independently recorded payment.',
      render(ctx) {
        const payments = ctx.journals('2026-06-09').filter(entry => entry.lines.some(([code, , credit]) => code === '1200' && credit));
        const options = payments.map(entry => [
          ctx.escape(entry.id),
          ctx.escape(entry.date + ' · ' + entry.doc.ref + ' · ' + entry.title),
        ]);
        return source('Northern Counties Bank statement advice', ['Posting date', 'Payee', 'Reference', 'Money out'], [
          ['8 June 2026', supplier, junePayment.reference, ctx.money(junePayment.pence / 100)],
        ]) + fields([
          choose('journal', 'Ledger payment to match', options),
          amount('amount', 'Statement amount out (£)'),
        ]);
      },
      submit(ctx, data) {
        const journalId = data.get('journal');
        const payment = ctx.journals('2026-06-09').find(entry => entry.id === journalId);
        const paidOut = payment?.lines.reduce((total, [code, , credit]) => total + (code === '1200' ? Math.round(credit * 100) : 0), 0);
        if (payment?.date !== junePayment.date || payment?.doc.ref !== junePayment.reference ||
            payment?.party !== supplier || paidOut !== junePayment.pence) {
          return { error: 'Match the ledger payment using the bank statement date, supplier, reference and amount.' };
        }
        if (ctx.pence(data.get('amount')) !== junePayment.pence) return { error: 'Enter the amount shown in the statement’s money out column.' };
        return { result: { summary: `Matched Calder’s ${ctx.money(junePayment.pence / 100)} payment to the 8 June bank statement item.`,
          supplier, journalId, statementRef: junePayment.reference, pence: junePayment.pence } };
      },
    },
  ];
})();
