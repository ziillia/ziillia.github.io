const test=require('node:test'),assert=require('node:assert/strict');
const {context,html}=require('./source.cjs');
const data=rows=>({schema:'drive-dj-fame-v1',hot100Through:'2026-07-29',streamThrough:'2026-11',downloadCoverage:'partial',minSample:30,calibrationCutoff:'2026-07',rows});
const hit=['Ａ Song','Artist',100,'hot100',9000,1,200,null,null];
const estimate=['Other','Artist',75.1,'stream',null,null,null,50000000,407];
const c=()=>context(['fameGrade','fameLabel','fameIdentity','validateFameIndex','trackPopularity'],{fameIndex:null,legacyTrackPopularity:t=>t.legacy??null});
test('private index uses exact normalized title and artist, primary evidence and unknown',()=>{
 const ctx=c(),v=ctx.validateFameIndex({...data([hit,estimate]),untrustedExtra:'not persisted'});ctx.fameIndex=v.map;
 assert.equal(ctx.trackPopularity({title:'a song',artist:'ARTIST'}).score,100);
 assert.equal(ctx.trackPopularity({title:'a song',artist:'Different'}),null);
 assert.equal(ctx.trackPopularity({title:'a song (live)',artist:'ARTIST'}),null);
 assert.equal(ctx.trackPopularity({title:'Other',artist:'Artist'}).n,407);
 assert.equal(ctx.trackPopularity({title:'Other',artist:'Artist'}).peak,null);
 assert.equal(ctx.trackPopularity({title:'Unknown',artist:'Artist',legacy:{score:90}}),null);
 assert.equal(v.payload.untrustedExtra,undefined);
});
test('malformed, duplicate, fake small samples, invalid metric and scores fail closed',()=>{
 const ctx=c();for(const rows of [[hit,['a song','artist',...hit.slice(2)]],[['T','A',101,...hit.slice(3)]],[['T','A',80,'stream',null,null,null,50000000,29]],[['T','A',80,'download',null,1,null,100000,100]],[['T','A',NaN,...hit.slice(3)]]])assert.throws(()=>ctx.validateFameIndex(data(rows)));
});
test('fame sorts keep unknown last both directions, ties use actual Hot100 rank points',()=>{
 const state={resultSort:'fame_desc',candidateQuery:''};const ctx=context(['compareResults'],{state,normalText:x=>x,collectionPriority:()=>0,finiteNumber:x=>x===null?null:Number(x),trackHasFavoriteArtist:()=>true});
 const item=(title,fame)=>({title,artist:'X',fame,relation:{tier:0}}),unknown=item('Unknown',null),high=item('High',{score:100,points:1000,weeks:30}),higher=item('Higher',{score:100,points:2000,weeks:20}),estimate=item('Estimate',{score:80,points:null});
 const sorted=()=>[unknown,high,higher,estimate].sort((a,b)=>ctx.compareResults(a,b,150)).map(x=>x.title);
 assert.deepEqual(sorted(),['Higher','High','Estimate','Unknown']);state.resultSort='fame_asc';assert.deepEqual(sorted(),['Estimate','High','Higher','Unknown']);
});
test('fame payload has its own browser database and is not added to shared payload or exports',()=>{
 assert.match(html,/indexedDB\.open\('driveDjFamePrivateV1'/);assert.match(html,/fameDbOperation\('put',validated\.payload\)/);assert.match(html,/共有同期・通常バックアップには含まれません/);
 const exportAll=html.split('\n').find(x=>x.startsWith("$('exportAll').addEventListener"));assert.doesNotMatch(exportAll,/fameIndexPayload/);
});
