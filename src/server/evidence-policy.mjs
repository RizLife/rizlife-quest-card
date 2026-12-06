import {HttpError} from './http.mjs';
import {httpUrl} from './validation.mjs';
export function evidencePolicy(value){
 if(value==null)throw new HttpError(400,'Choose at least one evidence type.');
 if(typeof value!=='object'||!Array.isArray(value.types)||!value.types.length||value.types.length>2||new Set(value.types).size!==value.types.length||value.types.some(t=>!['link','image'].includes(t))||!['either','both'].includes(value.mode)||value.mode==='both'&&value.types.length!==2)throw new HttpError(400,'Choose proof link, image upload, or both.');
 const instructions=String(value.instructions||'').trim();if(instructions.length>1000)throw new HttpError(400,'Evidence instructions must be at most 1,000 characters.');
 return {types:[...value.types].sort(),mode:value.mode,instructions};
}
export function validateEvidence(policy,body){
 if(!['link','image','text'].includes(body.type))throw new HttpError(400,'Choose a valid evidence type.');
 if(!policy)return;
 const link=body.type==='link'?body.evidence:body.proofLink;
 const image=body.type==='image'&&(Boolean(body.image)||Number.isSafeInteger(body.reuseImageFrom));
 if(link)httpUrl(link);
 if(body.type==='text'||link&&!policy.types.includes('link')||image&&!policy.types.includes('image')||policy.mode==='both'&&(!link||!image)||!link&&!image)throw new HttpError(400,policy.mode==='both'?'Provide both a proof link and an image.':'Provide an allowed proof link or image.');
}
