const test = require('node:test');
const assert = require('node:assert/strict');
const { read, context } = require('./source.cjs');
const lib = require('../../drive-dj-library-core.js');

test('rolling and calendar ranges count only the selected publication dates', () => {
  const earlier = { weeks: ['2024-12-11', '2024-12-25'], songs: [['BJH1', 'Song', 'Artist', [0, 1, 1, 39]]] };
  const later = { weeks: ['2025-01-08', '2025-12-24'], songs: [['BJH1', 'Song', 'Artist', [0, 42, 1, 33]]] };
  assert.equal(lib.oneYearBefore('2024-02-29'), '2023-02-28');
  assert.equal(lib.chartDate(new Date('2025-12-23T15:00:00Z')), '2025-12-24');
  const [rolling] = lib.collectChartSongs([earlier, later], '2024-12-24', '2025-12-24');
  assert.equal(rolling.peak, 33);
  assert.equal(rolling.weeks, 3);
  assert.equal(rolling.latest, '2025-12-24');
  const [calendar] = lib.collectChartSongs([earlier, later], '2025-01-01', '2025-12-31');
  assert.equal(calendar.weeks, 2);
});

test('an inclusive range uses publication years, and the DJ scope refreshes after library changes', () => {
  const calendar = { years: ['2020','2021','2022','2023','2024','2025','2026'], through: '2026-12-23' };
  const range = lib.chartPeriod(calendar, 'range', '2021', '2025', '2026-12-24');
  assert.deepEqual(range, { from:'2021-01-01', through:'2025-12-31', label:'2021〜2025年のヒット曲' });
  assert.equal(lib.chartPeriod(calendar, 'range', '2025', '2021', '2026-12-24'), null);
  assert.equal(lib.chartPeriod(calendar, 'range', '2025', '2026', '2026-12-24').through,'2026-12-23');
  const song = { title: 'Returning hit', artist: 'Artist', recordId: 'BJH2', peak: 5, weeks: 6, latest: '2025-01-08' };
  const scope = lib.makeChartDjScope(range, [song], new Map(), t => t.uid);
  const recording = { uid: 'one', title: song.title, artist: song.artist, year: 2009, billboardRecordIds: ['BJH2'], bpm: 130, camelot: '2A' };
  const other = { uid:'two', title: song.title, artist: 'Other', year: 2023, bpm: 130, camelot: '2A' };
  assert.deepEqual([...scope.tracksFor([recording, other]).keys()], ['one']);
  assert.equal(scope.tracksFor([recording]).get('one').peak, 5);
  assert.equal(scope.tracksFor([{ ...recording, bpm: null }]).size, 0);
});

test('chart lookup respects the recording credit and sorts by stats for the selected period', () => {
  const original = { title: 'SUPER SHINE', artist: 'EXILE', bpm: 120, camelot: '2A', billboardRecordIds: ['BJH11'] };
  const later = { title: 'SUPER SHINE', artist: 'GENERATIONS from EXILE TRIBE', bpm: 118, camelot: '3B' };
  const index = lib.chartTrackIndex([original, later]);
  assert.equal(lib.matchChartSong({ title: 'ＳＵＰＥＲ ＳＨＩＮＥ', artist: 'EXILE' }, index).track, original);
  assert.equal(lib.matchChartSong({ title: 'SUPER SHINE', artist: later.artist }, index).track, later);
  assert.equal(lib.matchChartSong({ title: 'SUPER SHINE', artist: 'EXILE TRIBE' }, index).status, 'review');
  assert.equal(lib.matchChartSong({ title: 'SUPER SHINE - Live', artist: 'EXILE' }, index).track, null);
  assert.equal(lib.matchChartSong({ recordId: 'BJH11', title: 'Different spelling', artist: 'Different spelling' }, index).track, original);
  const one = { ...original, isrc: 'JPAA00000001' };
  const conflicting = { ...one, camelot: '3A' };
  const ambiguous = lib.chartTrackIndex([one, conflicting]);
  assert.equal(lib.matchChartSong(original, ambiguous).status, 'review');
  assert.equal(lib.matchChartSong(original, ambiguous).reason, 'audio_conflict');
  const copiedOcr = { ...original, billboardRecordIds: [], bpm: 60 };
  assert.equal(lib.matchChartSong({ ...original, recordId: 'BJH11' },lib.chartTrackIndex([original, copiedOcr])).track, original);
  const disagree = { ...copiedOcr, camelot: '7B' };
  assert.equal(lib.matchChartSong({ ...original, recordId: 'BJH11' },lib.chartTrackIndex([original, disagree])).reason, 'audio_conflict');
  const items = [{ peak: 1, weeks: 2, latest: '2025-12-03' }, { peak: 6, weeks: 8, latest: '2025-12-24' }];
  assert.ok(lib.sortChartSongs(...items, 'peak') < 0);
  assert.ok(lib.sortChartSongs(...items, 'weeks') > 0);
  assert.ok(lib.sortChartSongs(...items, 'recent') > 0);
});

