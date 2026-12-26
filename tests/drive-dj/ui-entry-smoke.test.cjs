const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {read,html}=require('./source.cjs');
test('actual HTML script boot and UI handlers work against offline DOM/storage mocks',()=>{
 const nodes=new Map(),data=new Map();
 const element=(id='')=>({id,value:'',textContent:'',innerHTML:'',get options(){return [...this.innerHTML.matchAll(/<option(?: value="([^"]*)")?[^>]*>([^<]*)<\/option>/g)].map(m=>({value:m[1]||m[2]}));},children:[],dataset:{},style:{setProperty(){}},classList:{toggle(){},add(){},remove(){}},hidden:false,disabled:false,checked:false,handlers:{},addEventListener(e,fn){this.handlers[e]=fn;},setAttribute(){},removeAttribute(k){delete this[k];},focus(){},scrollIntoView(){},querySelectorAll(){return[];},querySelector(){return null;},closest(){return this;}});
 // Only real ids are accepted; this catches stale DOM references at startup.
 for(const match of html.matchAll(/\bid="([A-Za-z][A-Za-z0-9_-]*)"/g))nodes.set(match[1],element(match[1]));
 const document={getElementById(id){assert.ok(nodes.has(id),'unknown element: '+id);return nodes.get(id);},body:element(),documentElement:element(),querySelectorAll(){return[];},querySelector(){return element();},addEventListener(){}};
 const navigator={},window={navigator,matchMedia:()=>({matches:false}),addEventListener(){}};
 const ctx=vm.createContext({document,window,navigator,location:{protocol:'file:'},localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},console,setTimeout:()=>1,clearTimeout(){},setInterval(){},fetch(){throw Error('network forbidden in offline test');},URL,Date,TextDecoder,TextEncoder});
 vm.runInContext(read('drive-dj-spotify-mix.js'),ctx);
 for(const match of html.matchAll(/<script(?:\s[^>]*?)?>([\s\S]*?)<\/script>/g)){if(match[1].trim())vm.runInContext(match[1],ctx);}
 const el=id=>nodes.get(id),click=id=>el(id).handlers.click({target:el(id)});
 assert.match(el('facetCoverage').textContent,/412曲.*39曲/);
 vm.runInContext("setSearchScope('catalog');state.tagReviewOnly=true;render()",ctx);
 assert.match(el('resultSummary').textContent,/39曲/);
 vm.runInContext("openTagEditor(trackOverrideKey(tracks.find(t=>trackTagSuggestion(t))))",ctx);
 assert.match(el('tagSuggestion').textContent,/未確認候補/);
 click('useTagSuggestion');click('saveTags');
 assert.match(el('resultSummary').textContent,/38曲/);
 assert.equal(Object.keys(JSON.parse(data.get('driveDjTrackFacetsV1'))).length,1);
 click('clearFacets');
 vm.runInContext("openListenPanel(trackOverrideKey(tracks[0]))",ctx);
 assert.match(el('listenLink').href,/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/);click('closeListen');assert.equal(el('listenLink').href,undefined);
 el('chartDeltaText').value='title,artist,spotifyId,isrc,chartDate,chartRank,source\nSynthetic test,Mock artist,AAAAAAAAAAAAAAAAAAAAAA,,2026-12-23,1,authorized test data';
 click('stageChart');assert.match(el('chartStatus').textContent,/追加候補 1/);
 el('chartRows').querySelectorAll=()=>[{dataset:{chartIndex:'0'}}];click('commitChart');
 assert.match(el('chartStatus').textContent,/1曲を最近の曲/);assert.equal(el('collection').value,'recent_chart');
 assert.equal(vm.runInContext("userTracks.find(t=>t.title==='Synthetic test').bpm",ctx),null);
});
