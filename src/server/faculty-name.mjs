// Titles are assigned by institutional provisioning, never inferred from a role.
export function facultyDisplayName(profile) {
  const name=String(profile.name||'').trim().replace(/\s+/g,' ');
  const title=profile.role==='teacher'&&profile.title_verified_at?String(profile.professional_title||'').trim():'';
  return title&&!name.toLocaleLowerCase().startsWith(`${title.toLocaleLowerCase()} `)?`${title} ${name}`:name;
}
