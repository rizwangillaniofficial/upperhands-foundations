// Local compatibility check only. For native MySQL see .github/workflows/database.yml.
import mysql from 'mysql2/promise'
import {DatabaseSync} from 'node:sqlite'
const db=new DatabaseSync(':memory:')
async function query(sql,a=[]){
 sql=sql.replace(/ ENGINE=.*/,'').replace(/,\s*INDEX\([^)]+\)/g,'').replace(/ FOR UPDATE$/,'')
 const stmt=db.prepare(sql)
 if(sql.startsWith('SELECT'))return [stmt.all(...a).map(r=>({...r,...(r.digest?{digest:Buffer.from(r.digest)}:{})}))]
 try{return [{affectedRows:stmt.run(...a).changes}]}catch(e){if(e.message.includes('UNIQUE constraint'))e.code='ER_DUP_ENTRY';throw e}
}
const pool={query,execute:query,end(){},release(){},getConnection:async()=>pool,beginTransaction:()=>db.exec('BEGIN'),commit:()=>db.exec('COMMIT'),rollback:()=>db.exec('ROLLBACK')}
mysql.createPool=()=>pool
process.env.UHF_MYSQL_TEST='1'
await import('./test.mjs')
