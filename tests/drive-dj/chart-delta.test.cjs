const test=require('node:test'),assert=require('node:assert/strict');
const {context,plain}=require('./source.cjs');
const c=context(['normalText','normalizeHeader','parseDelimited','chartDateValid','chartIdentity','stageChartDelta','chartTrack','spotifyListeningUrl']);
const header='title,artist,spotifyId,isrc,chartDate,chartRank,source\n';
const A='AAAAAAAAAAAAAAAAAAAAAA',B='BBBBBBBBBBBBBBBBBBBBBB';
test('chart staging excludes both exact ID and credit duplicates; malformed and ID-less rows fail closed',()=>{
 const existing=[{title:'Old',artist:'Artist',spotifyId:A,bpm:120,manualLocked:true}];
 const snapshot=structuredClone(existing);
 const csv=header+['Duplicate id,Other,'+A+',,2026-12-23,1,Source','Old,Artist,'+B+',,2026-12-23,2,Source','Fresh,New,'+B+',,2026-12-23,3,Source','Fresh duplicate,New,'+B+',,2026-12-23,4,Source','Invalid,Artist,,JPAAA2600001,2026-02-30,5,Source','No ID,Artist,,,2026-12-23,6,Source'].join('\n');
 const rows=plain(c.stageChartDelta(csv,existing));
 assert.deepEqual(rows.map(r=>r.status),['duplicate','duplicate','candidate','duplicate','review','review']);
 assert.deepEqual(existing,snapshot);
 const track=plain(c.chartTrack(rows[2],'2026-12-26T00:00:00Z'));
 assert.deepEqual(track.collections,['recent_chart']);assert.equal(track.chartDate,'2026-12-23');assert.equal(track.chartRank,3);assert.equal(track.source,'Source');assert.equal(track.bpm,null);assert.equal(track.camelot,'');assert.equal(track.energy,null);assert.equal(track.searchable,false);assert.equal(track.year,null);
});
test('malformed headers rejected and input is not fetched',()=>{assert.throws(()=>c.stageChartDelta('title,artist\nA,B',[]));assert.equal(c.chartDateValid('2026-02-29'),false);assert.equal(c.chartDateValid('2028-02-29'),true);});
test('official listening links use validated IDs and safe fallback even for invalid URL fields',()=>{
 assert.equal(c.spotifyListeningUrl({spotifyId:A}),'https://open.spotify.com/track/'+A);
 assert.equal(c.spotifyListeningUrl({spotifyId:'" onclick="oops',title:'A&B',artist:'C'}),'https://open.spotify.com/search/A%26B%20C');
});
