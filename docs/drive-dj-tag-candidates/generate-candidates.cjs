#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const repo=path.resolve(process.argv[2]||'.'),dest=path.resolve(process.argv[3]||__dirname);
const {context,read}=require(path.join(repo,'tests/drive-dj/source.cjs'));
const win={}; vm.runInNewContext(read('drive-dj-spotify-mix.js'),{window:win});
const prod=context(['baseTracks','normalText','spotifyMixCredit','catalogWithSpotifyMix','finiteNumber','trackOverrideKey','applyTrackOverride','buildTracks','facetTokens','trackFacets','kpopArtistKey','KPOP_CLASSIFIED_ARTISTS','KPOP_SPECIAL_CREDITS','KPOP_ARTIST_KEYS','trackTagSuggestion'],{userTracks:[],spotifyMixCatalog:win.DRIVE_DJ_SPOTIFY_MIX,camelots:Array.from({length:24},(_,i)=>Math.floor(i/2)+1+(i%2?'B':'A')),trackOverrides:{},tagOverrides:{}});
const ts=JSON.parse(JSON.stringify(prod.buildTracks()));
const src=JSON.parse(read('kpop-classification.json'));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
// Strict comparison preserves punctuation, featured credits, version strings, spacing within full name.
const norm=x=>String(x||'').normalize('NFKC').trim().toLowerCase();
const sorted=x=>[...x].sort();
const same=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
const trackKey=t=>prod.trackOverrideKey(t);
const facet=t=>JSON.parse(JSON.stringify(prod.trackFacets(t)));
const validIsrc=x=>/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(String(x||'').toUpperCase());
const explicitMood=f=>f.moods.filter(m=>!['ピーク','ビルド','ブリッジ','クールダウン'].includes(m));
const id=t=>[String(t.spotifyId||''),String(t.isrc||''),String(t.title||''),String(t.artist||'')];
// Artist-level sources support the artist's general genre, NOT the recording.
const profiles=[
 ['WANIMA',['ロック'],'https://wmg.jp/wanima','レーベル公式プロフィール：ロックバンド'],
 ['10-FEET',['ロック','パンク'],'https://10-feet.kyoto/profiles','公式プロフィール：ロック、パンクなど複数ジャンル'],
 ['SiM',['ロック','パンク'],'https://sxixm.com/feature/official_biography','公式プロフィール：レゲエパンク、ロック系ミクスチャー'],
 ['MAN WITH A MISSION',['ロック'],'https://www.sonymusic.co.jp/artist/manwithamission/discography/SRCL-13888','レーベルの作品紹介：ロックバンド'],
 ['Avicii',['EDM'],'https://www.universal-music.co.jp/avicii/news/2026-02-13/','レーベルのニュース：EDM・ダンス音楽の活動'],
 ['Calvin Harris',['EDM'],'https://www.sonymusic.co.jp/artist/calvinharris/profile/','レーベル公式プロフィール：ダンス・エレクトロニックDJ/プロデューサー（EDM候補）'],
 ['The Chainsmokers',['ダンスポップ'],'https://www.sonymusic.co.jp/artist/thechainsmokers/info/582567','レーベルのニュース：ダンスポップデュオ'],
 ['Zedd',['EDM'],'https://www.universal-music.co.jp/zedd/news/2015-08-28/','レーベルのニュース：EDMのDJ/プロデューサー'],
 ['ONE OK ROCK',['ロック'],'https://www.oneokrock.com/jp/about','公式プロフィール：ロック中心の活動'],
 ['UVERworld',['ロック'],'https://nsw.uverworld.jp/news/detail/2583','公式の新作紹介：ロックバンドと説明'],
 ['ASIAN KUNG-FU GENERATION',['ロック'],'https://www.sonymusic.co.jp/Music/Info/AKG/PlanetFolks/','所属レーベルの紹介：日本語ロック'],
 ['GLAY',['ロック'],'https://news.ponycanyon.co.jp/2024/01/93655','所属レーベルのニュース：ロックバンドと説明'],
 ['BUMP OF CHICKEN',['ロック'],'https://www.bumpofchicken.com/contents/articles/interview/3823','公式インタビュー：ロックバンドの文脈'],
 ['AKB48',['アイドル'],'https://www.nogizaka46.com/s/n46/page/producer','総合プロデューサー紹介：国民的アイドルのグループ'],
 ['乃木坂46',['アイドル'],'https://support.sp.nogizaka46.com/hc/ja/articles/13446912315929-%E4%B9%83%E6%9C%A8%E5%9D%8246%E3%81%A8%E3%81%AF','公式FAQ：アイドルグループ'],
 ['NMB48',['アイドル'],'https://www.nmb48.com/mobile/about.html','公式プロフィール：アイドルグループ'],
 ['SKE48',['アイドル'],'https://ske48.co.jp/discography/detail/297/','公式ディスコグラフィ：アイドルグループ'],
 ['ももいろクローバーZ',['アイドル'],'https://www.momoclo.net/archives/news/1399','公式15周年紹介：アイドルとしての活動'],
 ['私立恵比寿中学',['アイドル'],'https://www.momoclo.net/archives/news/231013_04','公式スタプラアイドルフェス出演者紹介'],
 ['SUPER☆GiRLS',['アイドル'],'https://www.momoclo.net/archives/discography/%E6%8C%87%E5%8E%9F%E8%8E%89%E4%B9%83%E3%83%97%E3%83%AD%E3%83%87%E3%83%A5%E3%83%BC%E3%82%B9%E7%AC%AC%E4%B8%80%E5%9B%9E%E3%82%86%E3%81%B3%E7%A5%AD%E3%82%8A%E3%80%9C%E3%82%A2%E3%82%A4%E3%83%89%E3%83%AB','主催企画の公式作品紹介：アイドルグループ'],
];
const tracks=[
 ['Avicii','Wake Me Up','SEUM71301326',['EDM'],['ダンサブル'],'https://www.universal-music.co.jp/avicii/news/2026-02-13/','レーベル：カントリーとEDMを融合したダンス曲'],
 ['back number','ヒロイン','JPPO01413047',[],['バラード'],'https://www.universal-music.co.jp/backnumber/news/2014-12-08/','レーベル：ミディアムバラード'],
 ['back number','クリスマスソング','JPPO01509647',[],['バラード'],'https://www.universal-music.co.jp/backnumber/news/2015-10-07/','レーベル：ミディアムバラード'],
 ['back number','ハッピーエンド','JPPO01621209',[],['バラード'],'https://www.universal-music.co.jp/backnumber/news/2016-10-13/','レーベル掲載の映画監督コメント：バラード'],
 ['King & Prince','ツキヨミ','JPPO02204079',['ダンスポップ'],['ダンサブル'],'https://www.universal-music.co.jp/king-and-prince/news/2022-09-20-2/','レーベル：アップテンポのダンスナンバー（ジャンル名はアプリ向け分類候補）'],
];
const profileMap=new Map(profiles.map(p=>[norm(p[0]),p]));
// The editorial artist list is from the existing project; its scope is not track-level genre.
const kpopNames=new Set([...src.kpop_artists,...src.special_kpop_credits,'BTS (防弾少年団)','少女時代'].map(norm));
const isrcMap=new Map(),artists=new Map();
for(const t of ts){
 const k=String(t.isrc||'').toUpperCase();
 if(validIsrc(k)) {if(!isrcMap.has(k))isrcMap.set(k,[]);isrcMap.get(k).push(t);}
 const credit=norm(t.artist); if(!artists.has(credit))artists.set(credit,[]);artists.get(credit).push(t);
}
const byKey=Object.create(null),sources=Object.create(null),byKind=Object.create(null);
function source(kind,ref,desc){const key=kind+':'+sha(ref+'|'+desc).slice(0,16);sources[key]={kind,ref,description:desc};return key;}
function add(row,gs,ms,sid){
 const g=[...new Set(gs)].filter(g=>!row.genres.includes(g));
 const m=[...new Set(ms)].filter(m=>!row.moods.includes(m));
 if(!g.length&&!m.length)return;
 row.genres.push(...g);row.moods.push(...m); row.evidence.push({sourceId:sid,genres:g,moods:m});
}
for(const t of ts){
 if(t.manualLocked||!t.identitySafe||!t.spotifyId)continue;
 const f=facet(t), row={identity:id(t),genres:[],moods:[],evidence:[],review:'pending'};
 const credit=norm(t.artist);const isrc=String(t.isrc||'').toUpperCase();
 const peers=(isrcMap.get(isrc)||[]).filter(p=>p.identitySafe&&norm(p.artist)===credit&&norm(p.title)===norm(t.title)&&trackKey(p)!==trackKey(t));
 // A track-level release description is accepted only with exact locally bound ISRC, title and full credit.
 for(const p of tracks)if(isrc===p[2]&&norm(t.title)===norm(p[1])&&credit===norm(p[0])){
  add(row,f.genres.length?[]:p[3],p[4].filter(m=>!f.moods.includes(m)),source('track_label',p[5],p[6]));
 }
 // Same recording evidence (ISRC+exact title and full credit) only if existing populated genre sets are concordant.
 const peerGenres=peers.map(facet).map(x=>x.genres).filter(g=>g.length);
 if(!f.genres.length&&!row.genres.length&&peerGenres.length&&peerGenres.every(g=>same(g,peerGenres[0]))) {
  add(row,peerGenres[0],[],source('track_catalog_match','drive-dj-finder.html','既存同一ISRC・曲名・完全クレジット一致、既存genre集合が一致'));
 }
 const peerMood=peers.map(facet).map(explicitMood).filter(g=>g.length);
 if(peerMood.length&&peerMood.every(g=>same(g,peerMood[0]))){
  add(row,[],peerMood[0].filter(m=>!f.moods.includes(m)),source('track_catalog_match','drive-dj-finder.html','既存同一ISRC・曲名・完全クレジット一致、既存の明示mood一致'));
 }
 if(!f.genres.length&&!row.genres.length){
   const p=profileMap.get(credit);
   if(p)add(row,p[1],[],source('artist_profile',p[2],p[3]+'（名義候補。録音単位未確認）'));
   else if(kpopNames.has(credit))add(row,['K-POP'],[],source('artist_editorial','kpop-classification.json','既存K-POP完全名義辞書。録音単位未確認'));
   else {
     // At least 3 distinct, identity-safe recordings with one unanimous populated genre set on exact full credit.
     // Preserve names and no partial artist/featured match. Evidence is catalogue label tendency, not a verified genre.
     const p=(artists.get(credit)||[]).filter(q=>q.identitySafe&&validIsrc(q.isrc)&&!q.manualLocked);
     const sample=new Map();
     let conflict=false;
     for(const q of p){const g=facet(q).genres;if(!g.length)continue;const k=String(q.isrc).toUpperCase(),prior=sample.get(k);if(prior&&!same(prior,g)){conflict=true;break;}sample.set(k,g);}
     const a=[...sample.values()];
     if(!conflict&&a.length>=3&&a.every(g=>same(g,a[0]))) add(row,a[0],[],source('artist_catalog_tendency','drive-dj-finder.html','完全同一名義の別録音 '+a.length+' ISRCの既存genreが全一致。名義候補のみ'));
     else if(t.collections?.includes('spotify_kpop'))add(row,['K-POP'],[],source('collection','drive-dj-finder.html:spotify_kpop','既存K-POPコレクション所属。録音ジャンル未確認'));
   }
 }
 // Playlist membership describes a possible use case, not an audio-derived emotion.
 if(!f.moods.includes('夜ドライブ')&&t.collections?.includes('spotify_night_drive'))add(row,[],['夜ドライブ'],source('collection','drive-dj-finder.html:spotify_night_drive','既存夜ドライブコレクション所属。用途候補としてのみ'));
 if(row.genres.length||row.moods.length){
   assert.equal(byKey[trackKey(t)],undefined);byKey[trackKey(t)]=row;
   for(const kind of new Set(row.evidence.map(e=>sources[e.sourceId].kind)))byKind[kind]=(byKind[kind]||0)+1;
 }
}
const entries=Object.values(byKey),baseUnknown=ts.filter(t=>!facet(t).genres.length).length,byGenre={},byMood={};
for(const row of entries){for(const g of row.genres)byGenre[g]=(byGenre[g]||0)+1;for(const m of row.moods)byMood[m]=(byMood[m]||0)+1;}
const report={catalogTracks:ts.length,searchable:ts.filter(t=>t.searchable).length,genreKnown:ts.length-baseUnknown,genreUnknown:baseUnknown,sceneAndMoodAbsent:ts.filter(t=>!facet(t).moods.length).length,explicitMoodKnown:ts.filter(t=>explicitMood(facet(t)).length).length,manualLocked:ts.filter(t=>t.manualLocked).length,priorSuggestion:ts.filter(t=>prod.trackTagSuggestion(t)).length,candidateTracks:entries.length,genreCandidateTracks:entries.filter(t=>t.genres.length).length,moodCandidateTracks:entries.filter(t=>t.moods.length).length,newCandidateOutsideDefault412:ts.filter(t=>byKey[trackKey(t)]&&!t.collections?.includes('billboard_fame_84plus')).length,byKind,byGenre,byMood,confirmedNewTags:0};
const payload={schema:1,baseCommit:'1cbe3e9bdfc17335866c31747ae525e84b539da3',inputs:{htmlSha256:sha(read('drive-dj-finder.html')),mixSha256:sha(read('drive-dj-spotify-mix.js')),classificationSha256:sha(read('kpop-classification.json'))},report,sources,byKey};
// Runtime module only emits missing candidate facets and checks the binding. It never changes stored facets or guesses for new tracks.
const adapter=`(function(root){
  "use strict";
  const data=${JSON.stringify(payload)};
  function candidate(track,facets,key) {
    if (!track || !facets || facets.manual || track.manualLocked || !track.identitySafe) return null;
    const row=Object.hasOwn(data.byKey,key)?data.byKey[key]:null;if(!row||row.review!=="pending")return null;
    const actual=[String(track.spotifyId||""),String(track.isrc||""),String(track.title||""),String(track.artist||"")];
    if(!row.identity.every((v,i)=>v===actual[i]))return null;
    const genres=facets.genres.length?[]:row.genres.filter(g=>!facets.genres.includes(g));
    const moods=row.moods.filter(m=>!facets.moods.includes(m));
    if(!genres.length&&!moods.length)return null;
    const selected=row.evidence.filter(e=>e.genres.some(g=>genres.includes(g))||e.moods.some(m=>moods.includes(m)));
    const refs=selected.map(e=>data.sources[e.sourceId]);
    const long=refs.map(r=>r.description+" ["+r.ref+"]").join(" / ");
    const source=long.length<=200?long:refs.map(r=>r.description).join(" / ").slice(0,110)+" ["+selected.map(e=>e.sourceId).join(",")+"]";
    return {genres,moods,source:source.slice(0,200),review:"pending",evidence:refs};
  }
  root.DRIVE_DJ_TAG_CANDIDATES={data,candidate};
})(typeof window!=="undefined"?window:globalThis);\n`;
fs.writeFileSync(path.join(dest,'drive-dj-tag-candidates.js'),adapter);
fs.writeFileSync(path.join(dest,'tag-audit.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
