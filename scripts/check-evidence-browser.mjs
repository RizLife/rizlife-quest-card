// Real browser processing and DOM, isolated loopback data. No production writes.
import {pathToFileURL} from 'node:url';import {mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';import assert from 'node:assert/strict';
import {validateEvidenceImage} from '../src/server/evidence-storage.mjs';
const {chromium}=await import(pathToFileURL(process.env.RIZLIFE_PLAYWRIGHT_MODULE).href),browser=await chromium.launch({headless:true,executablePath:process.env.RIZLIFE_BROWSER_EXECUTABLE});
const base=`http://127.0.0.1:${process.env.RIZLIFE_FIXTURE_PORT||8904}`,out=resolve('.openai/evidence-audit');await mkdir(out,{recursive:true});
let samplePreview;
const quest={id:1,section_id:1,quest_slot:1,title:'Illustrative evidence task',description:'Provide a clear image and a shareable proof link.',requirement:'Provide the configured evidence.',active:true,evidence_policy:{types:['image','link'],mode:'both',instructions:'Keep small text readable.'},submission:null};
const errors=[],sent=[];let fail=true,historyRequests=0;
try{
 const page=await browser.newPage({viewport:{width:375,height:900},reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.route('**/api/student/card',r=>r.fulfill({json:{quests:[quest]}}));
 await page.route('**/api/quests/1/submit',r=>{
   const body=r.request().postDataJSON();sent.push(body);if(body.image)validateEvidenceImage(body.image);
   if(fail){fail=false;return r.fulfill({status:503,json:{error:'Upload interrupted. Please retry.'}});}
   if(body.image)samplePreview=body.image.data;
   quest.submission={id:51,quest_id:1,status:'submitted',evidence_type:'image',evidence:'student/1/image.webp',evidence_url:samplePreview,proof_link:body.proofLink,submitted_at:new Date().toISOString()};
   return r.fulfill({json:{ok:true,submission:quest.submission}});
 });
 await page.goto(base+'/quests?portal=student');await page.locator('.quest-ball-tile[data-quest-id="1"]').waitFor();
 const benchmark=await page.evaluate(async()=>{
   const metrics=[];let photo,documentCrop,originalCrop;
   async function priorCompression(file){
     const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
     const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
     for(const quality of [.86,.76,.65]){let blob=await new Promise(r=>canvas.toBlob(r,'image/webp',quality));if(blob?.type!=='image/webp')blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',quality));if(blob.size<=600*1024)return {bytes:blob.size,width:canvas.width,height:canvas.height};}
     return {error:'Cannot fit prior limit'};
   }
   for(const kind of ['photo','document']){
     const c=document.createElement('canvas');c.width=kind==='photo'?2400:1800;c.height=kind==='photo'?1600:2400;const ctx=c.getContext('2d');ctx.fillStyle='#fdfbf4';ctx.fillRect(0,0,c.width,c.height);
     if(kind==='photo'){
       const data=ctx.createImageData(c.width,c.height);let seed=17;
       for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){seed=(seed*1664525+1013904223)>>>0;const i=(y*c.width+x)*4,noise=(seed>>>24)/12;data.data[i]=70+x/c.width*90+noise;data.data[i+1]=100+y/c.height*85+noise;data.data[i+2]=145+Math.sin(x/160)*25+noise;data.data[i+3]=255;}ctx.putImageData(data,0,0);
       for(let i=0;i<60;i++){ctx.fillStyle=i%2?'#c3b68b':'#243d54';ctx.fillRect(i*45,i%5*180,20,900);}
     }else{ctx.fillStyle='#142447';ctx.font='bold 58px serif';ctx.fillText('RizLife academic evidence — sample',80,100);ctx.font='24px sans-serif';for(let i=0;i<70;i++)ctx.fillText(`${i+1}. Readable sample text: Rizal, civic responsibility and historical evidence.`,80,180+i*30);}
     const blob=await new Promise(r=>c.toBlob(r,'image/png')),file=new File([blob],kind+'.png',{type:'image/png'}),start=performance.now(),result=await optimizeQuestImage(file,{detail:kind==='document'});
     const milliseconds=Math.round(performance.now()-start),prior=await priorCompression(file);
     metrics.push({kind,inputBytes:blob.size,prior,outputBytes:result.blob.size,width:result.width,height:result.height,type:result.blob.type,milliseconds});
     if(kind==='photo')photo=await readImage(blob);
     else{
       const before=document.createElement('canvas');before.width=1100;before.height=340;before.getContext('2d').drawImage(c,0,0,1100,340,0,0,1100,340);originalCrop=before.toDataURL('image/png');
       const after=await createImageBitmap(result.blob);before.getContext('2d').drawImage(after,0,0,1100,340,0,0,1100,340);after.close();documentCrop=before.toDataURL('image/png');
     }
   }
   const native=HTMLCanvasElement.prototype.toBlob;
   HTMLCanvasElement.prototype.toBlob=function(callback,type,quality){return native.call(this,callback,type==='image/webp'?'image/png':type,quality);};
   const fallback=await optimizeQuestImage(new File([await (await fetch(photo)).blob()],'fallback.png',{type:'image/png'}));HTMLCanvasElement.prototype.toBlob=native;
   // Camera EXIF orientation 6 must rotate the decoded image before re-encoding.
   const camera=document.createElement('canvas');camera.width=200;camera.height=100;camera.getContext('2d').fillRect(0,0,200,100);
   const jpeg=new Uint8Array(await(await new Promise(r=>camera.toBlob(r,'image/jpeg'))).arrayBuffer());
   const exif=new Uint8Array([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0]);
   const oriented=await optimizeQuestImage(new File([jpeg.slice(0,2),exif,jpeg.slice(2)],'camera.jpg',{type:'image/jpeg'}));
   window.evidenceEncodeCount=0;HTMLCanvasElement.prototype.toBlob=function(...args){window.evidenceEncodeCount++;return native.apply(this,args);};
   return {metrics,photo,documentCrop,originalCrop,fallbackType:fallback.blob.type,orientation:{width:oriented.width,height:oriented.height}};
 });
 assert.equal(benchmark.fallbackType,'image/jpeg');assert.deepEqual(benchmark.orientation,{width:100,height:200});
 for(const m of benchmark.metrics)assert.ok(m.outputBytes<=(m.kind==='document'?600:300)*1024);
 const file=Buffer.from(benchmark.photo.split(',')[1],'base64');delete benchmark.photo;
 await writeFile(resolve(out,'document-before-crop.png'),Buffer.from(benchmark.originalCrop.split(',')[1],'base64'));await writeFile(resolve(out,'document-after-crop.png'),Buffer.from(benchmark.documentCrop.split(',')[1],'base64'));delete benchmark.originalCrop;delete benchmark.documentCrop;
 await page.locator('[data-quest-id="1"]').click();await page.locator('#policy-proof-link').fill('https://example.org/retained-written-work');
 await page.locator('#evidence-image').setInputFiles({name:'camera-sample.png',mimeType:'image/png',buffer:file});await page.locator('[data-upload-status]').filter({hasText:'Image ready'}).waitFor();
 const encodeCount=await page.evaluate(()=>window.evidenceEncodeCount);assert.ok(encodeCount>0);assert.equal(await page.locator('#image-preview').isVisible(),true);
 await page.locator('[data-upload-status]').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,'student-prepared-mobile.png')});
 await page.getByRole('button',{name:'Submit for review',exact:true}).click();await page.locator('[data-evidence-error]').filter({hasText:'Upload interrupted'}).waitFor();
 assert.equal(await page.locator('#policy-proof-link').inputValue(),'https://example.org/retained-written-work');assert.equal(await page.locator('#evidence-image').evaluate(el=>el.files.length),1);
 await page.getByRole('button',{name:'Submit for review',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('modal'));assert.equal(await page.evaluate(()=>window.evidenceEncodeCount),encodeCount);
 quest.submission={...quest.submission,id:50,status:'rejected',feedback:'Please correct the evidence link.'};await page.reload();await page.locator('[data-quest-id="1"]').click();
 assert.equal(await page.locator('[data-reuse-evidence]').isChecked(),true);await page.locator('#policy-proof-link').fill('https://example.org/corrected-link');
 await page.locator('[data-reuse-evidence]').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,'student-reuse-mobile.png')});await page.getByRole('button',{name:'Submit for review',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('modal'));
 assert.equal(sent.at(-1).reuseImageFrom,50);assert.equal(sent.at(-1).image,undefined);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const faculty=await browser.newPage({viewport:{width:1366,height:900}});faculty.on('pageerror',e=>errors.push(e.message));
 await faculty.route('**/api/teacher/submissions/100',r=>r.fulfill({json:{submission:{id:100,status:'submitted',quest,title:quest.title,student_name:'Illustrative student',student_id:'student-1-1',section_id:1,evidence_type:'image',evidence_url:samplePreview,submitted_at:'2026-12-01T01:00:00Z',review_history:[{id:99,status:'rejected',attempt_number:1,feedback:'Earlier feedback preserved',reviewer_name:'Authorized faculty',evidence_type:'image'}],historyTotal:1}}}));
 await faculty.route('**/api/teacher/submissions/99',r=>{historyRequests++;return r.fulfill({json:{submission:{id:99,evidence_type:'image',evidence_url:samplePreview}}});});
 await faculty.goto(base+'/reviews/my-classes/1?portal=teacher');await faculty.getByRole('button',{name:'By submission',exact:true}).click();await faculty.locator('.faculty-review-table').waitFor();
 await faculty.evaluate(()=>{state.teacher.reviews=[{id:100,title:'Illustrative evidence task'}];void openReview(100);});await faculty.locator('.review-history').waitFor();assert.equal(historyRequests,0);
 await faculty.locator('.review-history summary').click();await faculty.getByRole('button',{name:'View evidence',exact:true}).click();await faculty.locator('.historical-evidence img').waitFor();assert.equal(historyRequests,1);
 await faculty.getByRole('button',{name:'Hide evidence',exact:true}).click();await faculty.getByRole('button',{name:'View evidence',exact:true}).click();assert.equal(historyRequests,1);
 await faculty.locator('.historical-evidence img').scrollIntoViewIfNeeded();await faculty.screenshot({path:resolve(out,'faculty-history-desktop.png')});await faculty.setViewportSize({width:375,height:900});assert.equal(await faculty.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await faculty.locator('.historical-evidence img').scrollIntoViewIfNeeded();await faculty.screenshot({path:resolve(out,'faculty-history-mobile.png')});assert.deepEqual(errors,[]);
 await writeFile(resolve(out,'browser-results.json'),JSON.stringify({...benchmark,requestCount:sent.length,linkOnlyReuse:true,historyRequests,errors},null,2));console.log(JSON.stringify(benchmark));
}finally{await browser.close();}
