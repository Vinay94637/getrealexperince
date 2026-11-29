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
