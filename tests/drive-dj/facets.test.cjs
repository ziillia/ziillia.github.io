const test=require('node:test'),assert=require('node:assert/strict');
const {context,plain,html}=require('./source.cjs');
const make=(tagOverrides={})=>context(['normalText','trackOverrideKey','splitArtistCredits','kpopArtistKey','KPOP_CLASSIFIED_ARTISTS','KPOP_SPECIAL_CREDITS','KPOP_ARTIST_KEYS','facetTokens','trackFacets','trackTagSuggestion','facetMatches'],{tagOverrides});
test('exact token OR within each facet, AND across; no substring match',()=>{
 const c=make(),t={title:'X',artist:'Y',genre:'J-POP／ロック',scene:'ピーク'};
 assert.equal(c.facetMatches(t,['EDM','ロック'],['ピーク']),true);
 assert.equal(c.facetMatches(t,['ロック'],['バラード']),false);
 assert.equal(c.facetMatches(t,['ック'],[]),false);
 assert.equal(c.facetMatches(t,[],[]),true);
});
test('legacy mood separated and manual blank explicitly unknown, originals unchanged',()=>{
 const t={spotifyId:'x',genre:'夜ドライブ',scene:'ピーク'},before=structuredClone(t);
 assert.deepEqual(plain(make().trackFacets(t)),{genres:[],moods:['ピーク','夜ドライブ'],manual:false});
 const c=make({'spotify:x':{genres:[],moods:[]}});
 assert.equal(c.facetMatches(t,['未分類'],['未設定']),true);assert.deepEqual(t,before);
});
test('legacy offline fallback suggestions only, exact credit and manual locks suppress suggestions',()=>{
 const c=make(),t=JSON.parse(html.match(/^const baseTracks=(.*);$/m)[1]).filter(x=>x.collections?.includes('billboard_fame_84plus'));
 assert.equal(t.length,412);assert.equal(t.filter(x=>c.trackTagSuggestion(x)).length,39);
 assert.ok(t.every(x=>c.trackFacets(x).genres.length===0));
 const b=t.find(x=>x.artist==='BTS (防弾少年団)');
 assert.equal(c.trackTagSuggestion({...b,manualLocked:true}),null);
 assert.equal(c.trackTagSuggestion({...b,artist:'BTS Tribute'}),null);
 assert.equal(c.trackTagSuggestion({...b,collections:[]}),null);
});
test('tag backup restore only adds existing identities without replacing manual edits',()=>{
 const c=context(['normalText','trackOverrideKey','facetTokens','mergeTagBackup']);
 const existing={'spotify:x':{genres:['ロック'],moods:[]}},backup={tagOverrides:{'spotify:x':{genres:['EDM'],moods:[]},'spotify:y':{genres:['K-POP'],moods:['ピーク']},'spotify:unknown':{genres:['ロック'],moods:[]}}};
 const merged=plain(c.mergeTagBackup(existing,backup,[{spotifyId:'x'},{spotifyId:'y'}]));
 assert.equal(merged.added,1);assert.deepEqual(merged.next['spotify:x'],existing['spotify:x']);assert.deepEqual(merged.next['spotify:y'].genres,['K-POP']);assert.equal(merged.next['spotify:unknown'],undefined);
});
