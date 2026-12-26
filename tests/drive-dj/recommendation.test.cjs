const test=require('node:test'),assert=require('node:assert/strict');
const {context,plain,html}=require('./source.cjs');
const make=(tagOverrides={})=>context(['normalText','trackIdentities','trackOverrideKey','facetTokens','trackFacets','finiteNumber','RECOMMEND_WEIGHTS','recommendationIdentity','dedupeRecommendations','recommendationTags','recommendationOverlap','recommendationScore','recommendationReason'],{tagOverrides});
const track=(genre,scene,bpm=120,tier=0)=>({title:'candidate',artist:'a',genre,scene,bpm,relation:{tier,label:'同一キー'}});
test('exact overlapping tags improve score; unknown is neutral, not fake positive or zero',()=>{
 const c=make(),current={genre:'ロック',scene:'疾走感',title:'current',artist:'b'};
 const same=c.recommendationScore(track('ロック','疾走感'),current,120,'balanced');
 const absent=c.recommendationScore(track('未分類','未設定'),current,120,'balanced');
 const other=c.recommendationScore(track('EDM','バラード'),current,120,'balanced');
 assert.equal(same.score,100);assert.equal(absent.score,87.5);assert.equal(other.score,75);
 assert.match(c.recommendationReason(absent),/未確認（中立）/);assert.equal(absent.genre.known,false);
 assert.equal(c.recommendationOverlap(['ロック'],['オルタナティブロック']).value,0);assert.ok(c.recommendationOverlap(['ロック','パンク'],['ロック','J-POP']).value>.5);
});
test('manual tag edits win; calculated scene phases do not become musical moods',()=>{
 const c=make({'spotify:x':{genres:['EDM'],moods:['ダンサブル','ピーク']}}),t={spotifyId:'x',genre:'ロック',scene:'ビルド'};
 assert.deepEqual(plain(c.recommendationTags(t)),{genres:['EDM'],moods:['ダンサブル']});
 assert.deepEqual(plain(c.recommendationTags({genre:'未分類',scene:'クールダウン'})),{genres:[],moods:[]});
});
test('presets change tradeoffs; use selected DJ tempo without rewriting BPM',()=>{
 const c=make(),a={genre:'ロック',scene:'バラード',title:'current',artist:'b'},x=track('ロック','バラード',114,1),y=track('EDM','疾走感',120,0);
 assert.ok(c.recommendationScore(x,a,120,'style').score>c.recommendationScore(y,a,120,'style').score);
 assert.ok(c.recommendationScore(x,a,120,'mix').score<c.recommendationScore(y,a,120,'mix').score);
 const half={...track('ロック','バラード',60),_candidateTempo:{bpm:120,doubled:true}},before=structuredClone(half);
 assert.equal(c.recommendationScore(half,a,120,'balanced').delta,0);assert.deepEqual(half,before);
});
test('current + duplicate recording identities removed transitively; first ranked representative retained',()=>{
 const c=make(),seed={spotifyId:'a',isrc:'I',title:'Now',artist:'X'};
 const a={spotifyId:'b',isrc:'I',title:'Alt',artist:'X'},b={spotifyId:'b',isrc:'J',title:'Alt2',artist:'X'},best={spotifyId:'c',isrc:'K',title:'Fresh',artist:'Y'},dupe={spotifyId:'d',isrc:'K',title:'Fresh live',artist:'Y'},linked={spotifyId:'d',isrc:'L',title:'Fresh alt',artist:'Y'},other={spotifyId:'e',title:'Different',artist:'Y'};
 assert.deepEqual(plain(c.dedupeRecommendations([a,b,best,dupe,linked,other],seed)),[best,other]);
});
