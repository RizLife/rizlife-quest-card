import {createHash, randomUUID} from 'node:crypto';
import {imageSize} from 'image-size';
import {HttpError} from './http.mjs';
const types=new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']]);
export const EVIDENCE_BUCKET='submission-evidence';
export function validateEvidenceImage(image){
 const type=String(image?.type||'').toLowerCase(),extension=types.get(type);
 if(!extension)throw new HttpError(400,'Choose a JPG, PNG or WebP image.');
 if(image.detail!==undefined&&!['standard','document'].includes(image.detail))throw new HttpError(400,'Choose a supported image quality mode.');
 const encoded=String(image.data||'').replace(/^data:[^;]+;base64,/,''),detailed=image.detail==='document',legacy=image.detail===undefined;
 if(!encoded||encoded.length>820000||!/^[a-z0-9+/]*={0,2}$/i.test(encoded))throw new HttpError(400,'The image could not be read.');
 // Already-open older clients keep their former ceiling during deployment.
 const buffer=Buffer.from(encoded,'base64'),maxBytes=(detailed||legacy?600:300)*1024,maxDimension=detailed?2560:1800;
 if(!buffer.length||buffer.length>maxBytes)throw new HttpError(400,detailed?'Detailed evidence must be 600 KB or smaller.':'Image evidence must be 300 KB or smaller. Use detailed-image mode when small text needs extra clarity.');
 const signature=type==='image/jpeg'?buffer[0]===255&&buffer[1]===216&&buffer[2]===255:type==='image/png'?buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):buffer.subarray(0,4).toString()==='RIFF'&&buffer.subarray(8,12).toString()==='WEBP';
 if(!signature)throw new HttpError(400,'The file does not match its image type.');
 let dimensions;try{dimensions=imageSize(buffer);}catch{throw new HttpError(400,'The image could not be read.');}
 if(!dimensions.width||!dimensions.height||Math.max(dimensions.width,dimensions.height)>maxDimension)throw new HttpError(400,`Image evidence must fit within ${maxDimension} pixels on each side.`);
 return {buffer,type,extension,digest:createHash('sha256').update(buffer).digest('hex')};
}
export async function storeEvidenceImage(admin,userId,questId,image,reserveUpload){
 const validated=validateEvidenceImage(image),{buffer,type,extension,digest}=validated,suffix=`-${digest}.${extension}`;
 // Reuse older randomly named objects only within the student's own quest.
 const {data:prior,error}=await admin.from('submissions').select('evidence,evidence_removed_at').eq('student_id',userId).eq('quest_id',questId).eq('evidence_type','image').like('evidence',`${userId}/${questId}/%${suffix}`).order('id',{ascending:false}).limit(1).maybeSingle();
 if(error)throw error;
 if(prior?.evidence&&!prior.evidence_removed_at){const {error:missing}=await admin.storage.from(EVIDENCE_BUCKET).info(prior.evidence);if(!missing)return {...validated,path:prior.evidence,reused:true};if(!['404','not_found'].includes(String(missing.statusCode||missing.code)))throw new HttpError(503,'The previous image could not be checked. Please retry.');}
 let path=`${userId}/${questId}/sha256-${digest}.${extension}`;
 if(reserveUpload && !await reserveUpload(path)){
   path=`${userId}/${questId}/${randomUUID()}${suffix}`;
   if(!await reserveUpload(path))throw new HttpError(409,'The image could not be reserved. Please retry.');
 }
 // Immutable per-owner/per-quest content address. Concurrent identical uploads
 // converge on one object; no request may overwrite or delete another's evidence.
 const {error:uploadError}=await admin.storage.from(EVIDENCE_BUCKET).upload(path,buffer,{contentType:type,cacheControl:'3600',upsert:false});
 if(uploadError&&!['409', 'Duplicate'].includes(String(uploadError.statusCode||uploadError.code||''))&&!/already exists|duplicate/i.test(uploadError.message||''))throw new HttpError(503,'The image upload failed. Your response is still here; please retry.');
 if(uploadError){const {error:missing}=await admin.storage.from(EVIDENCE_BUCKET).info(path);if(missing)throw new HttpError(503,'The uploaded image could not be confirmed. Please retry.');}
 return {...validated,path,reused:Boolean(uploadError)};
}
export async function reusableEvidence(admin,userId,questId,submissionId){
 if(!Number.isSafeInteger(submissionId)||submissionId<1)throw new HttpError(400,'Choose an existing image or upload a replacement.');
 const {data,error}=await admin.from('submissions').select('evidence,evidence_type,evidence_removed_at').eq('id',submissionId).eq('student_id',userId).eq('quest_id',questId).maybeSingle();
 if(error)throw error;
 if(!data||data.evidence_removed_at||data.evidence_type!=='image'||data.evidence.includes('..'))throw new HttpError(403,'That image is not available for this quest.');
 if(!data.evidence.startsWith(`${userId}/${questId}/`)){
   const result=await admin.rpc('student_transfer_evidence',{p_student:userId,p_quest:questId,p_path:data.evidence});
   if(result.error||result.data!==true)throw new HttpError(403,'That image is not available for this quest.');
 }
 const {error:missing}=await admin.storage.from(EVIDENCE_BUCKET).info(data.evidence);
 if(missing)throw new HttpError(409,'The previous image is unavailable. Please choose a replacement.');
 return data.evidence;
}
export function sameEvidenceAttempt(current,type,evidence,proofLink=''){
 return Boolean(current&&current.evidence_type===type&&current.evidence===evidence&&(current.proof_link||'')===(proofLink||''));
}
export function createEvidenceSigner(admin,{now=Date.now}={}){
 const cache=new Map();
 return async rows=>{
   const paths=[...new Set(rows.filter(r=>r.evidence_type==='image'&&!r.evidence_removed_at&&r.evidence&&!/^https?:/i.test(r.evidence)).map(r=>r.evidence))];
   if(!paths.length)return rows.map(r=>r.evidence_type==='image'&&/^https?:/i.test(r.evidence)?{...r,evidence_url:r.evidence}:r);
   for(const [path,entry] of cache)if(entry.until<=now())cache.delete(path);
   const urls=new Map(paths.filter(p=>cache.has(p)).map(p=>[p,cache.get(p).url]));
   const missing=paths.filter(p=>!cache.has(p));
   if(missing.length){
     const {data,error}=await admin.storage.from(EVIDENCE_BUCKET).createSignedUrls(missing,3600);if(error)throw error;
     for(let i=0;i<missing.length;i++)if(data[i]?.signedUrl){urls.set(missing[i],data[i].signedUrl);cache.set(missing[i],{url:data[i].signedUrl,until:now()+300000});}
     while(cache.size>512)cache.delete(cache.keys().next().value);
     // Large authorized batches may exceed cache capacity; use this response's
     // URLs directly instead of dropping an image from the current response.
   }
   return rows.map(r=>({...r,evidence_url:r.evidence_type==='image'&&!r.evidence_removed_at?(/^https?:/i.test(r.evidence)?r.evidence:urls.get(r.evidence)||null):null}));
 };
}
