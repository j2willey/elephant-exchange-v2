ALTER TABLE `games` ADD `keyword` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `games` ADD `keyword_key` text;--> statement-breakpoint
ALTER TABLE `games` ADD `keyword_set_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `games_live_keyword` ON `games` (`keyword_key`) WHERE keyword_key IS NOT NULL AND phase IS NOT 'ended';