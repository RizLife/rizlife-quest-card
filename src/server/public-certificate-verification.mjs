import {createHmac,timingSafeEqual} from 'node:crypto';
import {isIP,SocketAddress} from 'node:net';
import {HttpError,parseJsonBody,sendJson} from './http.mjs';

export function publicCertificateVerificationEnabled(env=process.env){
  return env.RIZLIFE_PUBLIC_CERTIFICATE_VERIFICATION==='true' &&
    /^[a-f0-9]{64}$/i.test(env.RIZLIFE_CERTIFICATE_RATE_SECRET||'');
}

function verificationMac(token,secret){
  return createHmac('sha256',Buffer.from(secret,'hex')).update('rizlife-public-certificate:').update(token)
    .digest().subarray(0,16);
}

export function signPublicVerificationToken(token,env=process.env){
  return token+'.'+verificationMac(token,env.RIZLIFE_CERTIFICATE_RATE_SECRET).toString('hex');
}

export async function verifyPublicCertificate({req,res,admin,env=process.env}){
  const unavailable=()=>sendJson(res,404,{error:'Certificate verification unavailable.'});
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy','no-referrer');
  if(!publicCertificateVerificationEnabled(env))return unavailable();
  if(req.method!=='POST')return sendJson(res,405,{error:'Use the certificate QR link.'},{Allow:'POST'});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return unavailable();
  const body=await parseJsonBody(req,1024);
  const signed=body?.token;
  if(typeof signed!=='string'||!/^[a-f0-9]{64}\.[a-f0-9]{32}$/.test(signed))return unavailable();
  const [token,tag]=signed.split('.');
  if(!timingSafeEqual(verificationMac(token,env.RIZLIFE_CERTIFICATE_RATE_SECRET),Buffer.from(tag,'hex')))return unavailable();
  const ip=env.VERCEL==='1'?req.headers['x-vercel-forwarded-for']:req.socket?.remoteAddress;
  const kind=typeof ip==='string'?isIP(ip):0;
  if(!kind)throw new HttpError(503,'Certificate verification is temporarily unavailable.');
  const normalized=new SocketAddress({address:ip,family:kind===6?'ipv6':'ipv4'}).address;
  // A fixed number of keyed buckets bounds cardinality and avoids storing IP addresses.
  const bucket=createHmac('sha256',Buffer.from(env.RIZLIFE_CERTIFICATE_RATE_SECRET,'hex'))
    .update('rizlife-verification-rate:').update(normalized).digest().readUInt16BE() & 4095;
  const {data,error}=await admin.rpc('scholar_public_verify',{p_token:token,p_bucket:bucket});
  if(error)throw new HttpError(503,'Certificate verification is temporarily unavailable.');
  if(data?.limited)return sendJson(res,429,{error:'Too many verification requests. Try again in a minute.'},{'Retry-After':'60'});
  if(!data)return unavailable();
  const {certificateId,recipient,achievementTitle,issuedAt,revoked}=data;
  return sendJson(res,200,{certificateId,recipient,achievementTitle,issuingInstitution:'Asia Pacific College',issuedAt,revoked});
}
