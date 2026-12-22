-- A large firm for load testing: 300 staff (20 supervisors, 150 fee earners,
-- 129 assistants/secretaries) and about 50,000 files (10,000 open, 40,000
-- closed over six years) with tasks, history, time, documents, emails, bills
-- and deadlines. Added to the demo firm; every login uses password123.
-- Run with scripts/loadtest/make-firm.js, never against a real database.

SET client_min_messages = warning;
CREATE TEMP TABLE t_types(department text, type text, stages int);
INSERT INTO t_types VALUES {{TYPES}};
CREATE TEMP TABLE t_dept(department text, prefix text, weight int, sups int);
INSERT INTO t_dept VALUES ('conveyancing','CV',35,6),('private_client','PC',15,3),('family','FAM',12,3),('litigation','LIT',12,2),
 ('personal_injury','PI',10,2),('employment','EMP',6,2),('corporate','CC',5,1),('crime','CRI',5,1);

-- firm, admin and the shared demo password
CREATE TEMP TABLE t_firm AS SELECT f.id AS firm_id, (SELECT password_hash FROM users WHERE email LIKE 'david@%') AS pw,
  (SELECT id FROM users WHERE email LIKE 'david@%') AS admin_id FROM firms f WHERE f.name = 'V J Crawford Law (Demo)';

-- 20 supervisors (department heads / team leaders)
CREATE TEMP TABLE t_sup AS
SELECT gen_random_uuid() AS id, d.department, row_number() OVER () AS n
FROM t_dept d, generate_series(1, d.sups);
INSERT INTO users (id, firm_id, name, email, password_hash, role, supervisor_id, cqs_training_required)
SELECT s.id, f.firm_id, 'Supervisor ' || s.n, 'sup' || s.n || '@vjcrawfordlaw.co.uk', f.pw, 'supervisor', f.admin_id, s.department = 'conveyancing'
FROM t_sup s, t_firm f;
INSERT INTO user_departments SELECT id, department FROM t_sup;

-- 150 fee earners, split across departments by size, each under a supervisor in their department
CREATE TEMP TABLE t_fe AS
WITH slots AS (SELECT d.department FROM t_dept d, generate_series(1, (d.weight * 150 / 100)) ),
     padded AS (SELECT department FROM slots UNION ALL SELECT 'conveyancing' FROM generate_series(1, 150 - (SELECT count(*) FROM slots)))
SELECT gen_random_uuid() AS id, department, row_number() OVER () AS n FROM padded;
ALTER TABLE t_fe ADD COLUMN sup uuid;
UPDATE t_fe e SET sup = (SELECT s.id FROM t_sup s WHERE s.department = e.department ORDER BY (s.n + e.n) % 7, s.n LIMIT 1);
INSERT INTO users (id, firm_id, name, email, password_hash, role, supervisor_id, cqs_training_required)
SELECT e.id, f.firm_id, 'Fee Earner ' || e.n, 'fe' || e.n || '@vjcrawfordlaw.co.uk', f.pw, 'fee_earner', e.sup, e.department = 'conveyancing'
FROM t_fe e, t_firm f;
INSERT INTO user_departments SELECT id, department FROM t_fe;

-- 129 assistants and secretaries, each working for a fee earner
CREATE TEMP TABLE t_sp AS
SELECT gen_random_uuid() AS id, g AS n, (SELECT id FROM t_fe WHERE n = 1 + (g * 7) % 150) AS boss FROM generate_series(1, 129) g;
INSERT INTO users (id, firm_id, name, email, password_hash, role, supervisor_id)
SELECT s.id, f.firm_id, 'Support ' || s.n, 'sp' || s.n || '@vjcrawfordlaw.co.uk', f.pw, CASE WHEN s.n % 2 = 0 THEN 'assistant' ELSE 'secretary' END, s.boss
FROM t_sp s, t_firm f;
INSERT INTO user_departments SELECT s.id, e.department FROM t_sp s JOIN t_fe e ON e.id = s.boss;

-- Files: about 67 open and 267 closed per fee earner (10k open, 40k closed)
CREATE TEMP TABLE t_m AS
SELECT gen_random_uuid() AS id, e.id AS fe, e.sup, e.department, (g <= 67) AS open, g AS slot, e.n AS fen,
       row_number() OVER () AS seq
