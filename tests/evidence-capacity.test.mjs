import test from 'node:test';import assert from 'node:assert/strict';
import {estimateEvidenceCapacity,scenarios} from '../scripts/estimate-evidence-capacity.mjs';
test('capacity model includes distinct replacement images, retained history, other files and review egress',()=>{
 const expected=estimateEvidenceCapacity({students:300,...scenarios.expected});
 assert.equal(expected.uniqueImages,4320);assert.equal(expected.evidenceMB,648);assert.equal(expected.totalMB,668);assert.equal(expected.facultyEgressMB,1296);assert.equal(expected.totalImageEgressMB,1944);
 assert.equal(estimateEvidenceCapacity({students:300,...scenarios.high}).totalMB,2630);
 const sameImage=estimateEvidenceCapacity({students:300,...scenarios.expected,duplicateFraction:1});assert.equal(sameImage.evidenceMB,540);
});
