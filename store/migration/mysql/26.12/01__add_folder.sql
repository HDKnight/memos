CREATE TABLE IF NOT EXISTS `folder` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `uid` VARCHAR(256) NOT NULL UNIQUE,
  `creator_id` INT NOT NULL,
  `space_id` INT DEFAULT NULL,
  `parent_id` INT DEFAULT NULL,
  `path` VARCHAR(1024) NOT NULL DEFAULT '',
  `title` TEXT NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_ts` BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP()),
  `updated_ts` BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP())
);

CREATE INDEX `idx_folder_space_parent` ON `folder`(`space_id`, `parent_id`);
CREATE INDEX `idx_folder_creator_space` ON `folder`(`creator_id`, `space_id`);
CREATE INDEX `idx_folder_path` ON `folder`(`path`(255));

ALTER TABLE `memo` ADD COLUMN `folder_id` INT DEFAULT NULL;
CREATE INDEX `idx_memo_folder_id` ON `memo`(`folder_id`);
