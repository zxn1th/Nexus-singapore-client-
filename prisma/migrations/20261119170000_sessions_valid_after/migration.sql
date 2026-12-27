-- AlterTable User: sign-in sessions issued before this moment are refused.
-- Set when the password changes and when the person presses Sign out. Empty means nothing was ended.
ALTER TABLE "User" ADD COLUMN "sessionsValidAfter" DATETIME;
