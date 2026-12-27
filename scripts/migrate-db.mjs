import fs from "node:fs";
import { migrateDatabase } from "./lib/migrate-db.mjs";

if (!process.env.DATABASE_URL && fs.existsSync(".env")) process.loadEnvFile(".env");
migrateDatabase(process.env.DATABASE_URL, { verbose: true });
console.log("Database migrations and login schema checks passed.");
