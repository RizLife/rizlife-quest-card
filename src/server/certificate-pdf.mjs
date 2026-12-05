import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import {readFileSync} from 'node:fs';

// Preserve this renderer and its embedded font when adding certificate templates.
const v1Font=readFileSync(new URL('./certificate-assets/v1/noto-sans.woff',import.meta.url));
const formatDate=new Intl.DateTimeFormat('en-PH',{dateStyle:'long',timeZone:'Asia/Manila'});

export async function certificatePdf(certificate,verification){
  if(!Number.isSafeInteger(certificate.template_version)||certificate.template_version<1)
    throw new Error('Certificate template version is unavailable.');
  const heading=certificate.heading||'Certificate of Completion';
  const doc=new PDFDocument({size:'A4',layout:'landscape',margin:0,compress:true,
    info:{Title:'RizLife '+heading,CreationDate:new Date(certificate.issued_at)}});
  const output=new Promise((resolve,reject)=>{
    const chunks=[];
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);
  });
  const {width,height}=doc.page;
  const navy='#14254b',gold='#a7761f',paper=({white:'#fff',parchment:'#f8eddb',ivory:'#fffaf0'})[certificate.palette]||'#fffaf0';
  const text=(value,y,size,{color=navy,x=85,area=width-170,font='Scholar',align='center',maxHeight=size*1.42}={})=>{
    const label=String(value).normalize('NFC');
    doc.font(font).fillColor(color).fontSize(size);
    while(doc.heightOfString(label,{width:area})>maxHeight&&size>8)doc.fontSize(--size);
    doc.text(label,x,y,{width:area,align});
  };
  doc.registerFont('Scholar',v1Font);
  doc.rect(0,0,width,height).fill(paper);
  doc.rect(27,27,width-54,height-54).lineWidth(2.2).stroke(gold);
  doc.rect(34,34,width-68,height-68).lineWidth(.6).stroke(gold);
  const cx=width/2;
  doc.circle(cx,108,34).lineWidth(1.2).fillAndStroke(navy,gold);
  doc.circle(cx,108,28).lineWidth(.6).stroke('#e8bc4d');
  doc.moveTo(cx-16,107).lineTo(cx,117).lineTo(cx+16,107).lineTo(cx,101).closePath().fill('#e8bc4d');
  for(const side of [-1,1])for(let leaf=0;leaf<5;leaf++){
    const x=cx+side*(41+leaf*3),y=126-leaf*10;
    doc.save().rotate(side*(leaf*12+15),{origin:[x,y]}).ellipse(x,y,3,8).fill(gold).restore();
  }
  text('RIZLIFE  ·  ASIA PACIFIC COLLEGE',153,12,{color:gold});
  text(heading,178,37,{font:heading==='Certificate of Completion'?'Times-Roman':'Scholar',maxHeight:53});
  text('Awarded to',242,13);
  text(certificate.recipient,268,34,{x:65,area:width-130,maxHeight:52});
  doc.moveTo(cx-190,330).lineTo(cx+190,330).lineWidth(.7).stroke(gold);
  text(certificate.award_title,345,22,{color:gold});
  text(certificate.achievement,389,13,{maxHeight:28});
  text([certificate.course_title,certificate.section_name,certificate.term].filter(Boolean).join('  ·  '),420,12,{maxHeight:36});
  text(certificate.issuer,475,14,{x:86,area:320,align:'left',maxHeight:34});
  const attribution=certificate.electronic_attestation?'Electronically attested by the issuing professor':'Issuing professor';
  text(attribution+'  ·  '+formatDate.format(new Date(certificate.issued_at)),512,10,{x:86,area:420,align:'left'});
  if(verification){
    const matrix=QRCode.create(verification,{errorCorrectionLevel:'M'}).modules;
    const unit=2, side=(matrix.size+8)*unit,x=width-62-side,y=height-47-side;
    doc.rect(x,y,side,side).fill('#fff');
    for(let r=0;r<matrix.size;r++)for(let c=0;c<matrix.size;c++){
      if(matrix.get(r,c))doc.rect(x+(c+4)*unit,y+(r+4)*unit,unit,unit);
    }
    doc.fill(navy);
    text('Certificate ID  '+certificate.id,height-64,9,{x:78,area:430,align:'left'});
  }else{
    text('PREVIEW  ·  UNISSUED',height-64,12,{color:gold,x:78,area:430,align:'left'});
  }
  doc.end();
  return output;
}
