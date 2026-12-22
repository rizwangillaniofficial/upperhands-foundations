// Transactional email via SMTP (e.g. a Hostinger mailbox such as
// info@upperhandsfoundation.com). Credentials come only from environment
// variables: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.
// Returns null when SMTP is not configured so callers can degrade clearly
// instead of pretending an email was sent.
export function createMailer(env=process.env){
 const {SMTP_HOST,SMTP_PORT,SMTP_USER,SMTP_PASS,MAIL_FROM}=env
 if(!SMTP_HOST||!SMTP_USER||!SMTP_PASS||!MAIL_FROM)return null
 const port=Number(SMTP_PORT)||465
 let transport
 return async ({to,subject,text,html})=>{
  if(!transport){
   const {default:nodemailer}=await import('nodemailer')
   transport=nodemailer.createTransport({
    host:SMTP_HOST,port,secure:port===465,
    auth:{user:SMTP_USER,pass:SMTP_PASS},
    requireTLS:port===587,tls:{minVersion:'TLSv1.2'},
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000
   })
  }
  await transport.sendMail({from:MAIL_FROM,to,subject,text,html})
 }
}
