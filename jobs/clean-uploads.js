// Removes files that never made it into a post, or whose post or account was deleted.
const { pool } = require('../lib/db');
require('../lib/media').cleanUnused()
  .then(n => { console.log(`Removed ${n} unused files`); return pool.end(); })
  .catch(e => { console.error('Cleaning failed:', e.message); process.exit(1); });
