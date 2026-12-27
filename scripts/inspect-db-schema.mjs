import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('prisma/nexus.db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log('TABLES:', tables.map(t => t.name).join(', '));

for (const t of tables) {
  if (t.name.toLowerCase().includes('connect') || t.name.toLowerCase().includes('llm') || t.name.toLowerCase().includes('setting')) {
    console.log(`\nTable: ${t.name}`);
    try {
      const rows = db.prepare(`SELECT * FROM "${t.name}" LIMIT 5`).all();
      console.log(`Rows (${rows.length}):`, JSON.stringify(rows, null, 2));
    } catch (e) {
      console.log('Error reading table:', e.message);
    }
  }
}
