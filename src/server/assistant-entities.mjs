export const normalizeEntity=value=>value.normalize('NFKC').replace(/\p{Pd}/gu,'-').trim().replace(/\s+/g,' ').toLocaleLowerCase('en');

const escaped=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const sectionCode=/^([\p{L}]{1,12})[ _-]?(\d{2,9}(?:[\p{L}]+\d*|[-_][\p{L}\p{N}]+)?)$/iu;
const directCode=/(?<![\p{L}\p{N}_-])[\p{L}]{1,12}[_-]?\d{2,9}(?:[\p{L}]+\d*|[-_][\p{L}\p{N}]+)?(?![\p{L}\p{N}_-])/giu;
const spacedCode=/(?<![\p{L}\p{N}_-])([\p{L}]{1,12}) +\d{2,9}(?:[\p{L}]+\d*|[-_][\p{L}\p{N}]+)?(?![\p{L}\p{N}_-])/giu;
const quotedLabels={faculty:'faculty(?: member)?|teacher|professor|guro',student:'student|learner|estudyante',activity:'quest|activity|assignment|task|gawain'};
const quotedPattern=label=>`\\b(?:${label})\\s+(?:named\\s+)?["“']([^"”']{1,100})["”']`;

function codeKey(value){
  const match=normalizeEntity(value).match(sectionCode);
  return match?match[1]+match[2]:null;
}

export const isSectionCode=value=>codeKey(value)!==null;

function sectionLabel(section){return section.name.split(/\s+·\s+/,1)[0];}

export function literalEntity(question,name){
  return new RegExp(`(?<![\\p{L}\\p{N}_-])${escaped(normalizeEntity(name))}(?![\\p{L}\\p{N}_-])`,'u').test(normalizeEntity(question));
}

export function explicitClasses(question,catalog){
  const text=question.normalize('NFKC').replace(/\p{Pd}/gu,'-').replace(/\s+/g,' ')
    .replace(new RegExp(quotedPattern(Object.values(quotedLabels).join('|')),'giu'),' ')
    .replace(/\b(?:task|quest|activity|assignment|gawain)\s*#?\s*\d{1,2}(?![\p{L}\p{N}_-])/giu,' ');
  const prefixes=new Set(catalog.map(section=>normalizeEntity(sectionLabel(section)).match(sectionCode)?.[1]).filter(Boolean));
  const classes=new Map();
  for(const match of text.matchAll(directCode))classes.set(codeKey(match[0]),match[0]);
  for(const match of text.matchAll(spacedCode)){
    if(prefixes.has(normalizeEntity(match[1]))||/^[A-Z]{2,8}$/.test(match[1]))classes.set(codeKey(match[0]),match[0]);
  }
  for(const section of catalog){
    const label=sectionLabel(section),key=codeKey(label);
    if(literalEntity(text,section.name))classes.set(key||normalizeEntity(section.name),section.name);
    else if(!key&&literalEntity(text,label))classes.set(normalizeEntity(label),label);
  }
  // A quoted class name can be absent from the catalog and still be an explicit target.
  for(const match of text.matchAll(/\b(?:class|section|klase|seksyon)\s+["“']([^"”']{1,50})["”']/giu)){
    const name=match[1];classes.set(codeKey(name)||normalizeEntity(name),name);
  }
  return [...classes.values()];
}

export function sameClassLabel(left,right){
  if(normalizeEntity(left)===normalizeEntity(right))return true;
  const leftLabel=sectionLabel({name:left}),rightLabel=sectionLabel({name:right});
  if(leftLabel!==left&&rightLabel!==right)return false;
  const leftCode=codeKey(leftLabel),rightCode=codeKey(rightLabel);
  return Boolean(leftCode&&leftCode===rightCode);
}

export function matchSections(name,catalog){
  const exact=catalog.filter(section=>normalizeEntity(section.name)===normalizeEntity(name));
  return exact.length?exact:catalog.filter(section=>sameClassLabel(sectionLabel(section),name));
}

export function matchNamedRecords(name,records,label){
  const named=records.filter(record=>typeof label(record)==='string');
  const exact=named.filter(record=>normalizeEntity(label(record))===normalizeEntity(name));
  return exact.length?exact:named.filter(record=>literalEntity(label(record),name));
}

export function quotedEntity(question,type){
  return quotedEntities(question,type)[0];
}

export function quotedEntities(question,type){
  return [...question.matchAll(new RegExp(quotedPattern(quotedLabels[type]),'giu'))].map(match=>match[1]);
}
