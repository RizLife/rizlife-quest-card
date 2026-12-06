// Local image processing. Originals never leave the device.
const preparedQuestEvidence=new WeakMap();
const evidencePreviewUrls=new Set();
function evidenceProgress(form,message,percent){
 const label=form?.querySelector('[data-upload-status]'),bar=form?.querySelector('[data-upload-progress]');
 if(label)label.textContent=message;
 if(bar){bar.hidden=false;if(Number.isFinite(percent))bar.value=percent;else bar.removeAttribute('value');}
}
async function optimizeQuestImage(file,{detail=false,onProgress=()=>{}}={}){
 if(!['image/jpeg','image/png','image/webp'].includes(file?.type)||file.size>15*1024*1024)throw new Error('Choose a JPG, PNG or WebP image smaller than 15 MB.');
 const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
 try{
   if(bitmap.width*bitmap.height>50_000_000)throw new Error('This image is unusually large. Crop to the relevant evidence before choosing it.');
   const target=(detail?300:150)*1024,limit=(detail?600:300)*1024,edges=detail?[2560]:[1800,1600,1440],qualities=detail?[.90,.86,.82]:[.84,.80,.76];
   let best;
   for(const [index,edge] of edges.entries()){
     const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
     canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
     const context=canvas.getContext('2d',{alpha:false});context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
     for(const [q,quality] of qualities.entries()){
       onProgress(Math.round((index*qualities.length+q)/(edges.length*qualities.length)*100));
       let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
       if(blob?.type!=='image/webp')blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
       if(!blob)throw new Error('This image could not be prepared. Choose another image.');
       const candidate={blob,width:canvas.width,height:canvas.height,detail:detail?'document':'standard'};
       if(blob.size<=limit&&!best)best=candidate;
       if(blob.size<=target){onProgress(100);return candidate;}
     }
   }
   if(best){onProgress(100);return best;}
   throw new Error(detail?'This detailed image is still too large. Crop to the relevant evidence or ask your teacher about an acceptable alternative.':'Small text may need more clarity. Try “Detailed text or screenshot”, or crop to the relevant evidence.');
 }finally{bitmap.close();}
}
function releaseEvidencePreview(image){
 if(evidencePreviewUrls.has(image?.src)){URL.revokeObjectURL(image.src);evidencePreviewUrls.delete(image.src);}
}
function clearEvidencePreviews(){for(const url of evidencePreviewUrls)URL.revokeObjectURL(url);evidencePreviewUrls.clear();}
window.addEventListener('pagehide',clearEvidencePreviews);
async function prepareEvidencePreview(input){
 const form=input.form||input.closest('form'),file=input.files?.[0],image=form?.querySelector('#image-preview'),error=form?.querySelector('[data-evidence-error]');
 if(!form||!image)return;
 const detail=Boolean(form.querySelector('[data-detailed-image]')?.checked),entry={file,detailChoice:detail,preparing:true};preparedQuestEvidence.set(form,entry);
 if(error)error.textContent='';
 const reuse=form.querySelector('[data-reuse-evidence]');if(reuse)reuse.checked=false;
 if(!file){removeEvidenceImage(form);return;}
 const button=form.querySelector('button[type=submit],.quest-submit-actions .button');if(button)button.disabled=true;
 releaseEvidencePreview(image);image.removeAttribute('src');image.hidden=true;
 form.querySelector('#remove-image').hidden=true;
 evidenceProgress(form,'Preparing your image…');
 try{
   const result=await optimizeQuestImage(file,{detail,onProgress:percent=>{if(preparedQuestEvidence.get(form)===entry)evidenceProgress(form,'Preparing your image…',percent);}});
   if(preparedQuestEvidence.get(form)!==entry||!form.isConnected)return;
   Object.assign(entry,result,{preparing:false});releaseEvidencePreview(image);
   image.src=URL.createObjectURL(result.blob);evidencePreviewUrls.add(image.src);image.hidden=false;image.alt='Prepared evidence preview. Check that small text is readable.';
   form.querySelector('#remove-image').hidden=false;
   evidenceProgress(form,`Image ready · ${Math.ceil(result.blob.size/1024)} KB. Check the preview before submitting.`,100);
 }catch(e){if(preparedQuestEvidence.get(form)===entry){entry.preparing=false;entry.error=e.message;if(error)error.textContent=e.message;form.querySelector('#remove-image').hidden=false;evidenceProgress(form,'Image needs attention.');}}
 finally{if(preparedQuestEvidence.get(form)===entry&&button)button.disabled=false;}
}
function changeEvidenceDetail(input){const form=input.closest('form'),file=form.querySelector('#evidence-image');if(file.files?.length)void prepareEvidencePreview(file);}
async function preparedImagePayload(form,file){
 const detail=Boolean(form?.querySelector('[data-detailed-image]')?.checked),entry=form&&preparedQuestEvidence.get(form);
 if(entry?.preparing)throw new Error('Your image is still being prepared.');
 if(entry?.error)throw new Error(entry.error);
 const result=entry?.file===file&&entry.detailChoice===detail&&entry.blob?entry:await optimizeQuestImage(file,{detail,onProgress:percent=>evidenceProgress(form,'Preparing your image…',percent)});
 return {type:result.blob.type,data:await readImage(result.blob),detail:result.detail};
}
function evidenceImageFields(quest,{required=true}={}){
 const prior=quest.submission?.status==='rejected'&&quest.submission.evidence_type==='image'?quest.submission:null;
 return `${prior?`<label class="evidence-reuse"><input type="checkbox" data-reuse-evidence value="${Number(prior.id)}" checked onchange="toggleEvidenceReuse(this)"><span>Keep my previous image</span></label>`:''}
   <label class="upload-drop">${icons.submit}<b>${prior?'Choose a replacement image':'Choose an image'}</b><small>JPG, PNG or WebP · up to 15 MB before preparation</small><input id="evidence-image" type="file" accept="image/jpeg,image/png,image/webp" ${!prior&&required?'required':''} onchange="previewEvidenceImage(this)"></label>
   <label class="evidence-detail"><input type="checkbox" data-detailed-image onchange="changeEvidenceDetail(this)"><span>Detailed text or screenshot <small>Keep small text clear.</small></span></label>
   <img id="image-preview" class="image-preview" alt="Prepared evidence preview. Check that small text is readable." hidden>
   <button id="remove-image" type="button" class="text-button" onclick="removeEvidenceImage(this.closest('form'))" hidden>Remove image</button>`;
}
function toggleEvidenceReuse(input){const form=input.closest('form'),file=form.querySelector('#evidence-image');file.required=!input.checked;if(input.checked){removeEvidenceImage(form);input.checked=true;file.required=false;evidenceProgress(form,'Your previous image will be kept. No new image upload is needed.',100);}}
function evidenceUploadStatus(){return '<div class="evidence-upload-status"><progress data-upload-progress max="100" hidden aria-label="Submission progress"></progress><p data-upload-status role="status" aria-live="polite"></p></div>';}
function uploadJsonWithProgress(path,options,onProgress){
 return new Promise((resolve,reject)=>{
   const xhr=new XMLHttpRequest();xhr.open(options.method||'POST',path);xhr.withCredentials=true;xhr.timeout=120000;
   for(const [key,value] of Object.entries(options.headers||{}))xhr.setRequestHeader(key,value);
   let last=-1;const abort=()=>xhr.abort(),cleanup=()=>options.signal?.removeEventListener('abort',abort);
   if(options.signal?.aborted){reject(new DOMException('Aborted','AbortError'));return;}options.signal?.addEventListener('abort',abort,{once:true});
   xhr.upload.onprogress=event=>{if(event.lengthComputable){const percent=Math.round(event.loaded/event.total*100);if(percent!==last){last=percent;onProgress(percent);}}};
   xhr.onload=()=>{cleanup();resolve(new Response(xhr.responseText,{status:xhr.status,headers:{'content-type':'application/json'}}));};
   xhr.onerror=()=>{cleanup();reject(new Error('Upload interrupted. Your response is still here; please retry.'));};
   xhr.ontimeout=()=>{cleanup();reject(new Error('Upload took too long. Your response is still here; please retry.'));};
   xhr.onabort=()=>{cleanup();reject(new DOMException('Aborted','AbortError'));};xhr.send(options.body);
 });
}
