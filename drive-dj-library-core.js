// Shared by the browser, the catalog export tool and regression tests.
(function (root) {
  'use strict';

  const tagColumns = {
    genre: 'tag_genre',
    mood: 'tag_mood',
    useCase: 'tag_use_case',
  };
  const proposalColumns = ['record_id', ...Object.values(tagColumns), 'tag_status', 'tag_evidence'];
  const moods = ['明るい', 'メロウ', 'ダーク', '高揚', '切ない', '夜ドライブ'];
  const useCases = ['ウォームアップ', 'ビルド', 'ピーク', 'クールダウン', 'ブリッジ'];

  function chartText(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase()
      .replace(/[’‘]/g, "'").replace(/[〜～]/g, '~').replace(/\s+/gu, '');
  }

  function chartIdentity(title, artist) {
    return JSON.stringify([chartText(title), chartText(artist)]);
  }

  function possibleChartCredit(value) {
    return chartText(value).replace(/[^\p{L}\p{N}]/gu, '');
  }

  function trackOrigin(track) {
    if (!track.userAdded) return 'built_in';
    if (track.source === 'Spotify画面録画OCR') return 'screen_ocr';
    if (String(track.tags ?? '').split('・').includes('Spotify画面録画OCR')) return 'possible_screen_ocr';
    return 'other_added';
  }

  function countTrackKeys(tracks, recordId) {
    const byId = new Map();
    for (const track of tracks) {
      const id = recordId(track);
      byId.set(id, byId.has(id) ? null : track);
    }
    return byId;
  }

  function chartDate(value = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(value);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${fields.year}-${fields.month}-${fields.day}`;
  }

  function oneYearBefore(day) {
    const [year, month, date] = day.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
    return `${year - 1}-${String(month).padStart(2, '0')}-${String(Math.min(date, lastDay)).padStart(2, '0')}`;
  }

  // Only occurrences within the selected publication dates contribute to the result.
  function collectChartSongs(files, from, through) {
    const songs = new Map();
    for (const file of files) {
      for (const [recordId, title, artist, ranks] of file.songs) {
        const key = recordId || chartIdentity(title, artist);
        for (let position = 0; position < ranks.length; position += 2) {
          const day = file.weeks[ranks[position]];
          const rank = ranks[position + 1];
          if (!day || day < from || day > through) continue;
          if (!songs.has(key)) songs.set(key, { recordId, title, artist, weekly: new Map() });
          const dates = songs.get(key).weekly;
          dates.set(day, Math.min(dates.get(day) ?? 100, rank));
        }
      }
    }
    return Array.from(songs.values(), ({ recordId, title, artist, weekly }) => {
      const dates = Array.from(weekly.keys()).sort();
      return {
        recordId, title, artist,
        peak: Math.min(...weekly.values()),
        weeks: dates.length,
        latest: dates.at(-1), latestRank: weekly.get(dates.at(-1)),
      };
    });
  }

  function chartTrackIndex(tracks) {
    const recordIds = new Map();
    const credits = new Map();
    const titles = new Map();
    const possibleCredits = new Map();
    const spotifyIds = new Map();
    const isrcs = new Map();
    const append = (map, key, value) => {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(value);
    };
    for (const track of tracks) {
      for (const id of new Set(track.billboardRecordIds ?? [])) append(recordIds, id, track);
      if (track.spotifyId) append(spotifyIds, track.spotifyId, track);
      if (track.isrc) append(isrcs, String(track.isrc).trim().toUpperCase(), track);
      append(credits, chartIdentity(track.title, track.artist), track);
      append(titles, chartText(track.title), track);
      append(possibleCredits, chartIdentity(possibleChartCredit(track.title), possibleChartCredit(track.artist)), track);
    }
    return { recordIds, credits, titles, possibleCredits, spotifyIds, isrcs };
  }

  function matchChartSong(song, index, verified) {
    const exact = index.credits.get(chartIdentity(song.title, song.artist)) ?? [];
    const linked = song.recordId ? index.recordIds.get(song.recordId) ?? [] : [];
    const spotify = verified?.spotifyId ? index.spotifyIds.get(verified.spotifyId) ?? [] : [];
    const isrcMatches = verified?.isrc ? index.isrcs.get(verified.isrc) ?? [] : [];
    const candidates = [...new Set([...spotify, ...isrcMatches, ...linked, ...exact])];
    if (!candidates.length) {
      // A title collision is only for review. It is never used to attach DJ metadata.
      const sameTitle = index.titles.get(chartText(song.title)) ?? [];
      const sameCredit = index.possibleCredits.get(chartIdentity(possibleChartCredit(song.title), possibleChartCredit(song.artist))) ?? [];
      const guestTitle = song.title.replace(/\s*[（(]\s*feat[.\s].*$/iu, '');
      const withoutGuest = guestTitle !== song.title ? index.credits.get(chartIdentity(guestTitle, song.artist)) ?? [] : [];
      const near = [...new Set([...sameTitle, ...sameCredit, ...withoutGuest])];
      return { status: near.length ? 'review' : 'unmatched', track: null, candidates: near };
    }
    if (candidates.length === 1) return { status: 'listed', track: candidates[0], candidates };
    const isrc = String(candidates[0].isrc ?? '').trim().toUpperCase();
    if (isrc && candidates.every(track => String(track.isrc ?? '').trim().toUpperCase() === isrc)) {
      const ready = candidates.filter(djReady);
      if (ready.some(track => track.camelot !== ready[0].camelot || Math.abs(track.bpm - ready[0].bpm) > .3)) {
        return { status: 'review', track: null, candidates };
      }
      return { status: 'listed', track: ready[0] ?? candidates[0], candidates };
    }
    return { status: 'review', track: null, candidates };
  }

  function verifiedChartIndex(records) {
    return new Map(records.map(record => [chartIdentity(record.title, record.artist), record]));
  }

  function chartImportRecord(song, verified) {
    const analyzed = djReady(verified);
    return {
      title: song.title, artist: song.artist, chartRank: song.latestRank,
      spotifyId: verified?.spotifyId ?? '', isrc: verified?.isrc ?? '',
      bpm: analyzed ? verified.bpm : '', rawBpm: analyzed ? verified.rawBpm : '',
      camelot: analyzed ? verified.camelot : '', energy: analyzed ? verified.energy : '',
      source: `Billboard JAPAN Hot 100 (${song.latest})`,
      tags: analyzed ? 'Billboard Hot 100・ReccoBeats ID一致' : 'Billboard Hot 100',
      analysisStatus: analyzed ? 'complete' : 'unresolved', qualityTier: analyzed ? 'B' : 'D',
      confidence: analyzed ? 'auto' : 'review',
    };
  }

  function chartImportAlreadyListed(row, index) {
    const spotify = row.spotifyId ? index.spotifyIds.get(row.spotifyId) ?? [] : [];
    const isrcs = row.isrc ? index.isrcs.get(String(row.isrc).trim().toUpperCase()) ?? [] : [];
    const credits = index.credits.get(chartIdentity(row.title, row.artist)) ?? [];
    return spotify.length > 0 || isrcs.length > 0 || credits.length > 0;
  }

  function djReady(track) {
    return Boolean(track && track.searchable !== false && Number(track.bpm) >= 40 &&
      Number(track.bpm) <= 300 && /^(?:[1-9]|1[0-2])[AB]$/.test(track.camelot));
  }

  function sortChartSongs(left, right, sort) {
    if (sort === 'weeks' && left.weeks !== right.weeks) return right.weeks - left.weeks;
    if (sort === 'recent' && left.latest !== right.latest) return right.latest.localeCompare(left.latest);
    if (sort === 'recent' && left.latestRank !== right.latestRank) return left.latestRank - right.latestRank;
    return left.peak - right.peak || right.weeks - left.weeks ||
      right.latest.localeCompare(left.latest) || left.title.localeCompare(right.title, 'ja');
  }

  function values(value) {
    return [...new Set(String(value ?? '').split('|').map(word => word.normalize('NFKC').trim()).filter(Boolean))];
  }

  function trackGenres(track, tags, isKpop) {
    const original = String(track.genre ?? '').split('／').flatMap(values)
      .filter(genre => genre !== '未分類' && genre !== '夜ドライブ');
    const genres = [...new Set([...(tags?.genre ?? original), ...(isKpop ? ['K-POP'] : [])])];
    return genres.length ? genres : ['未分類'];
  }

  function trackMoods(track, tags) {
    return tags?.mood ?? (track.genre === '夜ドライブ' ? ['夜ドライブ'] : []);
  }

  function trackUseCases(track, tags) {
    return tags?.useCase ?? (useCases.includes(track.scene) ? [track.scene] : []);
  }

  function validTags(axis, tags) {
    if (tags.length > (axis === 'useCase' ? 1 : 2)) return false;
    if (tags.some(tag => !tag || tag.length > 36 || /[\x00-\x1f\x7f]/.test(tag))) return false;
    if (axis === 'mood') return tags.every(tag => moods.includes(tag));
    if (axis === 'useCase') return tags.every(tag => useCases.includes(tag));
    return tags.every(tag => tag !== '未分類' && tag !== '夜ドライブ');
  }

  function inspectTagProposals(records, byId, stored) {
    const counts = new Map();
    for (const record of records) {
      const id = String(record.record_id ?? '');
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return records.map(record => {
      const id = String(record.record_id ?? '');
      const track = byId.get(id);
      const result = { id, track, current: stored[id] ?? {}, changes: {}, evidence: '', status: '' };
      if (!track || counts.get(id) !== 1) return { ...result, status: 'unknown' };
      if (record.tag_status !== 'suggested') return { ...result, status: 'held' };
      const evidence = String(record.tag_evidence ?? '').trim();
      if (!evidence || evidence.length > 500) return { ...result, status: 'invalid' };
      for (const [axis, column] of Object.entries(tagColumns)) {
        const raw = String(record[column] ?? '');
        const tags = values(raw);
        if (raw.trim() && !tags.length) return { ...result, status: 'invalid', changes: {} };
        if (!validTags(axis, tags)) return { ...result, status: 'invalid', changes: {} };
        if (tags.length && JSON.stringify(tags) !== JSON.stringify(result.current[axis])) result.changes[axis] = tags;
      }
      return { ...result, evidence, status: Object.keys(result.changes).length ? 'ready' : 'same' };
    });
  }

  function applyTagProposals(stored, proposals, selected) {
    const next = { ...stored };
    for (const entry of proposals) {
      if (entry.status === 'ready' && selected.has(entry.id)) {
        next[entry.id] = { ...entry.current, ...entry.changes, evidence: entry.evidence };
      }
    }
    return next;
  }

  function tagCsvFields(track, recordId, stored, collections) {
    const current = stored ?? {};
    return {
      record_id: recordId, origin: trackOrigin(track), title: track.title, artist: track.artist,
      album: track.albumName, spotify_id: track.spotifyId,
      spotify_url: track.spotifyId ? 'https://open.spotify.com/track/' + track.spotifyId : '',
      isrc: track.isrc,
      year: track.year, bpm: track.bpm, camelot: track.camelot, energy: track.energy,
      collection_ids: collections.join('|'), source: track.source, added_at: track.addedAt,
      current_genre: track.genre, current_scene: track.scene, existing_tags: track.tags,
      tag_genre: current.genre?.join('|'), tag_mood: current.mood?.join('|'),
      tag_use_case: current.useCase?.join('|'), tag_status: current.evidence ? 'suggested' : '',
      tag_evidence: current.evidence,
    };
  }

  function csvTable(rows, fields = Object.keys(rows[0] ?? {})) {
    function csvText(value) {
      let text = String(value ?? '');
      // Preserve the data while stopping spreadsheet formula evaluation.
      if (typeof value !== 'number' && /^[\s\u0000-\u001f]*[=+\-@]/u.test(text.normalize('NFKC'))) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return '\uFEFF' + [fields, ...rows.map(row => fields.map(field => row[field]))]
      .map(row => row.map(csvText).join(',')).join('\r\n') + '\r\n';
  }

  const api = { tagColumns, proposalColumns, moods, useCases, trackOrigin, countTrackKeys, chartDate, oneYearBefore,
    chartIdentity, collectChartSongs, chartTrackIndex, matchChartSong, verifiedChartIndex, chartImportRecord, chartImportAlreadyListed, djReady, sortChartSongs,
    trackGenres, trackMoods, trackUseCases, inspectTagProposals, applyTagProposals, tagCsvFields, csvTable };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DriveDjLibrary = api;
})(globalThis);
