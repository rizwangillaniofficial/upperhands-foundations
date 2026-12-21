CREATE TABLE `enquiries` (
	`ref` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`cause` text NOT NULL,
	`amount` integer,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`message` text NOT NULL,
	`lang` text NOT NULL,
	`created` integer NOT NULL,
	`status` text DEFAULT 'new' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `recent` ON `enquiries` (`created`);--> statement-breakpoint
CREATE INDEX `by_email` ON `enquiries` (`email`,`created`);