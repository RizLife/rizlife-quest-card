// Aggregate complete authorized result sets before pagination, never browser pages.
export function reviewResults(rows,p) {
  const status={pending:'submitted',returned:'rejected',verified:'verified'},size=p.p_page_size||20;
  const counts={all:rows.length},studentCounts={all:new Set(rows.map(r=>r.student_id)).size};
  for(const [label,value] of Object.entries(status)) {
    const matching=rows.filter(r=>r.status===value);counts[label]=matching.length;
    studentCounts[label]=new Set(matching.map(r=>r.student_id)).size;
  }
  let matching;
  if(p.p_mode==='review-students') {
    const groups=new Map();
    for(const row of rows) {
      const group=groups.get(row.student_id)||{id:row.student_id,name:row.student_name,student_number:row.student_number,contexts:[],pending:0,verified:0,returned:0,first_at:row.submitted_at,last_activity:row.reviewed_at||row.submitted_at};
      if(!group.contexts.some(c=>c.id===row.section_id))group.contexts.push({id:row.section_id,name:row.section_name,teacher_id:row.teacher_id,teacher_name:row.teacher_name,academic_term:row.academic_term});
      group[({submitted:'pending',verified:'verified',rejected:'returned'})[row.status]]++;
      if(row.submitted_at<group.first_at)group.first_at=row.submitted_at;
      const activity=row.reviewed_at||row.submitted_at;if(activity>group.last_activity)group.last_activity=activity;
      groups.set(row.student_id,group);
    }
    matching=[...groups.values()].filter(g=>p.p_status==='all'||g[p.p_status]>0);
    matching.sort((a,b)=>(p.p_sort==='newest'?new Date(b.last_activity)-new Date(a.last_activity):new Date(a.first_at)-new Date(b.first_at))||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  } else {
    matching=rows.filter(r=>p.p_status==='all'||r.status===status[p.p_status]);
    matching.sort((a,b)=>(p.p_sort==='newest'?-1:1)*(new Date(a.submitted_at)-new Date(b.submitted_at))||Number(a.id)-Number(b.id));
  }
  return {items:matching.slice((p.p_page-1)*size,p.p_page*size),page:p.p_page,pageSize:size,total:matching.length,counts,studentCounts,recordType:p.p_mode==='review-students'?'students':'submissions'};
}
