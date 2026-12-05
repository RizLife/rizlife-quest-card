const verificationToken=location.hash.slice(1);
const statusNode=document.getElementById('verification-status');
const detail=document.getElementById('verification-detail');
const record=document.getElementById('verification-record');
const retry=document.getElementById('verification-retry');

async function verifyCertificate(){
  retry.hidden=true;
  record.hidden=true;
  delete statusNode.dataset.state;
  statusNode.textContent='Checking the issuance record…';
  detail.textContent='';
  if(!/^[a-f0-9]{64}\.[a-f0-9]{32}$/.test(verificationToken)){
    statusNode.textContent='Verification link unavailable';
    detail.textContent='Scan the original certificate QR code to open its verification link.';
    return;
  }
  try{
    const response=await fetch('/api/certificates/public-verify',{method:'POST',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({token:verificationToken})});
    if(response.status===404){
      statusNode.textContent='Public verification unavailable';
      detail.textContent='Contact the issuing institution if you need to confirm this certificate.';
      return;
    }
    if(response.status===429){
      statusNode.textContent='Verification limit reached';
      detail.textContent='Wait a minute before trying again.';
      retry.hidden=false;
      return;
    }
    if(!response.ok)throw new Error('Verification failed');
    const data=await response.json();
    statusNode.dataset.state=data.revoked?'revoked':'valid';
    statusNode.textContent=data.revoked?'Revoked certificate':'Valid certificate';
    detail.textContent=data.revoked?'The institution has revoked this issuance.':'Compare the details below with the printed certificate.';
    for(const node of record.querySelectorAll('[data-field]')){
      const field=node.dataset.field;
      node.textContent=field==='issuedAt'?new Intl.DateTimeFormat('en-PH',{dateStyle:'long',timeZone:'Asia/Manila'}).format(new Date(data[field])):data[field];
    }
    record.hidden=false;
  }catch{
    statusNode.textContent='Verification temporarily unavailable';
    detail.textContent='The issuance record could not be checked. Try again in a moment.';
    retry.hidden=false;
  }
}

retry.addEventListener('click',verifyCertificate);
void verifyCertificate();
