CREATE TABLE `friendships` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`friendId` int NOT NULL,
	`status` enum('pending','accepted','declined','blocked') NOT NULL DEFAULT 'pending',
	`initiatorId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `friendships_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`roomId` int NOT NULL,
	`userId` int NOT NULL,
	`senderName` varchar(128) NOT NULL,
	`senderColor` varchar(32) NOT NULL DEFAULT '#8EABE9',
	`content` text NOT NULL,
	`messageType` enum('chat','system') NOT NULL DEFAULT 'chat',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `partyInvites` (
	`id` int AUTO_INCREMENT NOT NULL,
	`roomCode` varchar(32) NOT NULL,
	`senderId` int NOT NULL,
	`recipientId` int NOT NULL,
	`status` enum('pending','accepted','declined','expired') NOT NULL DEFAULT 'pending',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`expiresAt` timestamp,
	CONSTRAINT `partyInvites_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `partyJoinRequests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`roomCode` varchar(32) NOT NULL,
	`userId` int NOT NULL,
	`status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `partyJoinRequests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `playbackEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`roomId` int NOT NULL,
	`userId` int NOT NULL,
	`eventType` varchar(32) NOT NULL,
	`position` double NOT NULL,
	`serverTimestamp` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `playbackEvents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `roomMembers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`roomId` int NOT NULL,
	`userId` int NOT NULL,
	`role` enum('host','moderator','participant') NOT NULL DEFAULT 'participant',
	`isMuted` boolean NOT NULL DEFAULT false,
	`joinedAt` timestamp NOT NULL DEFAULT (now()),
	`leftAt` timestamp,
	`lastSeenAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `roomMembers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` int AUTO_INCREMENT NOT NULL,
	`code` varchar(32) NOT NULL,
	`title` varchar(255) NOT NULL,
	`description` text,
	`category` varchar(64) NOT NULL DEFAULT 'movies',
	`platform` varchar(64) NOT NULL DEFAULT 'youtube',
	`contentUrl` text NOT NULL,
	`hostId` int NOT NULL,
	`status` enum('active','ended') NOT NULL DEFAULT 'active',
	`privacyMode` enum('public','friends','invite_only') NOT NULL DEFAULT 'public',
	`accessMode` enum('open','password','approval') NOT NULL DEFAULT 'open',
	`passwordHash` text,
	`hostOnlyPlayback` boolean NOT NULL DEFAULT true,
	`viewerCount` int NOT NULL DEFAULT 0,
	`maxParticipants` int NOT NULL DEFAULT 100,
	`startedAt` timestamp NOT NULL DEFAULT (now()),
	`endedAt` timestamp,
	`isPlaying` boolean NOT NULL DEFAULT false,
	`currentPosition` double NOT NULL DEFAULT 0,
	`positionUpdatedAt` timestamp NOT NULL DEFAULT (now()),
	`settings` json NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `rooms_id` PRIMARY KEY(`id`),
	CONSTRAINT `rooms_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `avatarColor` varchar(32) DEFAULT '#D6FF3F';--> statement-breakpoint
ALTER TABLE `users` ADD `avatarUrl` text;--> statement-breakpoint
ALTER TABLE `users` ADD `googleId` varchar(128);--> statement-breakpoint
ALTER TABLE `users` ADD `username` varchar(64);--> statement-breakpoint
ALTER TABLE `users` ADD `playoraId` varchar(64);--> statement-breakpoint
ALTER TABLE `users` ADD `bio` text;--> statement-breakpoint
ALTER TABLE `users` ADD `isOnline` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `ghostMode` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `activityVisibility` enum('public','friends','none') DEFAULT 'friends' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `profileVisibility` enum('public','friends','private') DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `allowFriendRequests` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `lastSeenAt` timestamp DEFAULT (now()) NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `currentRoomCode` varchar(32);--> statement-breakpoint
ALTER TABLE `users` ADD `currentActivityTitle` text;--> statement-breakpoint
ALTER TABLE `users` ADD `currentActivityPlatform` varchar(64);