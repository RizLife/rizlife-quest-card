import { HttpError } from './http.mjs';
import { allRows } from './data.mjs';
import { facultyDisplayName } from './faculty-name.mjs';

export async function listActiveFaculty(admin, teacherId) {
  const profiles = await allRows(() => admin.from('profiles').select('*')
    .eq('role','teacher').eq('active',true).neq('id',teacherId).order('id'));
  return profiles.map(profile => ({id:profile.id,name:facultyDisplayName(profile)}));
}

export function facultyAccess(admin) {
  async function catalog(teacherId) {
    if(admin.rpc){
      const {data,error}=await admin.rpc('faculty_review_catalog',{p_actor:teacherId});
      if(!error)return data;
      if(error.code==='42501')throw new HttpError(403,'Active faculty access is required.');
      if(!['PGRST202','42883'].includes(error.code))throw error;
    }
    // Keep the existing restricted scope until the campus policy is installed.
    const [owned, grants] = await Promise.all([
      allRows(() => admin.from('sections').select('*').eq('teacher_id', teacherId).eq('active', true).order('id')),
      allRows(() => admin.from('section_reviewers').select('section_id').eq('teacher_id', teacherId).order('section_id')).catch(error=>{
        // An older schema has no delegated access. Never broaden sharing on failure.
        if(['42P01','PGRST205'].includes(error?.code))return [];
        throw error;
      }),
    ]);
    const shared = grants.length ? await allRows(() => admin.from('sections').select('*').in('id', grants.map(row => row.section_id)).eq('active', true).order('id')) : [];
    return [...new Map([...owned, ...shared].map(section => [section.id, section])).values()];
  }
  async function sections(teacherId) {
    const unique=await catalog(teacherId);
    const ownerIds = [...new Set(unique.map(section => section.teacher_id))];
    const owners = ownerIds.length ? await allRows(() => admin.from('profiles').select('*').in('id', ownerIds).order('id')) : [];
    const names = new Map(owners.map(row => [row.id, facultyDisplayName(row)]));
    return unique.map(section => ({...section, owned:section.teacher_id === teacherId, teacher_name:names.get(section.teacher_id) || 'Faculty'})).sort((a,b) => a.name.localeCompare(b.name));
  }
  async function requireSection(teacherId, sectionId) {
    const section = (await sections(teacherId)).find(row => Number(row.id) === Number(sectionId));
    if (!section) throw new HttpError(403, 'You do not have review access to this class.');
    return section;
  }
  return { sections, requireSection };
}
