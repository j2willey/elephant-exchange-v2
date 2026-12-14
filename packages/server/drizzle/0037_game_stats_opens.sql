ALTER TABLE `game_stats` ADD `opens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- A first guess for Games deleted before Opens were counted; the rest are recounted from their logs on the next refresh.
UPDATE `game_stats` SET `opens` = max(`picks` - `steals`, 0);
