-- Migration 030: stage tasks added to files with no fee earner were left
-- unassigned, so they showed in nobody's task list. Give each to the person
-- who opened the file or moved it on (who the task records as its creator).
-- New ones are assigned that way from now on (src/utils/stageTasks.js).

UPDATE tasks t SET assigned_to = t.created_by
FROM matters m
WHERE m.id = t.matter_id
  AND m.fee_earner_id IS NULL
  AND t.stage_index IS NOT NULL
  AND t.assigned_to IS NULL
  AND t.created_by IS NOT NULL
  AND t.status = 'Open';
