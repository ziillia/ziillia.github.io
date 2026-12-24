const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { context, read } = require('./source.cjs');
const { catalogWithSpotifyMix } = context(
  ['spotifyMixCredit', 'catalogWithSpotifyMix', 'finiteNumber', 'trackOverrideKey', 'applyTrackOverride', 'buildTracks'],
  { baseTracks: [], userTracks: [], trackOverrides: {}, camelots: ['4A', '7B'] }
);
const existing = { title: 'SUN', artist: 'Gen Hoshino', spotifyId: 'known', identitySafe: true, bpm: 108, searchable: false, collections: ['original'] };
const update = { existing: { known: [216, '4A'] }, additions: [['new', 'CODE', 'New', 'Artist', 75, '7B']] };

test('Spotify values fill gaps while preserving stored tempo and collections', () => {
  const [enriched, added] = catalogWithSpotifyMix([existing], [], update);
  assert.equal(enriched.bpm, 108);
  assert.equal(enriched.camelot, '4A');
  assert.equal(enriched.searchable, true);
  assert.deepEqual(Array.from(enriched.collections), ['original', 'spotify_mix_recording']);
  assert.equal(existing.camelot, undefined);
  assert.equal(added.energy, null);
});

test('known keys and locked edits survive and user tracks take precedence over new catalog entries', () => {
  const locked = { ...existing, manualLocked: true };
  const withKey = { ...existing, camelot: '7B' };
  const duplicates = [{ spotifyId: 'new' }, { isrc: 'CODE' }, { title: ' new ', artist: 'ARTIST' }];
  for (const duplicate of duplicates) {
    const result = catalogWithSpotifyMix([locked, withKey], [duplicate], update);
    assert.equal(result.length, 3);
    assert.strictEqual(result[0], locked);
    assert.strictEqual(result[1], withKey);
    assert.strictEqual(result[2], duplicate);
  }
});

test('bundled recording data enriches the production catalog and shared overrides still win', () => {
  const window = {};
  vm.runInNewContext(read('drive-dj-spotify-mix.js'), { window });
  const source = window.DRIVE_DJ_SPOTIFY_MIX;
  const ctx = context(['baseTracks', 'spotifyMixCredit', 'catalogWithSpotifyMix', 'finiteNumber',
    'trackOverrideKey', 'applyTrackOverride', 'buildTracks'], {
    userTracks: [], spotifyMixCatalog: source, camelots: ['4A', '7B'],
    trackOverrides: { 'spotify:5g5ioDgBlDUQduaGJHSRkN': { bpm: 131, camelot: '7B' } }
  });
  const catalog = ctx.buildTracks();
  assert.equal(catalog.length, 10781 + 373);
  assert.equal(catalog.filter(track => track.collections?.includes('spotify_mix_recording')).length, 888);
  const overridden = catalog.find(track => track.spotifyId === '5g5ioDgBlDUQduaGJHSRkN');
  assert.equal(overridden.bpm, 131);
  assert.equal(overridden.camelot, '7B');
  assert.equal(overridden.originalCamelot, '11B');
});
