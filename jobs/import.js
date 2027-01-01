const { pool } = require('../lib/db');
require('../lib/catalogue').runImport()
  .then(r => { console.log(r.busy ? 'Another import is already running' : `Imported ${r.added} titles from ${r.source}${r.problems ? '. Problems: ' + r.problems : ''}`); return pool.end(); })
  .catch(e => { console.error('Import failed:', e.message); process.exit(1); });
