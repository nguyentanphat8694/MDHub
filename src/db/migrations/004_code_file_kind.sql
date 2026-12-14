-- 004_code_file_kind.sql: Allow 'code' kind for .py and .figcraft text files in project_files

ALTER TABLE project_files
  DROP CONSTRAINT IF EXISTS project_files_kind_check;

ALTER TABLE project_files
  ADD CONSTRAINT project_files_kind_check
  CHECK (kind IN ('markdown', 'code', 'asset'));
