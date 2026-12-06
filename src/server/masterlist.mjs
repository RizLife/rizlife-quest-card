import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {HttpError} from './http.mjs';

export const normalizeInstitutionalEmail=value=>String(value??'').trim().toLowerCase();
const institutional=/^[^@\s]+@student\.apc\.edu\.ph$/;
const bad=message=>{throw new HttpError(400,message);};

// Bound the ZIP expansion before SheetJS reads an XLSX. Reject ZIP64, encryption,
// unsupported containers and forged/oversized central-directory entries.
export function checkWorkbookZip(bytes){
  let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){end=i;break;}
  if(end<0)bad('This XLSX file is damaged. Export it as CSV or XLSX again.');
  const count=bytes.readUInt16LE(end+10),size=bytes.readUInt32LE(end+12),start=bytes.readUInt32LE(end+16);
  if(!count||count>300||start+size>end||bytes.readUInt16LE(end+4)||bytes.readUInt16LE(end+6))bad('This workbook exceeds the supported import limits.');
  let offset=start,total=0;
  for(let n=0;n<count;n++){
    if(offset+46>end||bytes.readUInt32LE(offset)!==0x02014b50)bad('Invalid workbook directory.');
    const expanded=bytes.readUInt32LE(offset+24),packed=bytes.readUInt32LE(offset+20),local=bytes.readUInt32LE(offset+42);
    const flags=bytes.readUInt16LE(offset+8),method=bytes.readUInt16LE(offset+10);
    total+=expanded;
    if((flags&1)||![0,8].includes(method)||expanded>8_000_000||total>20_000_000||expanded>Math.max(packed,1)*250||local+30>start||bytes.readUInt32LE(local)!==0x04034b50)
      bad('Encrypted or unusually large workbooks cannot be imported. Use a smaller CSV or XLSX.');
    if(bytes.readUInt16LE(local+6)!==flags||bytes.readUInt16LE(local+8)!==method||local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28)+packed>start)
      bad('Invalid workbook entry.');
    if(!(flags&8)&&(bytes.readUInt32LE(local+18)!==packed||bytes.readUInt32LE(local+22)!==expanded))bad('Invalid workbook sizes.');
    const begin=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28);
    try{const output=method===8?inflateRawSync(bytes.subarray(begin,begin+packed),{maxOutputLength:Math.max(1,expanded)}):bytes.subarray(begin,begin+packed);if(output.length!==expanded)bad('Invalid workbook expansion size.');}
    catch{bad('Invalid or oversized compressed workbook entry.');}
    offset+=46+bytes.readUInt16LE(offset+28)+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32);
  }
  if(offset!==start+size)bad('Invalid workbook directory length.');
}

