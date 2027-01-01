const { Pool } = require('pg');
const pg = require('pg');
pg.types.setTypeParser(1082, v => v); // keep dates as YYYY-MM-DD
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8 });
pool.on('error', e => console.error('database connection dropped:', e.message));
const rows = async (sql, args) => (await pool.query(sql, args)).rows;
const one = async (sql, args) => (await rows(sql, args))[0];
module.exports = { pool, rows, one };
