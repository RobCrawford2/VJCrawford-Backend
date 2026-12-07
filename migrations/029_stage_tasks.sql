-- Migration 029: the progress bar is made of real tasks
--
-- tasks.stage_index: the stage a task belongs to (NULL for tasks added by
-- hand that aren't tied to a stage).
-- matters.task_stages_added: the stages whose standard tasks have already
-- been added to the matter, so each is only added once — a task someone
-- deletes doesn't come back. Existing matters start empty: they get their
-- current stage's tasks the first time they're opened.

ALTER TABLE tasks ADD COLUMN stage_index INT;
ALTER TABLE matters ADD COLUMN task_stages_added INT[] NOT NULL DEFAULT '{}';
CREATE INDEX idx_tasks_matter_stage ON tasks(matter_id, stage_index);
