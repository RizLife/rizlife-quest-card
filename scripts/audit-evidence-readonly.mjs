// Explicit read-only configured-project inventory. No mutations or image downloads.
// Output contains aggregate storage/attempt data and faculty-authored quest definitions.
import {admin,config} from '../src/server/config.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
const output=resolve(process.argv[2]||'.openai/evidence-audit/current.json');
async function pages(table,columns,filter=q=>q){
 const result=[];
 for(let offset=0;offset<100000;offset+=1000){const {data,error}=await filter(admin.from(table).select(columns)).order('id').range(offset,offset+999);if(error)throw new Error(`${table}: ${error.code||error.message}`);result.push(...data);if(data.length<1000)return result;}
 throw new Error('Inventory exceeds the explicit 100,000-row safety bound.');
}
const counts=async(table,filter=q=>q)=>{const {count,error}=await filter(admin.from(table).select('*',{head:true,count:'exact'}));if(error)throw new Error(`${table}: ${error.code||error.message}`);return count;};
const [quests,sections,attempts,images,studentCount,membershipCount,bucketsResult]=await Promise.all([
 pages('quests','id,section_id,quest_slot,title,description,requirement,evidence_policy,active,draft'),
 pages('sections','id,name,academic_term,active'),
 pages('submissions','id,quest_id,student_id,evidence_type,status,submitted_at'),
 pages('submissions','id,quest_id,evidence',q=>q.eq('evidence_type','image')),
 counts('profiles',q=>q.eq('role','student')),counts('section_students'),admin.storage.listBuckets()
]);
if(bucketsResult.error)throw new Error('Bucket metadata could not be inventoried.');
const buckets=[];
for(const bucket of bucketsResult.data){
 let cursor,objects=[],complete=false,errorMessage;
 for(let page=0;page<100;page++){
   const {data,error}=await admin.storage.from(bucket.id).listV2({prefix:'',limit:1000,with_delimiter:false,...(cursor?{cursor}:{})});
   if(error){errorMessage=error.message;break;}
   objects.push(...(data.objects||[]));
   if(!data.hasNext){complete=true;break;}
   if(!data.nextCursor||data.nextCursor===cursor){errorMessage='Invalid inventory cursor';break;}cursor=data.nextCursor;
 }
 const sizes=objects.map(o=>Number(o.metadata?.size||0)).sort((a,b)=>a-b),sumBytes=sizes.reduce((a,b)=>a+b,0);
 const references=new Map();for(const image of images)references.set(image.evidence,(references.get(image.evidence)||0)+1);
 buckets.push({id:bucket.id,public:bucket.public,fileSizeLimit:bucket.file_size_limit,allowedMimeTypes:bucket.allowed_mime_types,
   complete,error:errorMessage||null,objectCount:objects.length,bytes:sumBytes,minBytes:sizes[0]||0,medianBytes:sizes[Math.floor(sizes.length/2)]||0,p95Bytes:sizes[Math.min(sizes.length-1,Math.floor(sizes.length*.95))]||0,maxBytes:sizes.at(-1)||0,
   ...(bucket.id==='submission-evidence'?{referencedObjects:objects.filter(o=>references.has(o.name)).length,unreferencedObjectCount:objects.filter(o=>!references.has(o.name)).length,missingReferencedObjects:[...references.keys()].filter(p=>!/^https?:/i.test(p)&&!objects.some(o=>o.name===p)).length}:{}),
   mimeCounts:objects.reduce((m,o)=>{const type=o.metadata?.mimetype||'unknown';m[type]=(m[type]||0)+1;return m;},{})});
}
const pairs=new Map();for(const a of attempts){const k=`${a.student_id}:${a.quest_id}`;pairs.set(k,(pairs.get(k)||0)+1);}
const perType=attempts.reduce((r,a)=>{r[a.evidence_type]=(r[a.evidence_type]||0)+1;return r;},{});
const perStatus=attempts.reduce((r,a)=>{r[a.status]=(r[a.status]||0)+1;return r;},{});
const inventory={at:new Date().toISOString(),projectHost:new URL(config.supabaseUrl).hostname,readOnly:true,studentCount,membershipCount,
 sections,quests,attemptCount:attempts.length,distinctStudentQuestPairs:pairs.size,additionalAttempts:attempts.length-pairs.size,perType,perStatus,imageReferences:images.length,distinctImageReferences:new Set(images.map(r=>r.evidence)).size,buckets};
await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(inventory,null,2));
console.log(JSON.stringify({output,projectHost:inventory.projectHost,students:studentCount,quests:quests.length,attempts:attempts.length,buckets:buckets.map(b=>({id:b.id,complete:b.complete,objects:b.objectCount,bytes:b.bytes,error:b.error}))}));