test('published chart index contains the archive and the first and last charts can be opened', () => {
  const manifest = JSON.parse(read('drive-dj-charts/index.json'));
  const start = JSON.parse(read('drive-dj-charts/2008.json'));
  const end = JSON.parse(read(`drive-dj-charts/${manifest.through.slice(0, 4)}.json`));
  assert.equal(start.weeks[0], manifest.first);
  assert.equal(end.weeks.at(-1), manifest.through);
  const latest = lib.collectChartSongs([end], manifest.through, manifest.through);
  assert.equal(latest.length, 100);
  assert.equal(latest.find(item => item.peak === 1).title, manifest.latest[0].title);
});

test('verified Spotify IDs prevent a chart import from duplicating label aliases and carry only verified DJ data', () => {
  const verified = require('../../drive-dj-charts/verified-tracks.json');
  const index = lib.verifiedChartIndex(verified);
  const song = { title: '春が灯り', artist: '米津玄師', latestRank: 2, latest: '2026-12-23' };
  const link = index.get(lib.chartIdentity(song.title, song.artist));
  const known = { title: '春が灯り - When Spring Glows', artist: 'Kenshi Yonezu', spotifyId: link.spotifyId };
  const catalog = lib.chartTrackIndex([known]);
  assert.equal(lib.matchChartSong(song, catalog, link).track, known);
  const row = lib.chartImportRecord(song, link);
  assert.equal(row.bpm, '');
  assert.equal(row.confidence, 'review');
  assert.equal(lib.chartImportAlreadyListed(row, catalog), true);

  const dance = index.get(lib.chartIdentity('Love Options', 'BESTie'));
  const djRow = lib.chartImportRecord({ ...song, title: 'Love Options', artist: 'BESTie' }, dance);
  assert.equal(djRow.camelot, '6A');
  assert.equal(djRow.confidence, 'auto');
  assert.equal(lib.djReady(djRow), true);
  assert.equal(lib.chartImportAlreadyListed({ ...djRow, spotifyId: '', isrc: '', artist: 'Other' }, catalog), false);
});

test('only known IDs can be requested for a chart analysis batch and reviews retain their reasons', () => {
  const base = { peak: 1, weeks: 1, latest: '2025-12-26' };
  const linked = { ...base, title:'Catalog', status:'listed', track:{ spotifyId:'37EITaEG3UyWedRZrERoaK', isrc:'JPPO02302087',bpm:120 } };
  const review = { ...base, title:'Namesake', status:'review', reason:'different_artist', track:null, verified:linked.track };
  const unknown = { ...base, title:'Unknown', status:'unmatched', track:null };
  const ready = { ...base, title:'Ready', status:'listed', track:{ bpm:120, camelot:'2A' } };
  const rows = lib.chartAnalysisRows([linked, review, unknown, ready]);
  assert.equal(rows.length,3);
  assert.deepEqual(rows.find(row=>row.row===linked).ref,{spotifyId:'37EITaEG3UyWedRZrERoaK',isrc:'JPPO02302087'});
  assert.equal(rows.find(row=>row.row===review).ref,undefined);
  assert.equal(rows.find(row=>row.row===review).reason,'同じ曲名の別アーティスト');
  assert.equal(rows.find(row=>row.row===unknown).ref,undefined);
});