export async function parseMasterlist(file,options={}){
  if(!options||typeof options!=='object'||Array.isArray(options))bad('Invalid spreadsheet selections.');
  if(!file||!/^.+\.(csv|xlsx)$/i.test(file.name||'')||typeof file.data!=='string'||file.data.length>2_800_000||!/^[a-z0-9+/]*={0,2}$/i.test(file.data))bad('Upload a CSV or XLSX file up to 2 MB.');
  const bytes=Buffer.from(file.data,'base64');
  if(!bytes.length||bytes.length>2_000_000)bad('Upload a CSV or XLSX file up to 2 MB.');
  const xlsx=/\.xlsx$/i.test(file.name);
  if(xlsx)checkWorkbookZip(bytes);
  else if(bytes.includes(0))bad('CSV files must contain UTF-8 text.');
  const {read,utils}=await import('xlsx');
  let workbook;
  try{workbook=read(xlsx?bytes:bytes.toString('utf8').replace(/^\uFEFF/,''),{type:xlsx?'buffer':'string',raw:true,cellFormula:false,cellHTML:false,cellStyles:false,sheetRows:5032});}
  catch{bad('The spreadsheet could not be read. Export it as CSV or XLSX again.');}
  if(workbook.SheetNames.length>10)bad('Import a workbook with at most 10 worksheets.');
  const sheets=workbook.SheetNames.map(name=>{
    const sheet=workbook.Sheets[name],range=sheet['!fullref']||sheet['!ref']||'A1';
    const extent=utils.decode_range(range);
    if(extent.e.c>99||extent.e.r>5030)bad('Use at most 100 columns and 5,000 student rows per worksheet.');
    return {name,rows:utils.sheet_to_json(sheet,{header:1,defval:'',raw:false,blankrows:true})};
  });
  const score=sheet=>sheet.rows.slice(0,100).flat().filter(v=>institutional.test(normalizeInstitutionalEmail(v))).length;
  const best=[...sheets].sort((a,b)=>score(b)-score(a))[0];
  const sheet=sheets.find(s=>s.name===options.sheet)||best;
  if(options.sheet&&!sheets.some(s=>s.name===options.sheet))bad('Choose an available worksheet.');
  const headerPatterns={email:/e[ -]?mail|mail address|institutional account|microsoft account/i,name:/^(student[ _-]?)?(full[ _-]?)?name$|name of student/i,student_number:/student.*(id|no|number)|^id$|^student number$|^sr[ _-]?code$/i,section:/section|class code|block/i};
  const width=Math.max(1,...sheet.rows.map(r=>r.length));
  let headerRow=Number.isInteger(options.headerRow)?options.headerRow:sheet.rows.slice(0,30).findIndex(r=>r.some(v=>!String(v).includes('@')&&headerPatterns.email.test(String(v))));
  if(headerRow<0)headerRow=-1;
  if(headerRow< -1||headerRow>29)bad('Choose a header row from the first 30 rows, or no header.');
  const headers=Array.from({length:width},(_,i)=>String(sheet.rows[headerRow]?.[i]||'').trim().slice(0,100));
  const candidates=Array.from({length:width},(_,i)=>({index:i,header:headers[i],emails:sheet.rows.slice(headerRow+1).filter(r=>institutional.test(normalizeInstitutionalEmail(r[i]))).length}));
  const ranked=[...candidates].sort((a,b)=>b.emails-a.emails||Number(headerPatterns.email.test(b.header))-Number(headerPatterns.email.test(a.header)));
  let emailColumn=options.emailColumn;
  if(emailColumn===undefined)emailColumn=ranked[0]?.emails>0&&ranked[0].emails>(ranked[1]?.emails||0)?ranked[0].index:undefined;
  if(emailColumn===undefined){const named=candidates.filter(c=>headerPatterns.email.test(c.header));if(named.length===1)emailColumn=named[0].index;}
  const column=(key)=>Number.isInteger(options[key])?options[key]:headers.findIndex(v=>headerPatterns[key].test(v));
  const firstColumn=headers.findIndex(h=>/^(?:student[ _-]?)?(first|given)[ _-]?name$/i.test(h)),lastColumn=headers.findIndex(h=>/^(?:student[ _-]?)?(last|family)[ _-]?name$|^surname$/i.test(h)),middleColumn=headers.findIndex(h=>/^middle[ _-]?name$/i.test(h));
  const combinedNames=firstColumn>=0&&lastColumn>=0;
  let nameColumn=column('name');
  if(nameColumn===-1&&options.name===undefined&&combinedNames)nameColumn=-2;
  const studentColumn=column('student_number'),sectionColumn=column('section');
  for(const [key,i] of Object.entries({emailColumn,nameColumn,studentColumn,sectionColumn}))if(i!==undefined&&(!Number.isInteger(i)||i<(key==='nameColumn'&&combinedNames?-2:-1)||i>=width))bad('Choose an available column.');
  const metadata={sheets:sheets.map(s=>({name:s.name,emailCount:score(s)})),sheet:sheet.name,headerRow,emailColumn:emailColumn??null,name:nameColumn,combinedNames,student_number:studentColumn,section:sectionColumn,
    columns:headers.map((h,i)=>({index:i,label:`${utils.encode_col(i)}${h?' · '+h:''}`,sample:sheet.rows.slice(headerRow+1,headerRow+4).map(r=>String(r[i]||'').slice(0,80)).join(' / ')}))};
  if(emailColumn===undefined)return {...metadata,needsSelection:true,rows:[],records:[],counts:{}};
  const sectionValues=[...new Set(sheet.rows.slice(headerRow+1).map(r=>String(r[sectionColumn]||'').trim()).filter(Boolean))].sort();
  if(sectionValues.length>100||sectionValues.some(v=>v.length>150))bad('Use a section column with at most 100 distinct section names, each up to 150 characters.');
  const needsSection=sectionColumn>=0&&sectionValues.length>1&&!options.sectionValue;
  if(options.sectionValue&&!sectionValues.includes(options.sectionValue))bad('Choose an available section.');
  const seen=new Map(),rows=[],counts={valid:0,duplicates:0,invalid:0,excluded:0};
  for(let index=headerRow+1;index<sheet.rows.length;index++){
    const cells=sheet.rows[index];if(!cells.some(v=>String(v).trim()))continue;
    const email=normalizeInstitutionalEmail(cells[emailColumn]);
    const detectedName=nameColumn===-2?[cells[firstColumn],cells[middleColumn],cells[lastColumn]].filter(Boolean).join(' '):cells[nameColumn];
    const row={row:index+1,email,name:String(detectedName||'').replace(/\s+/g,' ').trim().slice(0,150),student_number:String(cells[studentColumn]||'').trim().slice(0,100),status:'valid'};
    if(options.sectionValue&&String(cells[sectionColumn]||'').trim()!==options.sectionValue){row.status='excluded';counts.excluded++;}
    else if(!institutional.test(email)||email.length>200){row.status=email?'invalid':'excluded';counts[row.status]++;}
    else if(seen.has(email)){
      row.status='duplicate';counts.duplicates++;
      const first=seen.get(email);if(first.status==='valid'){first.status='duplicate';counts.valid--;counts.duplicates++;}
    }else{seen.set(email,row);counts.valid++;}
    row.email=row.email.slice(0,250);
    rows.push(row);
  }
  const records=rows.filter(r=>r.status==='valid').map(({email,name,student_number})=>({email,name,student_number}));
  if(rows.length>5000)bad('Import at most 5,000 student rows.');
  return {...metadata,sectionValues,sectionValue:options.sectionValue||'',needsSelection:needsSection,counts,rows,records,
    digest:createHash('sha256').update(bytes).update(JSON.stringify({sheet:sheet.name,headerRow,emailColumn,nameColumn,studentColumn,sectionColumn,sectionValue:options.sectionValue||''})).digest('hex')};
}
