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