test('chart analysis rejects ambiguous identity and inconsistent audio; equivalent ISRC readings may supplement a half-time BPM', () => {
  const vm = context(['extractSpotifyId','spotifyIdFromTrack','modeIsMajor','musicalKeyToCamelot']);
  const ref = { spotifyId:'37EITaEG3UyWedRZrERoaK', isrc:'JPPO02302087' };
  const chosen = { href:'https://open.spotify.com/track/4CEg2ZSlsQaO8zOCai89gA',isrc:ref.isrc,key:4,mode:1,tempo:189.877,energy:.7 };
  const another = { ...chosen, href:'https://open.spotify.com/track/1yIYHFowKWKqS6ujaCViQd',tempo:189.912 };
  const pick = items => lib.selectAudioFeature(items,ref,vm.spotifyIdFromTrack);
  assert.equal(pick([{ ...chosen, isrc:'JPPO02302088' }]).status,'not_found');
  assert.equal(pick([{ ...chosen, href:ref.spotifyId, isrc:'JPPO02302088' }]).status,'conflict');
  assert.equal(pick([chosen, { ...another, key:5 }]).status,'conflict');
  const row = { row:{ track:{ bpm:94.879 } } };
  const result = lib.asAnalysisResult(row,pick([chosen,another]),vm.musicalKeyToCamelot);
  assert.equal(result.state,'ready');
  assert.equal(result.analysis.bpm,94.879);
  assert.equal(result.analysis.camelot,'12B');
  assert.equal(lib.asAnalysisResult({ row:{ track:{ bpm:102 } } },pick([chosen]),vm.musicalKeyToCamelot).state,'conflict');
  assert.equal(lib.asAnalysisResult(row,pick([{ ...chosen,key:-1 }]),vm.musicalKeyToCamelot).state,'incomplete');
  assert.equal(row.row.track.camelot,undefined);
});

test('K-POP derives from its existing collection, and custom destination names are not genres', () => {
  const track = { genre: '夜ドライブ', scene: 'ビルド', collections: ['user_playlist_night'] };
  assert.deepEqual(lib.trackGenres(track, undefined, false), ['未分類']);
  assert.deepEqual(lib.trackMoods(track), ['夜ドライブ']);
  assert.deepEqual(lib.trackGenres(track, { genre: ['ダンスポップ'] }, true), ['ダンスポップ', 'K-POP']);
  assert.deepEqual(track.collections, ['user_playlist_night']);
});

test('CSV tag proposals only update selected exact IDs with evidence; duplicates and held rows are excluded', () => {
  const tracks = [{ id: 'builtin:1', title: 'Same song', bpm: 120 }, { id: 'added:2', title: 'Same song', bpm: 125 }];
  const index = lib.countTrackKeys(tracks, track => track.id);
  const proposal = (record_id, rest = {}) => ({ record_id, tag_genre: 'R&B', tag_mood: 'メロウ',
    tag_use_case: '', tag_status: 'suggested', tag_evidence: 'Album source', ...rest });
  const current = { 'builtin:1': { useCase: ['ビルド'] } };
  const input = [proposal('builtin:1'), proposal('added:2'), proposal('added:2'), proposal('missing'),
    proposal('pending', { tag_status: 'review' })];
  assert.deepEqual(lib.inspectTagProposals(input, index, current).map(row => row.status), ['ready', 'unknown', 'unknown', 'unknown', 'unknown']);
  const ready = lib.inspectTagProposals([proposal('builtin:1'), proposal('added:2', { tag_status: 'review' })], index, current);
  assert.equal(ready[1].status, 'held');
  assert.equal(lib.inspectTagProposals([proposal('added:2', { tag_evidence: '' })], index, current)[0].status, 'invalid');
  assert.equal(lib.inspectTagProposals([proposal('added:2', { tag_mood: 'Album' })], index, current)[0].status, 'invalid');
  const next = lib.applyTagProposals(current, ready, new Set(['builtin:1', 'added:2']));
  assert.deepEqual(next['builtin:1'], { useCase: ['ビルド'], genre: ['R&B'], mood: ['メロウ'], evidence: 'Album source' });
  assert.equal(next['added:2'], undefined);
  assert.deepEqual(current, { 'builtin:1': { useCase: ['ビルド'] } });
  assert.deepEqual(tracks.map(track => track.bpm), [120, 125]);
});