FROM t_fe e, generate_series(1, 334) g;
ALTER TABLE t_m ADD COLUMN type text, ADD COLUMN stages int, ADD COLUMN stage int, ADD COLUMN created timestamptz;
UPDATE t_m m SET type = t.type, stages = t.stages
FROM (SELECT department, type, stages, row_number() OVER (PARTITION BY department ORDER BY type) - 1 AS k,
             count(*) OVER (PARTITION BY department) AS cnt FROM t_types) t
WHERE t.department = m.department AND t.k = m.seq % t.cnt;
UPDATE t_m SET stage = CASE WHEN open THEN (seq % (stages - 1)) ELSE stages - 1 END,
               created = CASE WHEN open THEN now() - ((seq % 300) || ' days')::interval ELSE now() - ((300 + seq % 2200) || ' days')::interval END;

INSERT INTO matters (id, firm_id, reference, address, client, type, price, current_stage_index, fee_earner_id, supervisor_id,
  department, date_instructed, target_completion, notes, created_at, updated_at, folders_ready, task_stages_added, funding, fee_estimate,
  other_side_solicitor, estate_agent, lender, conflict_checked_at)
SELECT m.id, f.firm_id, d.prefix || '-' || to_char(m.created, 'YYYY') || '-' || lpad(m.seq::text, 6, '0'),
  (m.seq % 200 + 1) || ' ' || (ARRAY['High Street','Church Lane','Mill Road','Station Road','Park Avenue','Victoria Road','Green Lane','Manor Way'])[1 + m.seq % 8] || ', ' ||
  (ARRAY['Leeds','York','Harrogate','Wakefield','Bradford','Halifax','Otley','Ilkley'])[1 + m.seq % 8],
  (ARRAY['Mr','Mrs','Ms','Dr'])[1 + m.seq % 4] || ' ' || (ARRAY['Smith','Jones','Taylor','Brown','Williams','Wilson','Johnson','Davies','Patel','Wright','Walker','Khan','Thompson','Evans','Roberts','Green'])[1 + m.seq % 16] || ' ' || m.seq,
  m.type, CASE WHEN m.department = 'conveyancing' THEN 150000 + (m.seq % 50) * 10000 END, m.stage, m.fe, m.sup,
  m.department, m.created::date, CASE WHEN m.open THEN (now() + ((m.seq % 120) || ' days')::interval)::date END,
  'File note for matter ' || m.seq, m.created, CASE WHEN m.open THEN now() - ((m.seq % 40) || ' days')::interval ELSE m.created + interval '120 days' END,
  (m.seq % 10 <> 0), CASE WHEN m.seq % 10 <> 0 THEN ARRAY[m.stage] ELSE '{}'::int[] END,
  CASE WHEN m.seq % 3 = 0 THEN 'fixed_fee' ELSE 'hourly' END, 800 + (m.seq % 40) * 100,
  CASE WHEN m.department = 'conveyancing' THEN 'Other Side LLP ' || (m.seq % 300) END,
  CASE WHEN m.department = 'conveyancing' THEN 'Agents ' || (m.seq % 50) END,
  CASE WHEN m.department = 'conveyancing' AND m.seq % 2 = 0 THEN 'Nationwide' END, m.created
FROM t_m m JOIN t_dept d ON d.department = m.department, t_firm f;

-- A client record for each file
INSERT INTO clients (id, firm_id, name, email, phone, address, created_at)
SELECT m.id, f.firm_id, mt.client, 'client' || m.seq || '@example.com', '07700 9' || lpad((m.seq % 100000)::text, 5, '0'), mt.address, m.created
FROM t_m m JOIN matters mt ON mt.id = m.id, t_firm f;
INSERT INTO matter_clients (matter_id, client_id) SELECT id, id FROM t_m;

