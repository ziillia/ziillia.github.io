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

  function chartPeriod(manifest, selected, firstYear, finalYear, today) {
    const throughToday = today < manifest.through ? today : manifest.through;
    let from;
    let through;
    let label;
    if (selected === 'recent') {
      from = oneYearBefore(today);
      through = throughToday;
      label = '直近1年のヒット曲';
    } else if (selected === 'week') {
      from = manifest.through;
      through = manifest.through;
      label = `${from}のヒット曲`;
    } else {
      const first = selected === 'range' ? firstYear : selected;
      const final = selected === 'range' ? finalYear : selected;
      if (!manifest.years.includes(first) || !manifest.years.includes(final) || first > final) return null;
      from = first + '-01-01';
      const end = final + '-12-31';
      through = end < throughToday ? end : throughToday;
      label = first === final ? `${first}年のヒット曲` : `${first}〜${final}年のヒット曲`;
    }
    return { from, through, label };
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

  const chartReviewReasons = {
    different_artist: '同じ曲名の別アーティスト',
    credit_variant: '表記・客演が異なる候補あり',
    multiple_tracks: '同じ曲名・名義に複数の録音候補',
    audio_conflict: '候補間でBPMまたはキーが不一致',
    id_conflict: '確認済みの識別子と収録曲が不一致',
  };

  function matchChartSong(song, index, verified) {
    const exact = index.credits.get(chartIdentity(song.title, song.artist)) ?? [];
    const linked = song.recordId ? index.recordIds.get(song.recordId) ?? [] : [];
    const spotify = verified?.spotifyId ? index.spotifyIds.get(verified.spotifyId) ?? [] : [];
    const isrcMatches = verified?.isrc ? index.isrcs.get(verified.isrc) ?? [] : [];
    const candidates = [...new Set([...spotify, ...isrcMatches, ...linked, ...exact])];
    const review = (reason, items = candidates) => ({ status: 'review', reason, track: null, candidates: items });
    if (!candidates.length) {
      // A title collision is only for review. It is never used to attach DJ metadata.
      const sameTitle = index.titles.get(chartText(song.title)) ?? [];
      const sameCredit = index.possibleCredits.get(chartIdentity(possibleChartCredit(song.title), possibleChartCredit(song.artist))) ?? [];
      const guestTitle = song.title.replace(/\s*[（(]\s*feat[.\s].*$/iu, '');
      const withoutGuest = guestTitle !== song.title ? index.credits.get(chartIdentity(guestTitle, song.artist)) ?? [] : [];
      const near = [...new Set([...sameTitle, ...sameCredit, ...withoutGuest])];
      if (near.length) return review(sameCredit.length || withoutGuest.length ? 'credit_variant' : 'different_artist', near);
      return { status: 'unmatched', track: null, candidates };
    }
    const isrcFor = track => String(track.isrc ?? '').trim().toUpperCase();
    const verifiedIsrc = String(verified?.isrc ?? '').trim().toUpperCase();
    if (verified?.spotifyId && candidates.some(track => {
      const isrc = isrcFor(track);
      if (verifiedIsrc && isrc && verifiedIsrc !== isrc) return true;
      return track.spotifyId && track.spotifyId !== verified.spotifyId && (!verifiedIsrc || isrc !== verifiedIsrc);
    })) return review('id_conflict');
    const authoritative = [...new Set([...spotify, ...isrcMatches, ...linked])];
    const unanchored = candidates.filter(track => !authoritative.includes(track));
    if (authoritative.length === 1 && unanchored.length && unanchored.every(track => !track.spotifyId && !isrcFor(track))) {
      const reference = authoritative[0];
      const readyUnanchored = unanchored.filter(djReady);
      if (djReady(reference) && readyUnanchored.some(track =>
        track.camelot !== reference.camelot || Math.min(Math.abs(track.bpm - reference.bpm),
          Math.abs(track.bpm * 2 - reference.bpm), Math.abs(track.bpm - reference.bpm * 2)) > .3
      )) return review('audio_conflict');
      return { status: 'listed', track: reference, candidates };
    }
    const first = candidates[0];
    const isrc = isrcFor(first);
    const sameIsrc = isrc && candidates.every(track => isrcFor(track) === isrc);
    const sameSpotify = first.spotifyId && candidates.every(track => track.spotifyId === first.spotifyId) &&
      new Set(candidates.map(isrcFor).filter(Boolean)).size <= 1;
    if (candidates.length > 1 && !sameIsrc && !sameSpotify) return review('multiple_tracks');
    const ready = candidates.filter(djReady);
    if (ready.some(track => track.camelot !== ready[0].camelot || Math.abs(track.bpm - ready[0].bpm) > .3)) {
      return review('audio_conflict');
    }
    return { status: 'listed', track: ready[0] ?? first, candidates };
  }

  function matchChartSongs(songs, tracks, verifiedIndex) {
    const index = chartTrackIndex(tracks);
    return songs.map(song => {
      const verified = verifiedIndex.get(chartIdentity(song.title, song.artist));
      return { ...song, verified, ...matchChartSong(song, index, verified) };
    });
  }

  function makeChartDjScope(period, songs, verifiedIndex, recordId) {
    let tracks;
    let stats;
    return {
      ...period, songCount: songs.length,
      tracksFor(currentTracks) {
        if (tracks === currentTracks) return stats;
        tracks = currentTracks;
        stats = new Map();
        for (const row of matchChartSongs(songs, tracks, verifiedIndex)) {
          if (row.status !== 'listed' || !djReady(row.track)) continue;
          const id = recordId(row.track);
          const previous = stats.get(id);
          if (!previous || sortChartSongs(row, previous, 'peak') < 0) stats.set(id, row);
        }
        return stats;
      },
    };
  }

  function chartAnalysisRows(matches) {
    return matches.filter(row => !djReady(row.track)).sort((a, b) => sortChartSongs(a, b, 'peak')).map(row => {
      if (row.status === 'review') return { row, reason: chartReviewReasons[row.reason] };
      if (row.status === 'unmatched' && djReady(row.verified)) return { row, reason: '取得済み・取り込み／確認待ち' };
      const known = {
        spotifyId: row.track?.spotifyId || row.verified?.spotifyId || '',
        isrc: row.track?.isrc || row.verified?.isrc || '',
      };
      const spotifyId = /^[A-Za-z0-9]{22}$/.test(known.spotifyId) ? known.spotifyId : '';
      const isrc = /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/i.test(known.isrc) ? known.isrc.toUpperCase() : '';
      if (!spotifyId && !isrc) return { row, reason: '録音のSpotify ID・ISRCを確認' };
      const ref = { spotifyId, isrc };
      return { row, ref, reason: djReady(row.verified) ? '取得済み・取り込み／確認待ち' : 'IDで一括照会可' };
    });
  }

  function selectAudioFeature(items, reference, spotifyIdFor) {
    const isrcFor = item => String(item?.isrc ?? '').trim().toUpperCase();
    const spotifyId = spotifyIdFor({ href: reference.spotifyId });
    const isrc = isrcFor(reference);
    const reccoId = String(reference._reccoId ?? '').trim();
    let best = [];
    let highest = 0;
    let conflict = false;
    for (const item of items) {
      const knownSpotify = spotifyIdFor(item);
      const knownIsrc = isrcFor(item);
      const knownRecco = String(item?.id ?? '');
      const sameSpotify = Boolean(spotifyId && knownSpotify === spotifyId);
      const sameIsrc = Boolean(isrc && knownIsrc === isrc);
      const sameRecco = Boolean(reccoId && knownRecco === reccoId);
      if (!(sameSpotify || sameIsrc || sameRecco)) continue;
      if ((reccoId && knownRecco && !sameRecco) || (isrc && knownIsrc && !sameIsrc) ||
          (spotifyId && knownSpotify && !sameSpotify && !sameIsrc)) {
        conflict = true;
        continue;
      }
      const strength = sameRecco ? 3 : sameSpotify ? 2 : 1;
      if (strength === highest) best.push(item);
      if (strength > highest) {
        best = [item];
        highest = strength;
      }
    }
    if (conflict) return { status: 'conflict', item: null };
    if (!best.length) return { status: 'not_found', item: null };
    if (best.length === 1) return { status: 'matched', item: best[0] };
    const readings = best.map(featureReading);
    if (!isrc || highest !== 1 || readings.some(value => !value)) return { status: 'conflict', item: null };
    const tempos = readings.map(value => value.tempo);
    if (Math.max(...tempos) - Math.min(...tempos) > .3 ||
        readings.some(value => value.key !== readings[0].key || value.mode !== readings[0].mode)) {
      return { status: 'conflict', item: null };
    }
    const sorted = best.slice().sort((a, b) => featureReading(a).tempo - featureReading(b).tempo);
    return { status: 'matched', item: sorted[Math.floor(sorted.length / 2)] };
  }

  function readNumber(value) {
    return value === null || value === undefined || String(value).trim() === '' ? NaN : Number(value);
  }

  function featureReading(feature) {
    const tempo = readNumber(feature.tempo ?? feature.bpm);
    const key = readNumber(feature.key);
    const mode = readNumber(feature.mode);
    if (!(tempo >= 40 && tempo <= 300 && Number.isInteger(key) && key >= 0 && key <= 11 && (mode === 0 || mode === 1))) return null;
    return { tempo, key, mode };
  }

  function asAnalysisResult(entry, selection, keyToCamelot) {
    if (!selection.item) return { ...entry, state: selection.status };
    const feature = selection.item;
    const reading = featureReading(feature);
    if (!reading) return { ...entry, state: 'incomplete' };
    const { tempo, key, mode } = reading;
    const original = entry.row.track;
    const rawBpm = Math.round(tempo * 10) / 10;
    const bpm = rawBpm < 100 ? Math.round(tempo * 20) / 10 : rawBpm;
    const camelot = keyToCamelot(key, mode);
    const currentBpm = Number(original?.bpm);
    if ((currentBpm >= 40 && currentBpm <= 300 && Math.min(Math.abs(currentBpm - bpm), Math.abs(currentBpm - rawBpm), Math.abs(currentBpm * 2 - rawBpm)) > 3) ||
        (original?.camelot && original.camelot !== camelot)) return { ...entry, state: 'conflict' };
    const energy = readNumber(feature.energy);
    const analysis = {
      spotifyId: entry.ref?.spotifyId || '',
      isrc: entry.ref?.isrc || '',
      bpm: currentBpm >= 40 && currentBpm <= 300 ? currentBpm : bpm,
      rawBpm,
      camelot,
      energy: energy >= 0 && energy <= 1 ? Math.round(energy * 100) : null,
    };
    return { ...entry, state: 'ready', analysis };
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

  const api = { tagColumns, proposalColumns, moods, useCases, trackOrigin, countTrackKeys, chartDate, oneYearBefore, chartPeriod,
    chartIdentity, collectChartSongs, chartTrackIndex, matchChartSong, matchChartSongs, verifiedChartIndex, chartImportRecord, chartImportAlreadyListed,
    chartReviewReasons, makeChartDjScope, chartAnalysisRows, selectAudioFeature, asAnalysisResult, djReady, sortChartSongs,
    trackGenres, trackMoods, trackUseCases, inspectTagProposals, applyTagProposals, tagCsvFields, csvTable };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DriveDjLibrary = api;
})(globalThis);
