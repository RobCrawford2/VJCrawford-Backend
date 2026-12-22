# Load testing

Simulates a firm's staff using the system at the same time, on a copy of the
system filled with a large firm's worth of data. **Never point these at the
live system or its database.**

## 1. Build the test firm (an empty database of its own)

```sh
createdb vjload
DATABASE_URL=postgres://…/vjload node scripts/loadtest/make-firm.js
```

That adds 300 staff (20 supervisors, 150 fee earners, 129 assistants and
secretaries) and about 50,000 files (10,000 open, 40,000 closed over six
years), with 280k tasks, 780k history entries, 680k time records, 470k
document records and 300k emails (about 600 MB). It refuses to run on any
database that already has a firm in it.

## 2. Start a server on that database, then run the simulated staff

```sh
DATABASE_URL=postgres://…/vjload JWT_SECRET=anything PORT=4100 node src/server.js
BASE=http://127.0.0.1:4100 node scripts/loadtest/run.js <people> <seconds> <pause> <label> <login-spread>
```

- `people`: how many staff are signed in (cycles through the 300).
- `pause`: average seconds between one person's actions.
- `login-spread`: seconds over which they all log in.

Each person logs in, making the same calls the real start screen makes. They
then repeat a realistic mix of actions: open a file, search, add a note,
record time, add or complete a task, edit details, and for supervisors the
department summary. The report shows each action as the person feels it
(all the calls its screen makes) and each server call: the median, 95th
and 99th percentiles, the worst time and any errors. It also shows how
busy the database connections were.

| Scenario | Command |
|---|---|
| Normal busy day | `run.js 300 180 20 normal 60` |
| Peak hour (four times as busy) | `run.js 300 180 5 peak 60` |
| Stress (well beyond any real office) | `run.js 300 120 1 stress 15` |

## Results (December 2026)

These were measured on a 4-core machine, with the server alone on 1 core.

| Scenario | Calls/sec | Everyday actions, 99th percentile | Errors |
|---|---|---|---|
| Normal day: 300 staff, an action every ~20s | 43 | under 0.15s | 0 |
| Peak: 300 staff, an action every ~5s (server on 1 core) | 133 | under 0.07s | 0 |
| 1-core limit: an action every ~2s, 300 logins in 30s | 314 | under 3s | 0 |
| Stress (4 cores): an action every ~1s, 300 logins in 15s | 455 | under 2.7s | 0 |

Server memory peaked at 191 MB.

The test found and fixed two problems:

- **The department summary took 20–25 seconds for the whole firm.** It added
  up all 50,000 files one by one, and its overdue-task count searched every
  open task in the firm for each file. Its figures were unchanged by the fix.
  It now takes about 0.6 seconds.
- **A login rush blocked everyone.** Password checking ran on the server's
  only working thread, and 93 of 300 logins failed when they all arrived
  within 15 seconds. Password checks now run on background threads. No
  logins failed in the same test, and the slowest took 2.5 seconds.
