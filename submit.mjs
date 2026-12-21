export function validate(data,causes){
 if(!data||typeof data!=='object'||data.website||data.consent!=='on')return null
 const get=k=>typeof data[k]==='string'?data[k].trim():''
 const name=get('name'),email=get('email').toLowerCase(),kind=get('kind'),cause=get('cause'),amount=get('amount'),message=get('message'),lang=get('lang')
 if(!['question','support','partner','volunteer','donation'].includes(kind)||
 !['general',...causes].includes(cause)||!['en','ar','bn','da','nl','fr','de','nb','es','sv','tr','ur'].includes(lang)||
 name.length<2||name.length>100||/[\u0000-\u001f]/.test(name)||
 email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||
 (amount&&(kind!=='donation'||!/^[1-9]\d{0,7}$/.test(amount)))||
 message.length>1500||(!message&&kind!=='donation'))return null
 return [crypto.randomUUID(),kind,cause,amount?Number(amount):null,name,email,message,lang,Date.now()]
}
export const insert=`INSERT INTO enquiries(ref,kind,cause,amount,name,email,message,lang,created)
 SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM enquiries WHERE email=? AND created>?)<5
 AND (SELECT COUNT(*) FROM enquiries WHERE created>?)<80`
export function params(row){return [...row,row[5],row[8]-3600000,row[8]-60000]}
export const statusQuery='SELECT enquiries.ref,status FROM applications JOIN enquiries ON enquiries.ref=applications.ref WHERE member=?'
export function applicationRow(user,data,causes){
 if(!user||typeof data?.city!=='string'||data.city.trim().length<2||data.city.length>100||typeof data.message!=='string'||!data.message.trim())return null
 return validate({...data,kind:'volunteer',name:user.name,email:user.email,amount:'',message:data.city.trim()+'\n'+data.message.trim()},causes)
}
