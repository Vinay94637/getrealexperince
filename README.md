# Kestrel Lane Practice Ledger

## Reviewing trial activity

The Netlify Database tables `visitors` and `feedback` hold the trial activity. They are not accessible through the public website. Run these read-only queries against the deployed project's database to review real activity. A local database only contains local test data.

```sql
SELECT count(*) AS browsers_opened,
       count(first_name) AS browsers_started,
       (SELECT count(*) FROM feedback) AS feedback_received
FROM visitors;
```

To see who entered a name and what visitors wrote:

```sql
SELECT first_name, first_seen, last_seen
FROM visitors
WHERE first_name IS NOT NULL
ORDER BY first_seen DESC;

SELECT sent_at, first_name, page, message
FROM feedback
ORDER BY sent_at DESC;
```

An open is counted once per browser profile, including visitors who do not enter a name. This is an estimate of people, not an exact headcount: a different browser or device or cleared storage may count again. The site records activity starting with the deployment of this feature. Learners’ practice work is not included in the visitor records.

## Running the company journey

Use Node 24 and run `npm ci`. Serve `public/` to try the guided April exercises and the May–June journey in guest mode. Keep the JavaScript files alongside `index.html`.

For account sign-in and cross-device saves, use a Netlify project with Netlify Database connected and apply the migrations in `netlify/database/migrations/`. Serve the app and API on the same HTTPS origin. Registration opens empty books and assigns one private workspace to the account. Guest work stays in the browser and can be transferred through Backup and restore.

The journey uses fictional transactions and simulated approvals. VAT worksheets and bank matches are exercises inside the app. The current account flow uses email and password and has no email verification or password recovery.

## Day-to-day bookkeeping

Open **Daily tasks → Daily bookkeeping**, **Customers → Sales invoices**, or **Suppliers → Purchase invoices**. The April registers contain 13 source invoices, credit notes, and paid VAT bills. Read the document, enter its party, reference, date, nominal code, VAT treatment, net/VAT/total amounts and settlement account, then post it. The form records the original daily task once, so invoices flow through the same ledger, contact balances, VAT, reports, audit trail and saved workspace. Future documents arrive with the company calendar. The separate coding worksheets remain practice worksheets.

**Bank → April reconciliation** matches the independent statement to the cash book. It links missing items back to their source tasks and distinguishes the two unpresented cheques from missing postings.

**Suppliers → Statement reconciliation** contains independently authored Calder and Tameside statements at 30 April. Match invoices, credit notes and payments by reference, date, amount and direction. Calder agrees at £9,600. Tameside's £7,800 statement less a £2,000 payment in transit agrees to £5,800 in the purchase ledger. Checks cannot finalize with missing documents, duplicate matches or unexplained differences. Reconciliation evidence is saved in the existing progress record and included in backups; no new database migration is needed.

Run `npm test` for invoice validation, posting integrity, reconciliation differences, saved-progress compatibility and app integration checks. These remain fictional practice documents; the app does not send invoices or move money.

## Large organisation practice

Open **Organisation operations → Large organisation workspace** for a separate six-site regional wholesale scenario. It includes 8 departments, 240 staff records, 120 customers, 48 suppliers, 96 products, 720 July invoices (432 sales and 288 purchases), 576 settlements and bank statement entries, 48 supplier statements, and 12 finance procedures. Orders link to goods receipts or despatches and then to invoices and settlements. All names and contacts are synthetic.

The handover starts with 576 invoices and 396 settlements already recorded. Learners process the remaining documents, record linked payments, match exact bank entries and agree supplier statements. A separate balanced practice ledger derives bank, receivables, payables and VAT balances. The source packet closes at £1,620,022.67 in the bank when every settlement is posted. Product and staff records provide operating context; the pack does not claim to post a complete payroll or inventory valuation.

Search, site/department filters and pagination keep the dataset usable. Only compact posting, matching and review IDs are saved under the existing learner progress record; the source dataset is served as static JavaScript. The original April exercises and May–June journey retain their own books, answers and progress. No new database migration is required.
