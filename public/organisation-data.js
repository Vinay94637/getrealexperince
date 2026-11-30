/* Deterministic fictional source documents for the regional organisation workbench.
   These records describe the source packet, independently of a learner's posted ledger. */
(() => {
  const pad = (value, length = 3) => String(value).padStart(length, '0');
  const addDays = (date, days) => {
    const day = new Date(date + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + days);
    return day.toISOString().slice(0, 10);
  };
  const asOf = '2026-08-31';
  const openingBankPence = 125000000;
  const siteNames = ['Northbridge', 'Eastmere', 'Westhaven', 'Southfield', 'Central Park', 'Riverside'];
  const sites = siteNames.map((name, i) => ({
    id: 'site-' + pad(i + 1), code: 'KL' + pad(i + 1, 2), name: name + ' distribution centre',
    address: `${i + 1} Example Depot Way, ${name}, fictional UK address`,
    phone: '01632 960' + pad(i + 1), email: 'site' + (i + 1) + '@kestrel-lane.example.invalid',
  }));
  const departmentDefinitions = [
    ['sales', 'Sales and customer service', 'Sales director', 'Sales account manager'],
    ['purchasing', 'Purchasing', 'Purchasing director', 'Purchasing coordinator'],
    ['finance', 'Finance and accounts', 'Financial controller', 'Accounts assistant'],
    ['warehouse', 'Warehouse and stock', 'Head of warehousing', 'Stock and goods-in clerk'],
    ['logistics', 'Transport and logistics', 'Logistics director', 'Despatch coordinator'],
    ['credit', 'Credit control', 'Credit control manager', 'Credit controller'],
    ['people', 'People and payroll', 'People director', 'Payroll and people administrator'],
    ['management', 'Management and operations', 'Operations director', 'Operations analyst'],
  ];
  const departments = departmentDefinitions.map(([key, name, headRole, role], i) => ({
    id: 'dept-' + key, code: 'D' + pad(i + 1, 2), name, headRole, role, costCentre: 'CC' + pad((i + 1) * 10),
  }));
  const firstNames = ['Avery', 'Blair', 'Casey', 'Dara', 'Ellis', 'Frankie', 'Georgie', 'Harper',
    'Indy', 'Jamie', 'Kit', 'Logan', 'Morgan', 'Nico', 'Oakley', 'Parker', 'Quinn', 'Riley',
    'Sasha', 'Taylor', 'Val', 'Winter', 'Alex', 'Robin'];
  const lastNames = ['Bennett', 'Clarke', 'Dawson', 'Ellery', 'Finch', 'Hayes', 'Mercer', 'Nair', 'Reed', 'Shaw'];
  const staff = Array.from({ length: 240 }, (_, i) => {
    const department = departments[Math.floor(i / sites.length) % departments.length];
    const firstName = firstNames[i % firstNames.length], lastName = lastNames[Math.floor(i / firstNames.length)];
    const annualSalaryPence = 3000000 + (i % 7) * 150000 + (Math.floor(i / 48) === 0 ? 1800000 : 0);
    return { id: 'staff-' + pad(i + 1), employeeNumber: 'KL' + pad(i + 1, 4), firstName, lastName,
      name: firstName + ' ' + lastName, siteId: sites[i % sites.length].id, departmentId: department.id,
      role: i < 48 ? department.headRole : department.role,
      email: 'employee' + pad(i + 1) + '@kestrel-lane.example.invalid', phone: '01632 960' + pad(100 + i),
      annualSalaryPence, monthlyGrossPence: Math.round(annualSalaryPence / 12),
    };
  });
  for (const department of departments) {
    department.headId = staff.find(person => person.departmentId === department.id).id;
  }
  for (const site of sites) {
    site.managerId = staff.find(person => person.siteId === site.id && person.departmentId === 'dept-management').id;
  }
  const owner = (siteId, departmentId, offset = 0) => {
    const people = staff.filter(person => person.siteId === siteId && person.departmentId === departmentId);
    return people[offset % people.length].id;
  };
  const customerPrefixes = ['Alder', 'Birch', 'Cedar', 'Elm', 'Hazel', 'Juniper', 'Larch', 'Maple', 'Oak', 'Rowan', 'Willow', 'Yew'];
  const customerSuffixes = ['Home Store', 'Garden Centre', 'Interiors', 'Kitchen Shop', 'Living',
    'Retail Co', 'Housewares', 'Market Hall', 'Table and Home', 'Independent Stores'];
  const customers = Array.from({ length: 120 }, (_, i) => {
    const site = sites[i % sites.length];
    return { id: 'customer-' + pad(i + 1), code: 'C' + pad(i + 1, 4),
      name: customerPrefixes[i % 12] + ' ' + customerSuffixes[Math.floor(i / 12)],
      contact: firstNames[(i + 7) % 24] + ' ' + lastNames[(i + 3) % 10],
      email: 'accounts@customer-' + pad(i + 1) + '.example.invalid', phone: '01632 960' + pad(400 + i),
      address: `${i + 11} Example Retail Street, ${siteNames[i % 6]}, fictional UK address`,
      vatNumber: 'SIM-C-VAT-' + pad(i + 1, 6), siteId: site.id, departmentId: 'dept-sales',
      ownerId: owner(site.id, 'dept-sales', i), termsDays: [14, 30, 30, 30][i % 4],
      creditLimitPence: 2000000 + (i % 8) * 1000000, currency: 'GBP',
    };
  });
  const supplierPrefixes = ['Acorn', 'Beacon', 'Calder', 'Dovetail', 'Evergreen', 'Fern', 'Granite', 'Hearth',
    'Ivory', 'Kingswell', 'Linden', 'Moorland', 'Northstar', 'Orchard', 'Pennine', 'Quayside'];
  const supplierSuffixes = ['Homeware Manufacturing Ltd', 'Trade Supplies Ltd', 'Wholesale Products Ltd'];
  const suppliers = Array.from({ length: 48 }, (_, i) => {
    const site = sites[i % sites.length];
    return { id: 'supplier-' + pad(i + 1), code: 'S' + pad(i + 1, 4),
      name: supplierPrefixes[i % 16] + ' ' + supplierSuffixes[Math.floor(i / 16)],
      contact: firstNames[(i + 11) % 24] + ' ' + lastNames[(i + 5) % 10],
      email: 'accounts@supplier-' + pad(i + 1) + '.example.invalid', phone: '01632 960' + pad(600 + i),
      address: `${i + 101} Example Manufacturing Road, fictional UK address`,
      vatNumber: 'SIM-S-VAT-' + pad(i + 1, 6), siteId: site.id, departmentId: 'dept-purchasing',
      ownerId: owner(site.id, 'dept-purchasing', i), termsDays: [14, 30, 30, 7][i % 4], currency: 'GBP',
    };
  });
  const productNames = ['Dinner plate set', 'Side plate set', 'Stoneware mug set', 'Serving bowl',
    'Salad bowl', 'Water jug', 'Table linen pack', 'Tea towel pack', 'Cushion cover pair', 'Storage jar set',
    'Kitchen utensil set', 'Chopping board', 'Planter pair', 'Candle holder set', 'Bathroom accessory set', 'Door mat'];
  const finishes = ['Natural', 'Slate', 'Olive', 'Terracotta', 'Ivory', 'Midnight'];
  const categories = ['Ceramics', 'Tableware', 'Textiles', 'Storage', 'Kitchen', 'Home accessories'];
  const products = Array.from({ length: 96 }, (_, i) => {
    const unitCostPence = 1250 + (i % 16) * 175 + Math.floor(i / 16) * 95;
    const unitPricePence = Math.round(unitCostPence * (1.55 + (i % 4) * 0.05) / 5) * 5;
    const openingStock = 500 + (i % 17) * 25;
    return { id: 'product-' + pad(i + 1), sku: 'KL-' + pad(i + 1, 4),
      name: finishes[Math.floor(i / 16)] + ' ' + productNames[i % 16], category: categories[i % categories.length],
      supplierId: suppliers[(i * 5) % suppliers.length].id,
      nominalCode: '5000', purchaseNominalCode: '5000', salesNominalCode: '4000',
      netPence: unitCostPence, unitCostPence, unitPricePence, vatRate: 20, taxCode: 'T1',
      openingStock, stock: openingStock, reorderLevel: 100,
    };
  });
  const nominals = [
    { code: '1001', name: 'Stock', kind: 'asset' },
    { code: '1100', name: 'Trade debtors', kind: 'asset' },
    { code: '1200', name: 'Bank current account', kind: 'asset' },
    { code: '2100', name: 'Trade creditors', kind: 'liability' },
    { code: '2200', name: 'VAT on sales', kind: 'liability' },
    { code: '2201', name: 'VAT on purchases', kind: 'asset' },
    { code: '3000', name: 'Share capital and opening funding', kind: 'equity' },
    { code: '4000', name: 'Homeware sales', kind: 'sales' },
    { code: '5000', name: 'Goods bought for resale', kind: 'expense' },
    { code: '6100', name: 'Warehouse consumables', kind: 'expense' },
    { code: '7000', name: 'Wages and salaries', kind: 'expense' },
    { code: '7100', name: 'Premises costs', kind: 'expense' },
    { code: '7300', name: 'Transport and distribution costs', kind: 'expense' },
    { code: '7901', name: 'Bank charges', kind: 'expense' },
  ];
  const invoices = [], purchaseOrders = [], goodsReceipts = [], customerOrders = [], despatches = [];
  function invoice(type, sequence, globalIndex) {
    const sale = type === 'sales';
    const party = sale ? customers[(sequence * 17) % customers.length] : suppliers[sequence % suppliers.length];
    const date = '2026-07-' + pad(1 + ((sequence * 7 + (sale ? 0 : 3)) % 31), 2);
    const departmentId = sale ? 'dept-sales' : 'dept-purchasing';
    const siteId = party.siteId;
    const invoiceId = 'org-' + (sale ? 'si-' : 'pi-') + pad(sequence + 1, 4);
    const reference = (sale ? 'SI-2607-' : 'PI-2607-') + pad(sequence + 1, 4);
    const orderId = 'org-' + (sale ? 'so-' : 'po-') + pad(sequence + 1, 4);
    const deliveryId = 'org-' + (sale ? 'dn-' : 'grn-') + pad(sequence + 1, 4);
    const orderReference = (sale ? 'SO-2607-' : 'PO-2607-') + pad(sequence + 1, 4);
    const deliveryReference = (sale ? 'DN-2607-' : 'GRN-2607-') + pad(sequence + 1, 4);
    const available = sale ? products : products.filter(product => product.supplierId === party.id);
    const lineCount = sale ? 1 + (sequence % 4) : 1 + (sequence % 2);
    const lines = Array.from({ length: lineCount }, (_, lineIndex) => {
      const product = available[(sequence * 13 + lineIndex * 7) % available.length];
      const quantity = sale ? 4 + ((sequence * 3 + lineIndex * 5) % 38) : 24 + ((sequence * 3 + lineIndex * 7) % 56);
      const unitPence = sale ? product.unitPricePence : product.unitCostPence;
      const netPence = quantity * unitPence, vatPence = Math.round(netPence / 5);
      return { id: invoiceId + '-line-' + (lineIndex + 1), productId: product.id, sku: product.sku,
        description: product.name, quantity, unitPence, unitNetPence: unitPence,
        nominalCode: sale ? '4000' : '5000', taxCode: 'T1', vatRate: 20,
        netPence, vatPence, grossPence: netPence + vatPence };
    });
    const netPence = lines.reduce((sum, line) => sum + line.netPence, 0);
    const vatPence = lines.reduce((sum, line) => sum + line.vatPence, 0);
    const baselinePosted = (globalIndex + Math.floor(globalIndex / 5)) % 5 !== 0;
    const approverIds = sale ? [owner(siteId, 'dept-credit')] : netPence <= 250000 ?
      [sites.find(site => site.id === siteId).managerId] : netPence <= 1000000 ?
        [departments.find(department => department.id === 'dept-purchasing').headId] :
        [departments.find(department => department.id === 'dept-finance').headId,
          departments.find(department => department.id === 'dept-management').headId];
    const header = { id: invoiceId, type, reference, ref: reference, partyId: party.id,
      siteId, departmentId, ownerId: owner(siteId, departmentId, sequence),
      processedBy: owner(siteId, 'dept-finance', sequence), date, termsDays: party.termsDays,
      dueDate: addDays(date, party.termsDays), currency: 'GBP',
      orderId, orderReference, deliveryId, deliveryReference,
      nominalCode: sale ? '4000' : '5000', taxCode: 'T1', vatRate: 20,
      description: sale ? 'Homeware supplied under approved customer order' : 'Homeware received for resale',
      lines, netPence, vatPence, grossPence: netPence + vatPence, baselinePosted,
      approval: { status: 'approved', approvedBy: approverIds[0], approverIds,
        approvedAt: addDays(date, -3), evidence: orderReference },
    };
    const sourceLines = lines.map(({ productId, sku, description, quantity, unitPence, netPence }) =>
      ({ productId, sku, description, quantity, unitPence, netPence }));
    const order = { id: orderId, reference: orderReference, invoiceId, partyId: party.id, siteId,
      departmentId, ownerId: header.ownerId, date: addDays(date, -3), approved: true,
      approvedBy: header.approval.approvedBy, lines: sourceLines, netPence };
    const delivery = { id: deliveryId, reference: deliveryReference, invoiceId, orderId,
      partyId: party.id, siteId, date: addDays(date, -1),
      ownerId: owner(siteId, sale ? 'dept-logistics' : 'dept-warehouse', sequence),
      checkedBy: owner(siteId, 'dept-warehouse', sequence + 1), complete: true,
      lines: sourceLines.map(line => ({ productId: line.productId, sku: line.sku, quantity: line.quantity })) };
    if (sale) {
      header.customerOrderId = orderId; header.customerOrderRef = orderReference;
      header.despatchId = deliveryId; header.despatchRef = deliveryReference;
      customerOrders.push(order); despatches.push(delivery);
    } else {
      header.purchaseOrderId = orderId; header.purchaseOrderRef = orderReference;
      header.goodsReceiptId = deliveryId; header.goodsReceiptRef = deliveryReference;
      purchaseOrders.push(order); goodsReceipts.push(delivery);
    }
    invoices.push(header);
  }
  for (let i = 0; i < 432; i++) invoice('sales', i, i);
  for (let i = 0; i < 288; i++) invoice('purchase', i, 432 + i);
  const payments = invoices.flatMap((entry, i) => {
    const state = i % 5;
    if (state === 4) return [];
    const part = state === 3;
    const pence = part ? entry.grossPence / 2 : entry.grossPence;
    const reference = (entry.type === 'sales' ? 'RCPT-' : 'PAY-') + '2607-' + pad(i + 1, 6);
    const bankReference = 'NCL-SETTLEMENT-' + pad(i + 1, 6);
    const date = addDays(entry.date, Math.max(1, entry.termsDays - (i % 4)));
    return [{ id: 'org-payment-' + pad(i + 1, 6), invoiceId: entry.id, partyId: entry.partyId,
      type: entry.type === 'sales' ? 'receipt' : 'payment', direction: entry.type === 'sales' ? 'in' : 'out',
      reference, ref: reference, bankReference, date, pence, amountPence: pence, currency: 'GBP',
      siteId: entry.siteId, departmentId: 'dept-finance', ownerId: owner(entry.siteId, 'dept-finance', i),
      settlement: part ? 'partial' : 'full', baselinePosted: entry.baselinePosted && i % 7 !== 0 }];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let balancePence = openingBankPence;
  const bankStatement = payments.map((payment, i) => {
    const moneyInPence = payment.direction === 'in' ? payment.pence : 0;
    const moneyOutPence = payment.direction === 'out' ? payment.pence : 0;
    balancePence += moneyInPence - moneyOutPence;
    return { id: 'org-bank-' + pad(i + 1, 6), date: payment.date, reference: payment.bankReference,
      ref: payment.bankReference, paymentId: payment.id, invoiceId: payment.invoiceId, partyId: payment.partyId,
      ledgerReference: payment.reference, description: payment.type === 'receipt' ? 'Customer settlement' : 'Supplier BACS payment',
      direction: payment.direction, pence: payment.pence, amountPence: payment.pence,
      moneyInPence, moneyOutPence, balancePence };
  });
  const supplierStatements = suppliers.map(supplier => {
    const sourceInvoices = invoices.filter(entry => entry.type === 'purchase' && entry.partyId === supplier.id);
    const sourcePayments = payments.filter(payment => payment.type === 'payment' && payment.partyId === supplier.id);
    const rows = sourceInvoices.map(entry => ({ id: 'statement-' + entry.id, date: entry.date,
      type: 'invoice', reference: entry.reference, ref: entry.reference, invoiceId: entry.id,
      debitPence: entry.grossPence, creditPence: 0, pence: entry.grossPence })).concat(
      sourcePayments.map(payment => ({ id: 'statement-' + payment.id, date: payment.date,
        type: 'payment', reference: payment.bankReference, ref: payment.bankReference,
        remittanceReference: payment.reference, invoiceId: payment.invoiceId, paymentId: payment.id,
        debitPence: 0, creditPence: payment.pence, pence: -payment.pence })))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    let supplierBalance = 0;
    const lines = rows.map(row => ({ ...row, balancePence: (supplierBalance += row.debitPence - row.creditPence) }));
    return { id: 'org-statement-' + supplier.code.toLowerCase(), reference: supplier.code + '-ST-260831',
      supplierId: supplier.id, date: asOf, fromDate: '2026-07-01', openingBalancePence: 0,
      invoiceIds: sourceInvoices.map(entry => entry.id), paymentIds: sourcePayments.map(payment => payment.id),
      lines, invoiceTotalPence: sourceInvoices.reduce((sum, entry) => sum + entry.grossPence, 0),
      paymentTotalPence: sourcePayments.reduce((sum, payment) => sum + payment.pence, 0),
      closingBalancePence: supplierBalance, balancePence: supplierBalance,
      preparedBy: supplier.contact, contactEmail: supplier.email,
      note: 'Supplier-issued source statement. Compare each reference with your purchase ledger and query any unresolved difference.' };
  });
  for (const product of products) {
    const received = goodsReceipts.reduce((sum, receipt) => sum + receipt.lines.reduce((n, line) => n + (line.productId === product.id ? line.quantity : 0), 0), 0);
    const dispatched = despatches.reduce((sum, note) => sum + note.lines.reduce((n, line) => n + (line.productId === product.id ? line.quantity : 0), 0), 0);
    product.receivedQuantity = received; product.despatchedQuantity = dispatched;
    product.stock = product.openingStock + received - dispatched;
  }
  const resource = (id, title, category, ownerDepartment, body) => ({ id: 'resource-' + id, title, category,
    owner: departments.find(department => department.id === ownerDepartment).headRole,
    ownerId: departments.find(department => department.id === ownerDepartment).headId,
    updated: '2026-07-01', body });
  const resources = [
    resource('purchase-approvals', 'Purchase order approval policy', 'Purchasing', 'dept-purchasing',
      'Start with a requisition that names the site, cost centre, supplier, product and business reason. Check available stock before ordering.\n\nFor this fictional company, a site manager approves orders up to £2,500 net; the department head approves £2,500 to £10,000; Finance and Operations jointly approve higher commitments. Obtain three written quotes above £25,000 unless an approved single-source exception is recorded. Never split an order to avoid an approval band.\n\nThe purchase order records the approved quantities and unit prices. Send its reference to the warehouse and accounts payable team. A purchase order alone does not create a trade creditor or a VAT posting; retain the later delivery and invoice evidence.'),
    resource('three-way-match', 'Three-way matching desk guide', 'Accounts payable', 'dept-finance',
      'Open the supplier invoice, approved purchase order and goods received note together. Match supplier, delivery site, product code, accepted quantity and agreed unit price. Compare the invoice date and reference with the invoice register to identify duplicates.\n\nIf quantity or price exceeds the approved evidence, hold the invoice and record a query. Ask Purchasing or Goods-in to resolve the difference; do not increase the receipt quantity to make the documents agree. A partial delivery only supports the accepted units.\n\nOnce the evidence agrees, code the net value to its nominal account, check the VAT and post the gross amount to the correct supplier account. Retain all three linked references in the audit trail.'),
    resource('sales-invoicing', 'Sales order to invoice checklist', 'Sales ledger', 'dept-sales',
      'Check the customer account, terms and approved order. Credit Control reviews overdue balances and credit limits before release. Warehouse staff record the quantity actually despatched, and the delivery note becomes the evidence for invoicing.\n\nRaise the sales invoice for the despatched products at the approved unit prices. Check customer address, unique invoice reference, invoice date, quantity, net value, VAT code, VAT amount and gross total. The due date follows the account terms. In this packet, products use the exercise standard rate T1 at 20%.\n\nPosting a credit sale debits Trade debtors 1100 for the gross amount, credits Sales 4000 for the net amount and credits VAT on sales 2200 for the VAT. A later receipt settles the debtor and does not create another sale.'),
    resource('vat-checks', 'Invoice coding and VAT checks', 'Controls', 'dept-finance',
      'Work in pounds and pence, retaining two decimal places. Calculate each source line from quantity multiplied by unit price, then apply its tax code. Sum the line net and VAT amounts to the document totals; gross must equal net plus VAT exactly.\n\nThis fictional July packet uses T1 at 20%. T0 represents zero-rated supplies in the training chart, while T9 is outside the scope. Do not choose a zero VAT code merely because an invoice total is inconvenient. A genuine VAT exception needs the source evidence and a review by Finance.\n\nFor a purchase invoice, debit the appropriate net cost and VAT on purchases 2201, and credit Trade creditors 2100 with gross. An invoice for stock intended for resale uses 5000 in this periodic-inventory exercise; equipment and running costs use their own codes.'),
    resource('bank-reconciliation', 'Bank reconciliation working instructions', 'Cash and banking', 'dept-finance',
      'Compare the independently supplied bank statement with posted cash book receipts and payments. Use the bank reference, transaction date, direction and exact amount, then trace the settlement to its invoice and customer or supplier. Match each bank line once.\n\nInvestigate statement items that are absent from the books and post only from valid evidence. Do not manufacture a balancing receipt. Items in the books but not yet processed by the bank may be timing differences; retain their references and verify them on the next statement.\n\nStart with the bank statement closing balance, add outstanding receipts and subtract outstanding payments to compare with the cash book. The regional packet starts with £1,250,000 in the bank. Reconciliation changes the matching evidence, not the invoice or cash posting itself.'),
    resource('supplier-reconciliation', 'Supplier statement reconciliation', 'Accounts payable', 'dept-finance',
      'A supplier statement is the supplier’s independent view of your account. Compare its opening balance, invoice references, credits and receipts with the purchase ledger for the same cut-off date. Reconcile each supplier separately.\n\nCheck that every source invoice is recorded once and that payments reduce the correct account. A missing purchase invoice requires its original invoice and approval evidence before posting. A payment recorded in your books but not yet received by the supplier is a timing difference, supported by remittance or bank evidence.\n\nDo not post the supplier statement as a new invoice, duplicate a credit note, or write off an unexplained difference. List the reconciling items, agree the adjusted balance and record who must resolve each query. The supplied regional statements are prepared at 31 August for the July document packet.'),
    resource('credit-control', 'Customer credit control worklist', 'Credit control', 'dept-credit',
      'Review invoices by due date, not merely by invoice date. Prioritise overdue balances, repeated late payers and customers near their approved credit limit. Confirm that receipts and credit notes have been allocated before chasing an apparent debt.\n\nSend a clear account summary quoting the invoices, amounts, due dates and contact details. Record the customer response, promised payment date and next follow-up owner. A disputed invoice needs a documented query with Sales; a promise to pay is not a bank receipt.\n\nEscalate requests to increase limits or release held orders to the credit manager. Retain a consistent audit trail of communication and decisions. All contacts in this practice directory are fictional and use non-deliverable example addresses.'),
    resource('nominal-codes', 'Chart of accounts and coding guide', 'Reference', 'dept-finance',
      'Use 1100 Trade debtors for customer gross balances, 2100 Trade creditors for supplier gross balances, and 1200 for the bank. Sales net value uses 4000; goods bought for resale use 5000. Keep VAT on sales in 2200 and recoverable VAT on purchases in 2201.\n\nWarehouse consumables use 6100, wages use 7000, premises costs use 7100, transport costs use 7300 and bank charges use 7901. These expense headings describe different activities; choose from the source document rather than the supplier name alone.\n\nA customer receipt debits Bank and credits Trade debtors. A supplier payment debits Trade creditors and credits Bank. Posting a settlement does not repeat the original sales, purchases or VAT. Each journal must have equal debits and credits; the workbench derives those entries from the checked source document.'),
    resource('month-end', 'Month-end cut-off and close checklist', 'Period end', 'dept-finance',
      'Before close, check the invoice register against Goods-in and Despatch records around the period end. Capture delivered goods and completed despatches in the correct reporting period. Review invoice queries, unbilled receipts, accrued costs and prepaid items with their owners.\n\nComplete bank and supplier reconciliations, review aged debtors and creditors, and agree the subledger totals to their control accounts. Identify duplicate invoices, unsupported postings and late adjustments before producing the final trial balance.\n\nUse a close log with task owner, due date, evidence and reviewer. A signed reconciliation supports the reported balances; a zero difference produced by an unsupported adjustment does not. The regional workbench is a selected July invoice and settlement packet rather than a complete payroll or fixed-asset close.'),
    resource('payroll-cutoff', 'Payroll information and cut-off calendar', 'People and payroll', 'dept-people',
      'Site managers submit approved starter, leaver, overtime and absence changes to People and Payroll by the 20th of each month in this training policy. The payroll administrator checks employee number, site, department and authorisation before passing a controlled change file to the payroll reviewer.\n\nCompare the payroll summary with the approved headcount and prior-month totals. Review unusual changes and separate gross wages, employee deductions, employer costs, net pay and amounts owed to the authorities. The payroll reviewer approves the payment file independently of its preparation.\n\nThe 240-person directory contains synthetic staff and illustrative salary figures for practice. It is reference data, not posted payroll. No real employee data, bank details, tax identifiers or live salary payments are included.'),
    resource('inventory', 'Goods-in, despatch and stock evidence', 'Warehouse', 'dept-warehouse',
      'Goods-in checks the delivery against the purchase order and records accepted quantities, shortages and damage on a uniquely referenced receipt. Count physical units before signing; hold damaged or disputed items separately and tell Purchasing.\n\nDespatch checks the customer order, approved release and picking quantities. Record the products and quantities actually sent on the delivery note, with site and responsible staff. Sales uses that document to prepare the invoice.\n\nThe product directory links each SKU to its supplier and shows opening units plus source goods receipts less despatches. This physical stock evidence is separate from the periodic-inventory nominal postings. At close, an approved count and valuation supports the stock adjustment; an invoice alone is not proof that every ordered unit arrived.'),
    resource('payment-controls', 'Payment run and exception handling', 'Cash and banking', 'dept-finance',
      'Prepare a proposed payment list from approved, due and unpaid invoices. Deduct valid allocated credits and previous part payments. Check supplier account, invoice reference, due date and gross balance before submitting the proposal to an independent reviewer.\n\nResolve duplicate references and statement differences before releasing a payment. A change to supplier payment details requires independent verification using a trusted contact route, not a reply to an unverified message. This simulation does not include or transmit real bank details.\n\nAfter approval, record the payment reference, responsible owner and invoice allocation, then compare it with the independent bank settlement. Full and part payments reduce the open balance; never pay more than the supported amount. The source packet intentionally includes both posted and unposted items so the learner can work through an authentic backlog.'),
  ];
  window.kestrelOrganisation = {
    name: 'Kestrel Lane Regional Wholesale Group', period: 'July 2026', currency: 'GBP', asOf,
    description: 'Fictional regional wholesale organisation: a selected July source-document packet reviewed at 31 August 2026.',
    openingBankPence, closingBankPence: balancePence,
    sites, departments, staff, customers, suppliers, products, nominals, invoices, payments,
    purchaseOrders, goodsReceipts, customerOrders, despatches,
    bankStatement, bankStatements: bankStatement, supplierStatements, resources,
  };
})();
