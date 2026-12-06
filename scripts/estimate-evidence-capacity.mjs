// Planning model, not measured production usage. Decimal KB/MB/GB.
import {pathToFileURL} from 'node:url';
export function estimateEvidenceCapacity({students,imageQuests,meanKB,resubmissionRate,duplicateFraction,facultyViews=2,studentViews=1,avatarKB=50,sharedMB=5}){
 const uniqueImages=students*imageQuests*(1+resubmissionRate*(1-duplicateFraction));
 const evidenceMB=uniqueImages*meanKB/1000,otherMB=students*avatarKB/1000+sharedMB;
 return {students,imageQuests,uniqueImages,evidenceMB,otherMB,totalMB:evidenceMB+otherMB,facultyEgressMB:evidenceMB*facultyViews,totalImageEgressMB:evidenceMB*(facultyViews+studentViews),headroomMB:1000-evidenceMB-otherMB};
}
export const scenarios={low:{imageQuests:6,meanKB:75,resubmissionRate:.10,duplicateFraction:.50},expected:{imageQuests:12,meanKB:150,resubmissionRate:.25,duplicateFraction:.20},high:{imageQuests:24,meanKB:250,resubmissionRate:.50,duplicateFraction:.10}};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log(JSON.stringify([230,250,300,400].map(students=>({students,...Object.fromEntries(Object.entries(scenarios).map(([name,settings])=>[name,estimateEvidenceCapacity({students,...settings})]))})),null,2));
}