test('CSV preserves IDs and quotes while preventing spreadsheet evaluation of a leading equals sign', () => {
  const table = lib.csvTable([{ record_id: 'added:name:song|artist||', artist: '=LOVE', title: 'A, "B"' }]);
  const ctx = context(['parseDelimited']);
  const [, row] = ctx.parseDelimited(table.slice(1), ',');
  assert.deepEqual(Array.from(row), ['added:name:song|artist||', "'=LOVE", 'A, "B"']);
});

test('enrichment accepts real identifiers only, ignores shuffled results and rejects contradictory or ambiguous evidence', () => {
  const ctx = context(['extractSpotifyId', 'spotifyIdFromTrack', 'matchByRef']);
  const id = '2ozC6o92iolXQI6aZptmBp';
  const good = { id: 'recco-one', href: 'https://open.spotify.com/track/' + id, isrc: 'JPPO01806083' };
  const wrong = { id: 'recco-other', href: 'https://open.spotify.com/track/1Rvh5RimhF3ndpclBmIdeJ', isrc: 'JPPO00766860' };
  assert.equal(ctx.matchByRef([wrong, good], { spotifyId: id }), good);
  assert.equal(ctx.matchByRef([wrong, good], { isrc: 'jppo01806083' }), good);
  assert.equal(ctx.matchByRef([wrong, good], { _reccoId: 'recco-one' }), good);
  assert.equal(ctx.matchByRef([wrong], { spotifyId: id }), null);
  assert.equal(ctx.matchByRef([good], { spotifyId: id, isrc: wrong.isrc }), null);
  assert.equal(ctx.matchByRef([good, { ...good, id: 'recco-tie' }], { spotifyId: id }), null);
  assert.equal(ctx.matchByRef([{}], {}), null);
});

test('unavailable ReccoBeats key does not generate a Camelot key and keeps the recording source', () => {
  const ctx = context(['finiteNumber', 'clamp', 'modeIsMajor', 'musicalKeyToCamelot', 'applyFeature']);
  const row = { title: 'Title', artist: 'Artist', source: 'Spotify画面録画OCR' };
  assert.equal(ctx.applyFeature(row, { tempo: 125, key: -1, mode: 0, energy: .7 }), false);
  assert.equal(row.camelot, undefined);
  assert.equal(row.source, 'Spotify画面録画OCR');
  assert.equal(ctx.applyFeature(row, { tempo: 125, key: 0, mode: 1, energy: .7 }), true);
  assert.equal(row.camelot, '8B');
  assert.equal(row.energy, 70);
  const conflict = { bpm: 100, camelot: '1A', confidence: 'confirmed', _userReviewed: true, selected: true };
  ctx.applyFeature(conflict, { tempo: 125, key: 0, mode: 1, energy: .7 });
  assert.equal(conflict.bpm, 100);
  assert.equal(conflict.camelot, '1A');
  assert.equal(conflict._conflict, true);
  assert.equal(conflict._userReviewed, false);
  assert.equal(conflict.selected, false);
});
