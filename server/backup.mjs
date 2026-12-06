// Coyot Pulse · backup
// Writes a consistent copy of the database to DATA_DIR/backups/pulse-YYYY-MM-DD.db and keeps the last 14.
// Safe to run while the server is running. Schedule daily, e.g. (Docker):
//   0 2 * * *  cd /opt/coyot-pulse && docker compose exec -T pulse node --disable-warning=ExperimentalWarning server/backup.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(import.meta.dirname, '..', 'data'));
const dir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `pulse-${new Date().toISOString().slice(0, 10)}.db`);
fs.rmSync(file, { force: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'pulse.db'));
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
db.close();
const old = fs.readdirSync(dir).filter(f => /^pulse-.*\.db$/.test(f)).sort().slice(0, -14);
old.forEach(f => fs.rmSync(path.join(dir, f)));
console.log('✓ Backup written:', file);
