async function renderTaskWorkspace(){
 const view=classPickerContext(classFlowLocation());
 if(view.sectionId&&!view.section)return classFlowShell(view,'Class unavailable',emptyState('Class unavailable','Choose an available class.'));
 if(view.section){if(String(state.sectionId)!==String(view.section.id)){state.tasks=null;state.sectionId=view.section.id;}return renderSelectedCourseTasks();}
 if(view.scope==='shared'&&!view.faculty)return renderClassPicker(view);
 const entry=classFlowEntry('task-class-counts',signal=>api('/teacher/task-classes',{signal}));
 const settings=classPickerSettings(view),term=settings.search.toLowerCase();
 const cards=classFlowBody(entry,data=>{
   const classes=view.sections.filter(section=>(!view.faculty||section.teacher_id===view.faculty)&&section.name.toLowerCase().includes(term));
   if(!classes.length)return emptyState(term?'No matching classes':'No classes yet',term?'Try another class name.':'Your assigned classes will appear here.');
   return `<div class="class-faculty-list task-class-grid">${classes.map(section=>{
     const counts=data.classes.find(item=>Number(item.id)===Number(section.id));
     const detail=counts?`${formatCount(counts.published)} published · ${formatCount(counts.drafts)} ${counts.drafts===1?'draft':'drafts'}`:'';
     return portalClassRow({href:classFlowLink(view,section),name:section.name,icon:teachingBookIcon,detail});
   }).join('')}</div>`;
 },'Loading classes');
 const search=portalSearch({id:'class-flow-search',label:'Search classes',value:settings.search,maxlength:100,oninput:'scheduleClassFlowSearch(this,event)'});
 classFlowShell(view,'Course tasks',`<section class="scholar-panel class-flow-panel"><div class="class-picker-controls">${search}</div><div class="task-picker-results" aria-live="polite">${cards}</div></section>`,null,{description:'Organize and publish quests.',action:state.sections.some(s=>s.owned)?'<button type="button" class="button primary" onclick="createTaskFromWorkspace(this)">Create task</button>':''});
}
async function createTaskFromWorkspace(button){if(button.disabled)return;button.disabled=true;try{const {classes}=await api('/teacher/task-classes');const section=state.sections.find(s=>s.owned&&classes.some(c=>Number(c.id)===Number(s.id)&&c.assigned<24));if(!section)return showToast('All owned classes have 24 assigned slots. Edit an existing task.','error');const data=await api(`/teacher/quests?sectionId=${section.id}`);state.sectionId=section.id;state.tasks=data;pendingTaskClasses={classes,user:state.user.id};openTaskForm();}catch(error){showToast(error.message,'error');}finally{button.disabled=false;}}
