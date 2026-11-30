import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/organisation-data.js', import.meta.url), 'utf8');
function dataset() {
  const context = vm.createContext({ window: {} });
  vm.runInContext(source, context, { filename: 'organisation-data.js' });
  return context.window.kestrelOrganisation;
}
const sum = (items, field) => items.reduce((total, item) => total + item[field], 0);
const index = items => new Map(items.map(item => [item.id, item]));
const addDays = (date, days) => {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

test('the regional packet has the required scale and is deterministic across loads', () => {
  const data = dataset();
  for (const [key, count] of Object.entries({ sites: 6, departments: 8, staff: 240, customers: 120,
    suppliers: 48, products: 96, invoices: 720, payments: 576, bankStatement: 576,
    supplierStatements: 48, resources: 12, purchaseOrders: 288, goodsReceipts: 288,
    customerOrders: 432, despatches: 432 })) assert.equal(data[key].length, count, key);
  assert.equal(data.asOf, '2026-08-31');
  assert.equal(data.currency, 'GBP');
  assert.equal(data.invoices.filter(invoice => invoice.type === 'sales').length, 432);
  assert.equal(data.invoices.filter(invoice => invoice.type === 'purchase').length, 288);
  assert.equal(data.invoices.filter(invoice => invoice.baselinePosted).length, 576);
  assert.equal(JSON.stringify(data), JSON.stringify(dataset()));
});

test('all record identifiers and source invoice references are unique and stable', () => {
  const data = dataset();
  const tables = ['sites', 'departments', 'staff', 'customers', 'suppliers', 'products', 'invoices', 'payments',
    'bankStatement', 'supplierStatements', 'resources', 'purchaseOrders', 'goodsReceipts', 'customerOrders', 'despatches'];
  const allIds = tables.flatMap(table => Array.from(data[table], item => item.id));
  const lineIds = data.invoices.flatMap(invoice => Array.from(invoice.lines, line => line.id));
  assert.equal(new Set(allIds).size, allIds.length);
  assert.equal(new Set(lineIds).size, lineIds.length);
  assert.equal(new Set(data.invoices.map(invoice => invoice.reference)).size, 720);
  assert.equal(new Set(data.payments.map(payment => payment.bankReference)).size, 576);
  assert.equal(new Set(data.nominals.map(nominal => nominal.code)).size, data.nominals.length);
});

test('staff, customer and supplier ownership link to the correct site and department', () => {
  const data = dataset(), sites = index(data.sites), departments = index(data.departments), staff = index(data.staff);
  for (const person of data.staff) {
    assert.ok(sites.has(person.siteId)); assert.ok(departments.has(person.departmentId));
    assert.ok(person.name && person.role && person.employeeNumber);
  }
  for (const site of data.sites) {
    assert.equal(data.staff.filter(person => person.siteId === site.id).length, 40);
    assert.equal(staff.get(site.managerId).siteId, site.id);
  }
  for (const department of data.departments) {
    assert.equal(data.staff.filter(person => person.departmentId === department.id).length, 30);
    assert.equal(staff.get(department.headId).departmentId, department.id);
  }
  for (const party of [...data.customers, ...data.suppliers]) {
    const owner = staff.get(party.ownerId);
    assert.ok(owner); assert.equal(owner.siteId, party.siteId); assert.equal(owner.departmentId, party.departmentId);
    assert.ok(party.termsDays > 0 && party.contact && party.address && party.phone && party.vatNumber);
  }
});

test('invoice lines, totals, dates and coding form a valid pence-precise posting source', () => {
  const data = dataset(), customers = index(data.customers), suppliers = index(data.suppliers);
  const sites = index(data.sites), departments = index(data.departments), staff = index(data.staff), products = index(data.products);
  const nominals = new Set(data.nominals.map(nominal => nominal.code));
  const seenProducts = new Set(), seenCustomers = new Set(), seenSuppliers = new Set();
  for (const invoice of data.invoices) {
    const sale = invoice.type === 'sales', party = (sale ? customers : suppliers).get(invoice.partyId);
    assert.ok(party); assert.ok(sites.has(invoice.siteId)); assert.ok(departments.has(invoice.departmentId));
    assert.equal(invoice.siteId, party.siteId); assert.ok(staff.has(invoice.ownerId)); assert.ok(staff.has(invoice.processedBy));
    assert.equal(staff.get(invoice.ownerId).siteId, invoice.siteId);
    assert.equal(staff.get(invoice.ownerId).departmentId, invoice.departmentId);
    assert.match(invoice.date, /^2026-07-(?:0[1-9]|[12]\d|3[01])$/);
    assert.equal(invoice.dueDate, addDays(invoice.date, party.termsDays));
    assert.equal(invoice.termsDays, party.termsDays);
    assert.ok(invoice.lines.length >= 1 && invoice.lines.length <= 4);
    (sale ? seenCustomers : seenSuppliers).add(invoice.partyId);
    for (const line of invoice.lines) {
      const product = products.get(line.productId);
      assert.ok(product); seenProducts.add(product.id);
      assert.ok(Number.isSafeInteger(line.quantity) && line.quantity > 0);
      for (const field of ['unitPence', 'netPence', 'vatPence', 'grossPence']) assert.ok(Number.isSafeInteger(line[field]) && line[field] > 0);
      assert.equal(line.unitPence, sale ? product.unitPricePence : product.unitCostPence);
      assert.equal(line.netPence, line.quantity * line.unitPence);
      assert.equal(line.vatPence, Math.round(line.netPence * 20 / 100));
      assert.equal(line.grossPence, line.netPence + line.vatPence);
      assert.equal(line.taxCode, 'T1'); assert.equal(line.vatRate, 20);
      assert.equal(line.nominalCode, sale ? '4000' : '5000'); assert.ok(nominals.has(line.nominalCode));
      if (!sale) assert.equal(product.supplierId, invoice.partyId);
    }
    assert.equal(invoice.netPence, sum(invoice.lines, 'netPence'));
    assert.equal(invoice.vatPence, sum(invoice.lines, 'vatPence'));
    assert.equal(invoice.grossPence, invoice.netPence + invoice.vatPence);
    // Both sales and purchase postings balance: gross control = net nominal + VAT control.
    assert.equal(invoice.grossPence - invoice.netPence - invoice.vatPence, 0);
    assert.equal(invoice.reference, invoice.ref);
  }
  assert.equal(seenProducts.size, 96); assert.equal(seenCustomers.size, 120); assert.equal(seenSuppliers.size, 48);
  for (const site of data.sites) assert.equal(data.invoices.filter(invoice => invoice.siteId === site.id).length, 120);
});

test('orders, physical receipts and despatches support each invoice through real foreign-key links', () => {
  const data = dataset(), staff = index(data.staff);
  const purchaseOrders = index(data.purchaseOrders), goodsReceipts = index(data.goodsReceipts);
  const customerOrders = index(data.customerOrders), despatches = index(data.despatches);
  for (const invoice of data.invoices) {
    const sale = invoice.type === 'sales';
    const order = (sale ? customerOrders : purchaseOrders).get(invoice.orderId);
    const delivery = (sale ? despatches : goodsReceipts).get(invoice.deliveryId);
    assert.ok(order); assert.ok(delivery);
    assert.equal(order.invoiceId, invoice.id); assert.equal(delivery.invoiceId, invoice.id);
    assert.equal(delivery.orderId, order.id);
    assert.equal(order.reference, invoice.orderReference); assert.equal(delivery.reference, invoice.deliveryReference);
    assert.equal(order.partyId, invoice.partyId); assert.equal(delivery.partyId, invoice.partyId);
    assert.equal(order.siteId, invoice.siteId); assert.equal(delivery.siteId, invoice.siteId);
    assert.ok(order.date <= delivery.date && delivery.date <= invoice.date);
    assert.equal(order.approved, true); assert.ok(staff.has(order.approvedBy)); assert.ok(staff.has(delivery.checkedBy));
    assert.equal(order.netPence, invoice.netPence);
    assert.equal(order.lines.length, invoice.lines.length); assert.equal(delivery.lines.length, invoice.lines.length);
    for (let i = 0; i < invoice.lines.length; i++) {
      assert.equal(order.lines[i].productId, invoice.lines[i].productId);
      assert.equal(delivery.lines[i].productId, invoice.lines[i].productId);
      assert.equal(order.lines[i].quantity, invoice.lines[i].quantity);
      assert.equal(delivery.lines[i].quantity, invoice.lines[i].quantity);
      assert.equal(order.lines[i].unitPence, invoice.lines[i].unitPence);
    }
  }
});

test('source settlements are full, partial or unpaid without overpaying or orphan baseline payments', () => {
  const data = dataset(), invoices = index(data.invoices), paymentInvoices = new Set();
  assert.equal(data.payments.filter(payment => payment.settlement === 'full').length, 432);
  assert.equal(data.payments.filter(payment => payment.settlement === 'partial').length, 144);
  for (const payment of data.payments) {
    const invoice = invoices.get(payment.invoiceId);
    assert.ok(invoice); assert.equal(payment.partyId, invoice.partyId);
    assert.ok(!paymentInvoices.has(invoice.id)); paymentInvoices.add(invoice.id);
    assert.ok(Number.isSafeInteger(payment.pence) && payment.pence > 0 && payment.pence <= invoice.grossPence);
    assert.equal(payment.pence, payment.amountPence);
    assert.equal(payment.pence, payment.settlement === 'full' ? invoice.grossPence : invoice.grossPence / 2);
    assert.equal(payment.direction, invoice.type === 'sales' ? 'in' : 'out');
    assert.ok(payment.date >= invoice.date && payment.date <= data.asOf);
    if (payment.baselinePosted) assert.equal(invoice.baselinePosted, true);
  }
  assert.equal(data.invoices.filter(invoice => !paymentInvoices.has(invoice.id)).length, 144);
  assert.ok(data.payments.some(payment => !payment.baselinePosted && invoices.get(payment.invoiceId).baselinePosted));
  assert.ok(data.payments.some(payment => !invoices.get(payment.invoiceId).baselinePosted));
});

test('the bank source has one independently referenced line per settlement and an exact running balance', () => {
  const data = dataset(), payments = index(data.payments), matched = new Set();
  let balance = data.openingBankPence;
  for (const line of data.bankStatement) {
    const payment = payments.get(line.paymentId);
    assert.ok(payment); assert.ok(!matched.has(payment.id)); matched.add(payment.id);
    assert.equal(line.reference, payment.bankReference);
    assert.notEqual(line.reference, payment.reference);
    assert.equal(line.invoiceId, payment.invoiceId); assert.equal(line.partyId, payment.partyId);
    assert.equal(line.date, payment.date); assert.equal(line.direction, payment.direction);
    assert.equal(line.pence, payment.pence); assert.equal(line.amountPence, payment.pence);
    assert.equal(line.moneyInPence, payment.direction === 'in' ? payment.pence : 0);
    assert.equal(line.moneyOutPence, payment.direction === 'out' ? payment.pence : 0);
    balance += line.moneyInPence - line.moneyOutPence;
    assert.equal(line.balancePence, balance);
  }
  assert.equal(matched.size, data.payments.length);
  assert.equal(balance, data.closingBankPence);
  assert.equal(balance, data.openingBankPence + data.payments.reduce((total, payment) => total + (payment.direction === 'in' ? payment.pence : -payment.pence), 0));
});

test('each supplier source statement is limited to that supplier and reconciles from original documents', () => {
  const data = dataset(), suppliers = index(data.suppliers), invoices = index(data.invoices), payments = index(data.payments);
  for (const statement of data.supplierStatements) {
    assert.ok(suppliers.has(statement.supplierId)); assert.equal(statement.date, data.asOf);
    assert.equal(statement.invoiceIds.length, 6);
    assert.equal(new Set(statement.invoiceIds).size, statement.invoiceIds.length);
    assert.equal(new Set(statement.paymentIds).size, statement.paymentIds.length);
    let invoiceTotal = 0, paymentTotal = 0, balance = statement.openingBalancePence;
    const invoiceIds = new Set(), paymentIds = new Set();
    for (const line of statement.lines) {
      const invoice = invoices.get(line.invoiceId);
      assert.ok(invoice); assert.equal(invoice.type, 'purchase'); assert.equal(invoice.partyId, statement.supplierId);
      if (line.type === 'invoice') {
        assert.equal(line.debitPence, invoice.grossPence); assert.equal(line.creditPence, 0);
        invoiceTotal += line.debitPence; invoiceIds.add(invoice.id);
      } else {
        const payment = payments.get(line.paymentId);
        assert.ok(payment); assert.equal(payment.invoiceId, invoice.id); assert.equal(payment.direction, 'out');
        assert.equal(payment.partyId, statement.supplierId); assert.equal(line.creditPence, payment.pence); assert.equal(line.debitPence, 0);
        paymentTotal += line.creditPence; paymentIds.add(payment.id);
      }
      assert.ok(line.date <= statement.date);
      balance += line.debitPence - line.creditPence;
      assert.equal(line.balancePence, balance);
    }
    assert.equal(invoiceIds.size, statement.invoiceIds.length); assert.equal(paymentIds.size, statement.paymentIds.length);
    assert.equal(invoiceTotal, statement.invoiceTotalPence); assert.equal(paymentTotal, statement.paymentTotalPence);
    assert.equal(balance, statement.closingBalancePence);
    assert.equal(balance, statement.openingBalancePence + invoiceTotal - paymentTotal);
    assert.ok(balance >= 0);
  }
});

test('source statements remain independent of the baseline posting flags', () => {
  const data = dataset();
  const bank = JSON.stringify(data.bankStatement), supplier = JSON.stringify(data.supplierStatements);
  data.invoices.forEach(invoice => { invoice.baselinePosted = false; });
  data.payments.forEach(payment => { payment.baselinePosted = false; });
  assert.equal(JSON.stringify(data.bankStatement), bank);
  assert.equal(JSON.stringify(data.supplierStatements), supplier);
});

test('stock directory quantities trace to physical source receipts and despatches', () => {
  const data = dataset(), suppliers = index(data.suppliers);
  for (const product of data.products) {
    assert.ok(suppliers.has(product.supplierId));
    const receipts = data.goodsReceipts.reduce((sum, receipt) => sum + receipt.lines.reduce((n, line) => n + (line.productId === product.id ? line.quantity : 0), 0), 0);
    const despatches = data.despatches.reduce((sum, despatch) => sum + despatch.lines.reduce((n, line) => n + (line.productId === product.id ? line.quantity : 0), 0), 0);
    assert.equal(product.receivedQuantity, receipts); assert.equal(product.despatchedQuantity, despatches);
    assert.equal(product.stock, product.openingStock + receipts - despatches);
    assert.ok(Number.isSafeInteger(product.stock) && product.stock >= 0);
  }
});

test('practical resources have accountable owners and contacts use synthetic addresses', () => {
  const data = dataset(), staff = index(data.staff);
  for (const record of [...data.staff, ...data.customers, ...data.suppliers, ...data.sites]) {
    assert.match(record.email, /\.example\.invalid$/); assert.match(record.phone, /^01632 960\d{3}$/);
  }
  for (const party of [...data.customers, ...data.suppliers]) {
    assert.match(party.address, /fictional/); assert.match(party.vatNumber, /^SIM-/);
  }
  for (const document of data.resources) {
    assert.ok(document.title && document.category && document.owner);
    assert.ok(staff.has(document.ownerId)); assert.ok(document.body.length >= 500);
    assert.doesNotMatch(document.body, /https?:\/\//);
  }
  const titles = data.resources.map(document => document.title.toLowerCase()).join(' ');
  for (const phrase of ['purchase order', 'three-way', 'sales order', 'vat', 'bank reconciliation',
    'supplier statement', 'credit control', 'chart of accounts', 'cut-off', 'payroll', 'stock', 'payment run']) {
    assert.ok(titles.includes(phrase), phrase);
  }
});
