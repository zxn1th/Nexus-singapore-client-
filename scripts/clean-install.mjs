#!/usr/bin/env node
import { initializeEnvironment } from "./lib/setup-environment.mjs";
import { migrateDatabase, projectRoot } from "./lib/migrate-db.mjs";
import path from "node:path";

initializeEnvironment(projectRoot);
process.loadEnvFile(path.join(projectRoot, ".env"));
migrateDatabase(process.env.DATABASE_URL, { verbose: true });
console.log("Local environment and database are ready. No accounts or grants were created.");
