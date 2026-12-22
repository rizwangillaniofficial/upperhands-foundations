import {readFileSync} from 'node:fs'
import {insert} from './submit.mjs'
export async function connect(url){
 const {default:mysql}=await import('mysql2/promise')
 const pool=mysql.createPool({uri:url,allowPublicKeyRetrieval:true})
 for(const sql of readFileSync(new URL('./mysql.sql',import.meta.url),'utf8').split(';').filter(s=>s.trim()))await pool.query(sql)
 // Idempotent migrations for databases created before email verification.
 // Existing members are grandfathered as verified (DEFAULT 1).
 for(const [column,definition] of [['email_verified','TINYINT NOT NULL DEFAULT 1'],['photo','VARCHAR(500)'],['google_sub','VARCHAR(255)']]){
  try{
   const [rows]=await pool.query('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['members',column])
   if(!rows[0].n)await pool.query('ALTER TABLE members ADD COLUMN '+column+' '+definition)
  }catch{try{await pool.query('ALTER TABLE members ADD COLUMN '+column+' '+definition)}catch{}}
 }
 try{await pool.query('CREATE UNIQUE INDEX members_google_sub ON members(google_sub)')}catch{}
 async function transaction(fn){
  const c=await pool.getConnection()
  try{await c.beginTransaction();const v=await fn(c);await c.commit();return v}
  catch(e){await c.rollback();throw e}finally{c.release()}
 }
 async function add(c,args){
  const [[r]]=await c.query('SELECT COUNT(CASE WHEN email=? AND created>? THEN 1 END) AS perUser, COUNT(CASE WHEN created>? THEN 1 END) AS total FROM enquiries WHERE created>?',[...args.slice(9),args[10]])
  if(r.perUser>=5||r.total>=80)return {changes:0}
  await c.execute('INSERT INTO enquiries(ref,kind,cause,amount,name,email,message,lang,created) VALUES(?,?,?,?,?,?,?,?,?)',args.slice(0,9))
  return {changes:1}
 }
 return {
  mysql:true,close:()=>pool.end(),
  apply:(args,id)=>transaction(async c=>{
   if(!(await add(c,args)).changes)return false
   await c.execute('INSERT INTO applications(member_id,ref) VALUES(?,?)',[id,args[0]])
   return true
  }),
  prepare(sql){
   const query=sql.replace(/\bmember\b/g,'member_id').replace('INSERT OR IGNORE','INSERT')
   return {
    async all(...a){return (await pool.query(query,a))[0]},
    async get(...a){
     if(sql.startsWith('DELETE FROM oauth_pending'))return transaction(async c=>{
      const [[row]]=await c.execute('SELECT * FROM oauth_pending WHERE state=? AND browser=? AND expires>? FOR UPDATE',[...a,Date.now()])
      if(row)await c.execute('DELETE FROM oauth_pending WHERE state=?',[a[0]])
      return row
     })
     return (await pool.execute(query,a))[0][0]
    },
    async run(...a){
     if(sql===insert)return add(pool,a)
     try{return {changes:(await pool.execute(query,a))[0].affectedRows}}
     catch(e){if(e.code==='ER_DUP_ENTRY'&&sql.includes('OR IGNORE'))return {changes:0};throw e}
    }
   }
  }
 }
}
