'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test'),crypto=require('node:crypto');
const repo=path.resolve(__dirname,'../..');const {context,read,html}=require(path.join(repo,'tests/drive-dj/source.cjs'));
const source=fs.readFileSync(path.join(repo,'drive-dj-tag-candidates.js'),'utf8');
const window={};vm.runInNewContext(read('drive-dj-spotify-mix.js'),{window});vm.runInNewContext(source,{window});
const c=context(['baseTracks','normalText','spotifyMixCredit','catalogWithSpotifyMix','finiteNumber','trackOverrideKey','applyTrackOverride','buildTracks','facetTokens','trackFacets','kpopArtistKey','KPOP_CLASSIFIED_ARTISTS','KPOP_SPECIAL_CREDITS','KPOP_ARTIST_KEYS','trackTagSuggestion','bulkTagCandidateRow','buildBulkTagGroups','bulkTagPatch'],{window,userTracks:[],spotifyMixCatalog:window.DRIVE_DJ_SPOTIFY_MIX,camelots:Array.from({length:24},(_,i)=>Math.floor(i/2)+1+(i%2?'B':'A')),trackOverrides:{},tagOverrides:{}});
const data=window.DRIVE_DJ_TAG_CANDIDATES,ts=c.buildTracks(),f=t=>c.trackFacets(t),key=c.trackOverrideKey,candidate=t=>data.candidate(t,f(t),key(t));
const plain=x=>JSON.parse(JSON.stringify(x));
test('full real catalog binding and no mutation, all evidence references exist',()=>{
 const before=JSON.stringify(ts),result=ts.filter(candidate);
 assert.equal(result.length,data.data.report.candidateTracks);
 assert.equal(data.data.report.catalogTracks,ts.length);
 assert.equal(new Set(result.map(key)).size,result.length);
 assert.equal(JSON.stringify(ts),before);
 for(const t of result){const r=candidate(t),p=f(t);assert.equal(r.review,'pending');assert.ok(r.source.length<=200);
  assert.ok(r.genres.every(g=>!p.genres.includes(g)));assert.ok(r.moods.every(m=>!p.moods.includes(m)));
  assert.ok(!p.genres.length||r.genres.length===0);assert.ok(r.evidence.every(e=>e.kind&&e.ref&&e.description));
  assert.ok(data.data.byKey[key(t)].evidence.every(e=>data.data.sources[e.sourceId]));
 }
 assert.equal(result.filter(t=>!t.collections.includes('billboard_fame_84plus')).length,data.data.report.newCandidateOutsideDefault412);
 assert.equal(ts.filter(c.trackTagSuggestion).filter(t=>!candidate(t)).length,0);
});
test('explicit manual edit, manual lock, stale or wrong credit/track and unknown all fail closed',()=>{
 const t=ts.find(candidate),p=f(t),k=key(t);
 for(const bad of [{...t,manualLocked:true},{...t,identitySafe:false},{...t,artist:t.artist+' tribute'},{...t,title:t.title+' (live)'},{...t,spotifyId:'wrong'},{...t,isrc:'wrong'}])assert.equal(data.candidate(bad,p,k),null);
 assert.equal(data.candidate(t,{...p,manual:true},k),null);assert.equal(data.candidate(t,p,'toString'),null);assert.equal(data.candidate(t,p,'new-key'),null);
 const populated=data.candidate(t,{...p,genres:['ロック'],moods:p.moods},k);assert.ok(!populated||populated.genres.length===0);
});
test('official track-level ballad and EDM examples preserve source and do not assert them as saved',()=>{
 for(const [a,b,g,m]of [['back number','クリスマスソング',null,'バラード'],['Avicii','Wake Me Up','EDM','ダンサブル']]){
  const t=ts.find(x=>x.title===b&&x.artist===a&&candidate(x));assert.ok(t);const r=candidate(t);
  assert.ok(r.evidence.some(e=>e.kind==='track_label'));if(g)assert.ok(r.genres.includes(g));assert.ok(r.moods.includes(m));assert.ok(!f(t).moods.includes(m));
 }
});

test('bulk groups distinguish exact, artist, and collection/mixed evidence; additive and stale-safe',()=>{
 const groups=c.buildBulkTagGroups(ts),rows=groups.flatMap(g=>g.rows);
 assert.equal(rows.length,1244);assert.equal(new Set(rows.map(r=>r.key)).size,1244);
 for(const g of groups)for(const r of g.rows){
  assert.equal(r.kind,g.kind);
  if(g.kind==='track')assert.ok(r.evidence.every(e=>e.kind.startsWith('track_')));
  if(g.kind==='artist')assert.ok(r.evidence.every(e=>e.kind.startsWith('artist_')));
 }
 assert.ok(groups.some(g=>g.kind==='collection'));assert.ok(groups.some(g=>g.kind==='artist'));
 const staged=groups.find(g=>g.kind==='artist'&&g.rows.length>1).rows;
 const existing={unrelated:{genres:['ロック'],moods:[]}};
 const result=c.bulkTagPatch(existing,staged,ts,'2026-12-26T00:00:00Z');
 assert.equal(result.added,staged.length);assert.deepEqual(plain(result.next.unrelated),existing.unrelated);
 assert.deepEqual(Object.keys(existing),['unrelated']);
 for(const row of staged){
  assert.ok(row.original.genres.every(v=>result.next[row.key].genres.includes(v)));
  assert.ok(row.original.moods.every(v=>result.next[row.key].moods.includes(v)));
  assert.ok(row.genres.every(v=>result.next[row.key].genres.includes(v)));
 }
 const row=staged[0];
 assert.throws(()=>c.bulkTagPatch({[row.key]:{genres:[],moods:[]}},staged,ts,'now'),/変わりました/);
 const wrong=ts.map(t=>key(t)===row.key?{...t,title:t.title+' changed'}:t);
 assert.throws(()=>c.bulkTagPatch({},staged,wrong,'now'),/変わりました/);
 assert.throws(()=>c.bulkTagPatch({},[row,row],ts,'now'),/変わりました/);
});
