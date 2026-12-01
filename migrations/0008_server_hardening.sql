UPDATE `ele_user`
SET `email` = lower(trim(`email`)),
    `username` = CASE
      WHEN `username` IS NULL OR trim(`username`) = '' THEN 'user_' || replace(`id`, '-', '')
      ELSE lower(trim(`username`))
    END;
--> statement-breakpoint
CREATE TABLE `__new_ele_team_members` (
  `user_id` text(255) NOT NULL,
  `user_name` text(255) NOT NULL,
  `team_id` text(255) NOT NULL,
  `game` text(100) NOT NULL,
  `team_name` text(100) NOT NULL,
  `role` text DEFAULT 'member' NOT NULL,
  `inviteId` text(255),
  `created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
  `updated_at` integer,
  PRIMARY KEY (`user_id`, `team_id`)
);
--> statement-breakpoint
INSERT OR IGNORE INTO `__new_ele_team_members`
  (`user_id`, `user_name`, `team_id`, `game`, `team_name`, `role`, `inviteId`, `created_at`, `updated_at`)
SELECT
  COALESCE(
    (SELECT u.`id` FROM `ele_user` u WHERE u.`id` = m.`user_id` LIMIT 1),
    (SELECT u.`id` FROM `ele_user` u
     WHERE lower(trim(u.`email`)) = lower(trim(m.`user_id`))
     ORDER BY u.`id` LIMIT 1),
    ''
  ),
  m.`user_name`,
  m.`team_id`,
  m.`game`,
  m.`team_name`,
  CASE WHEN t.`user_id` = (
    COALESCE(
      (SELECT u.`id` FROM `ele_user` u WHERE u.`id` = m.`user_id` LIMIT 1),
      (SELECT u.`id` FROM `ele_user` u
       WHERE lower(trim(u.`email`)) = lower(trim(m.`user_id`))
       ORDER BY u.`id` LIMIT 1)
    )
  ) THEN 'owner' ELSE m.`role` END,
  m.`inviteId`,
  m.`created_at`,
  m.`updated_at`
FROM `ele_team_members` m
JOIN `ele_team` t ON t.`id` = m.`team_id`
WHERE EXISTS (
  SELECT 1 FROM `ele_user` u
  WHERE u.`id` = m.`user_id` OR lower(trim(u.`email`)) = lower(trim(m.`user_id`))
)
ORDER BY m.`created_at`, m.`team_id`;
--> statement-breakpoint
DROP TABLE `ele_team_members`;
--> statement-breakpoint
ALTER TABLE `__new_ele_team_members` RENAME TO `ele_team_members`;
--> statement-breakpoint
UPDATE `ele_user`
SET `email` = 'duplicate+' || replace(`id`, '-', '') || '@invalid.invalid'
WHERE `id` IN (
  SELECT `id` FROM (
    SELECT `id`, row_number() OVER (PARTITION BY `email` ORDER BY `id`) AS row_number
    FROM `ele_user`
  ) duplicates
  WHERE `row_number` > 1
);
--> statement-breakpoint
UPDATE `ele_user`
SET `username` = substr(`username`, 1, 180) || '_' || replace(`id`, '-', '')
WHERE `id` IN (
  SELECT `id` FROM (
    SELECT `id`, row_number() OVER (PARTITION BY `username` ORDER BY `id`) AS row_number
    FROM `ele_user`
  ) duplicates
  WHERE `row_number` > 1
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ele_user_email_unique` ON `ele_user` (`email`);
--> statement-breakpoint
CREATE UNIQUE INDEX `ele_user_username_unique` ON `ele_user` (`username`);
--> statement-breakpoint
CREATE TABLE `ele_auth_recovery_tokens` (
  `token_hash` text(64) PRIMARY KEY NOT NULL,
  `user_id` text(255) NOT NULL,
  `purpose` text NOT NULL,
  `target_email` text(255),
  `expires_at` integer NOT NULL,
  `created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
  `consumed_at` integer
);
--> statement-breakpoint
CREATE INDEX `auth_recovery_tokens_user_purpose_idx`
  ON `ele_auth_recovery_tokens` (`user_id`, `purpose`);
--> statement-breakpoint
CREATE TABLE `ele_auth_request_limits` (
  `key` text(64) PRIMARY KEY NOT NULL,
  `window_started_at` integer NOT NULL,
  `request_count` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `ele_notifications` ADD `expires_at` integer;
--> statement-breakpoint
UPDATE `ele_notifications`
SET `resource_id` = json_extract(`meta_data`, '$.teamId'),
    `expires_at` = strftime('%s', 'now')
WHERE `type` = 'team-invite' AND `resource_id` IS NULL;
--> statement-breakpoint
UPDATE `ele_notifications`
SET `expires_at` = strftime('%s', 'now')
WHERE `type` = 'team-invite' AND `expires_at` IS NULL;
--> statement-breakpoint
DELETE FROM `ele_notifications`
WHERE `type` = 'team-invite' AND `expires_at` <= strftime('%s', 'now');
--> statement-breakpoint
CREATE UNIQUE INDEX `team_invites_user_team_unique`
  ON `ele_notifications` (`user_id`, `resource_id`)
  WHERE `type` = 'team-invite' AND `resource_id` IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `ele_money_match` ADD `creator_team_id` text(255);
--> statement-breakpoint
ALTER TABLE `ele_non_cash_match` ADD `creator_team_id` text(255);
--> statement-breakpoint
UPDATE `ele_money_match`
SET `creator_team_id` = (
  SELECT `team_id` FROM `ele_matches`
  WHERE `money_match_id` = `ele_money_match`.`match_id`
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1 FROM `ele_matches`
  WHERE `money_match_id` = `ele_money_match`.`match_id`
);
--> statement-breakpoint
UPDATE `ele_money_match`
SET `creator_team_id` = (
  SELECT t.`id`
  FROM `ele_team` t
  JOIN `ele_user` u ON u.`id` = t.`user_id`
  WHERE lower(u.`username`) = lower(trim(`ele_money_match`.`created_by`))
    AND lower(t.`team_name`) = lower(`ele_money_match`.`team_name`)
    AND lower(t.`game_title`) = lower(`ele_money_match`.`game_title`)
    AND lower(t.`team_category`) = lower(`ele_money_match`.`match_type`)
  ORDER BY t.`created_at`, t.`id`
  LIMIT 1
)
WHERE `creator_team_id` IS NULL;
--> statement-breakpoint
UPDATE `ele_non_cash_match`
SET `creator_team_id` = (
  SELECT `team_id` FROM `ele_matches`
  WHERE `non_cash_match_id` = `ele_non_cash_match`.`match_id`
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1 FROM `ele_matches`
  WHERE `non_cash_match_id` = `ele_non_cash_match`.`match_id`
);
--> statement-breakpoint
UPDATE `ele_non_cash_match`
SET `creator_team_id` = (
  SELECT t.`id`
  FROM `ele_team` t
  JOIN `ele_user` u ON u.`id` = t.`user_id`
  WHERE lower(u.`username`) = lower(trim(`ele_non_cash_match`.`created_by`))
    AND lower(t.`team_name`) = lower(`ele_non_cash_match`.`team_name`)
    AND lower(t.`game_title`) = lower(`ele_non_cash_match`.`game_title`)
    AND lower(t.`team_category`) = lower(`ele_non_cash_match`.`match_type`)
  ORDER BY t.`created_at`, t.`id`
  LIMIT 1
)
WHERE `creator_team_id` IS NULL;
--> statement-breakpoint
INSERT OR IGNORE INTO `ele_matches` (`id`, `team_id`, `money_match_id`)
SELECT `match_id`, `creator_team_id`, `match_id`
FROM `ele_money_match`
WHERE `creator_team_id` IS NOT NULL;
--> statement-breakpoint
INSERT OR IGNORE INTO `ele_matches` (`id`, `team_id`, `non_cash_match_id`)
SELECT `match_id`, `creator_team_id`, `match_id`
FROM `ele_non_cash_match`
WHERE `creator_team_id` IS NOT NULL;
--> statement-breakpoint
INSERT OR IGNORE INTO `ele_teams_matches` (`team_id`, `match_id`)
SELECT `team_id`, `id` FROM `ele_matches`
WHERE `team_id` IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `ele_matches` ADD `accepting_team_id` text(255);
--> statement-breakpoint
CREATE TABLE `__new_ele_tournament_teams_enrolled` (
  `tournament_id` text(255) NOT NULL,
  `team_id` text(255) NOT NULL,
  `team_name` text(255) NOT NULL,
  `created_at` integer DEFAULT (strftime('%s', 'now')) NOT NULL,
  `updated_at` integer,
  PRIMARY KEY (`tournament_id`, `team_id`)
);
--> statement-breakpoint
INSERT INTO `__new_ele_tournament_teams_enrolled`
  (`tournament_id`, `team_id`, `team_name`, `created_at`, `updated_at`)
SELECT `id`, `team_id`, `team_name`, `created_at`, `updated_at`
FROM `ele_tournament_teams_enrolled`;
--> statement-breakpoint
DROP TABLE `ele_tournament_teams_enrolled`;
--> statement-breakpoint
ALTER TABLE `__new_ele_tournament_teams_enrolled`
  RENAME TO `ele_tournament_teams_enrolled`;
--> statement-breakpoint
UPDATE `ele_tournaments`
SET `enrolled` = (
  SELECT count(*) FROM `ele_tournament_teams_enrolled`
  WHERE `tournament_id` = `ele_tournaments`.`id`
);