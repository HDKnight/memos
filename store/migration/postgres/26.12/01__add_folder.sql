CREATE TABLE IF NOT EXISTS folder (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  creator_id INTEGER NOT NULL,
  space_id INTEGER DEFAULT NULL,
  parent_id INTEGER DEFAULT NULL,
  path TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_ts BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW()),
  updated_ts BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
);

CREATE INDEX IF NOT EXISTS idx_folder_space_parent ON folder(space_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_folder_creator_space ON folder(creator_id, space_id);
CREATE INDEX IF NOT EXISTS idx_folder_path ON folder(path text_pattern_ops);

ALTER TABLE memo ADD COLUMN folder_id INTEGER DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_memo_folder_id ON memo(folder_id);