-- Tasks: 8 per open file (3 still open), 5 done per closed file
INSERT INTO tasks (matter_id, description, status, created_by, assigned_to, stage_index, due_date, created_at)
SELECT m.id, 'Task ' || g || ' on file ' || m.seq, CASE WHEN m.open AND g <= 3 THEN 'Open' ELSE 'Done' END, m.fe,
  CASE WHEN g % 3 = 0 THEN (SELECT id FROM t_sp WHERE boss = m.fe LIMIT 1) ELSE m.fe END, m.stage,
  CASE WHEN m.open AND g <= 3 THEN (now() + (((m.seq + g) % 30 - 10) || ' days')::interval)::date END, m.created + (g || ' days')::interval
FROM t_m m, generate_series(1, 8) g WHERE m.open OR g <= 5;
UPDATE tasks SET assigned_to = created_by WHERE assigned_to IS NULL;

-- History: 30 entries per open file, 12 per closed
INSERT INTO activity_log (matter_id, user_id, type, text, occurred_at)
SELECT m.id, m.fe, (ARRAY['note','doc','stage','edit','search'])[1 + g % 5], 'Activity ' || g || ' on file ' || m.seq, m.created + (g || ' hours')::interval
FROM t_m m, generate_series(1, 30) g WHERE m.open OR g <= 12;

-- Time recorded: 20 per open file, 12 per closed
INSERT INTO time_entries (matter_id, user_id, work_date, units, rate, amount, activity, description, billable, created_at)
SELECT m.id, m.fe, (m.created + (g || ' days')::interval)::date, 1 + g % 12, 250, (1 + g % 12) * 25, (ARRAY['Attendance (meeting)','Drafting','Letter / email out','Other'])[1 + g % 4], 'Work ' || g, g % 7 <> 0, m.created + (g || ' days')::interval
FROM t_m m, generate_series(1, 20) g WHERE m.open OR g <= 12;

-- Documents (records only; contents stay with the demo files): 15 per open file, 8 per closed
INSERT INTO documents (matter_id, name, category, doc_date, created_at)
SELECT m.id, 'Document ' || g || ' for ' || m.seq || '.pdf', (ARRAY['Contract','ID / AML','Mortgage','Correspondence','Searches'])[1 + g % 5], (m.created + (g || ' days')::interval)::date, m.created + (g || ' days')::interval
FROM t_m m, generate_series(1, 15) g WHERE m.open OR g <= 8;

-- Emails filed: 10 per open file, 5 per closed
INSERT INTO emails (matter_id, direction, subject, email_date, created_at)
SELECT m.id, CASE WHEN g % 2 = 0 THEN 'in' ELSE 'out' END, 'Re: file ' || m.seq || ' (' || g || ')', (m.created + (g || ' days')::interval)::date, m.created + (g || ' days')::interval
FROM t_m m, generate_series(1, 10) g WHERE m.open OR g <= 5;

-- One issued bill per closed file
INSERT INTO bills (firm_id, matter_id, profit_costs, vat, total, status, created_at, vat_rate)
SELECT f.firm_id, m.id, 1200, 240, 1440, 'issued', m.created + interval '110 days', 20 FROM t_m m, t_firm f WHERE NOT m.open;

-- Court and limitation dates on open contentious files
INSERT INTO deadlines (matter_id, kind, title, due_date, critical)
SELECT m.id, (ARRAY['hearing','limitation','filing'])[1 + g], 'Deadline ' || g, (now() + (((m.seq + g * 11) % 90) || ' days')::interval)::date, g = 1
FROM t_m m, generate_series(1, 2) g WHERE m.open AND m.department IN ('litigation','personal_injury','family','employment','crime');

ANALYZE;
SELECT 'users', count(*) FROM users UNION ALL SELECT 'matters', count(*) FROM matters UNION ALL SELECT 'open matters', count(*) FILTER (WHERE target_completion IS NOT NULL OR current_stage_index < 5) FROM matters
UNION ALL SELECT 'tasks', count(*) FROM tasks UNION ALL SELECT 'activity', count(*) FROM activity_log UNION ALL SELECT 'time entries', count(*) FROM time_entries
UNION ALL SELECT 'documents', count(*) FROM documents UNION ALL SELECT 'emails', count(*) FROM emails UNION ALL SELECT 'clients', count(*) FROM clients UNION ALL SELECT 'bills', count(*) FROM bills;
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;
