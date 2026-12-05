CREATE TABLE `visitor_signals` (
	`email` text PRIMARY KEY NOT NULL,
	`ours` integer DEFAULT false NOT NULL,
	`automation` text,
	`taps` integer DEFAULT 0 NOT NULL,
	`mouse_taps` integer DEFAULT 0 NOT NULL,
	`moves` integer DEFAULT 0 NOT NULL,
	`keys` integer DEFAULT 0 NOT NULL,
	`scrolls` integer DEFAULT 0 NOT NULL,
	`quick_taps` integer DEFAULT 0 NOT NULL,
	`seconds` integer DEFAULT 0 NOT NULL,
	`reports` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
