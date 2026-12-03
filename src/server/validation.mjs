import { HttpError } from './http.mjs';

export function requiredText(value, label, max = 5000) {
  const text = String(value || '').trim();
  if (!text) throw new HttpError(400, `${label} is required.`);
  if (text.length > max) throw new HttpError(400, `${label} is too long.`);
  return text;
}

export function httpUrl(value, label = 'Link') {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    return url.toString();
  } catch {
    throw new HttpError(400, `Enter a valid http or https ${label.toLowerCase()}.`);
  }
}

export function emailAddress(value, label = 'Email address') {
  const email = requiredText(value, label, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, `Enter a valid ${label.toLowerCase()}.`);
  return email;
}

export function studentProfileFields(body) {
  const part=(value,label,optional=false)=>{
    if(optional&&(value==null||value===''))return '';
    if(typeof value!=='string')throw new HttpError(400,`Enter a valid ${label.toLowerCase()}.`);
    if(optional&&!value.trim())return '';
    const name=requiredText(value,label,100).normalize('NFC').replace(/\s+/gu,' ');
    if(!/^[\p{L}\p{M} .’'ʼ\p{Pd}]+$/u.test(name)||!/\p{L}/u.test(name))
      throw new HttpError(400,`Enter a valid ${label.toLowerCase()}.`);
    return name;
  };
  const name=requiredText([
    part(body.firstName,'First name'),
    part(body.middleName,'Middle name',true),
    part(body.lastName,'Last name')
  ].filter(Boolean).join(' '),'Full name',100);
  if(typeof body.studentNumber!=='string')throw new HttpError(400,'Student ID is required.');
  const studentNumber=requiredText(body.studentNumber,'Student ID',100);
  return {name,studentNumber};
}

export function manualEnrollmentFields(body) {
  const {name,studentNumber}=studentProfileFields(body);
  const email=emailAddress(body.email,'School email');
  if(!email.endsWith('@student.apc.edu.ph'))throw new HttpError(400,'Use the student’s official @student.apc.edu.ph email address.');
  return {name,studentNumber,email};
}
