-- AlterTable: the agents the paired phone marked as favourites (JSON list of agent keys)
ALTER TABLE "AppLinkSettings" ADD COLUMN "favouriteAgents" TEXT;
