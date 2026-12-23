// Library tools work with the app's existing catalog and import preview.
window.connectDriveDjLibrary = function connectDriveDjLibrary(app) {
  'use strict';

  const core = window.DriveDjLibrary;
  const $ = id => document.getElementById(id);
  const tagKey = 'driveDjCatalogTagsV1';
  const chartRoot = './drive-dj-charts/';
  const pageSize = 40;
  const proposalPageSize = 20;
  let tags = readTags();
  let proposals = [];
  let proposalPage = 0;
  let selected = new Set();
  let proposalRequest = 0;
  let previousImport = null;
  let manifest;
  let verifiedTracks = new Map();
  let chartTracks;
  let chartSongs = [];
  let chartMatches = [];
  let chartPage = 0;
  let chartRequest = 0;
  let selectedPeriod;
  let loadingChart = false;
  let analysisRunning = false;
  let analysisController;
  let analysisPage = 0;
  const chartFiles = new Map();
  const analysisResponses = new Map();
  const analysisBatchSize = 30;
  const analysisPageSize = 10;
  const chunkKey = ref => ref.spotifyId || ref.isrc;
  const analysisKey = ref => JSON.stringify([ref.spotifyId, ref.isrc]);

  const analysisLabels = {
    ready: 'BPM・キー取得済み',
    not_found: '取得先に該当データなし',
    incomplete: '取得先のBPM・キーが不足',
    conflict: '取得先と識別子・BPM・キーに差異',
  };

  function readTags() {
    try {
      const saved = JSON.parse(localStorage.getItem(tagKey) ?? '{}');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
      return saved;
    } catch {
      return {};
    }
  }

  function tagsFor(track) {
    return tags[app.recordId(track)];
  }

  function optionMarkup(values, unrestricted) {
    return '<option value="all">' + unrestricted + '</option>' +
      values.map(value => `<option value="${app.escape(value)}">${app.escape(value)}</option>`).join('');
  }

  function setTagFilters() {
    $('libraryMood').innerHTML = optionMarkup(core.moods, 'すべて');
    $('libraryUseCase').innerHTML = optionMarkup(core.useCases, 'すべて');
  }

  function exportTagList() {
    const scope = $('tagExportScope').value;
    const records = app.tracks().filter(track => {
      if (scope === 'ocr') return core.trackOrigin(track) === 'screen_ocr';
      if (scope === 'added') return track.userAdded;
      return scope !== 'builtin' || !track.userAdded;
    });
    if (!records.length) return setTagNotice('この範囲に書き出せる曲がありません。');
    const ids = core.countTrackKeys(records, app.recordId);
    if ([...ids.values()].some(track => !track)) return setTagNotice('行IDが重複しています。全曲バックアップをご確認ください。');
    const rows = records.map(track => core.tagCsvFields(track, app.recordId(track), tagsFor(track), app.collections(track)));
    app.download(`drive-dj-tags-${scope}-${core.chartDate()}.csv`, core.csvTable(rows), 'text/csv;charset=utf-8');
    setTagNotice(`${records.length.toLocaleString()}曲を書き出しました。`);
  }

  function setTagNotice(message) {
    $('tagNotice').textContent = message;
  }

  async function loadProposals(file) {
    const request = ++proposalRequest;
    proposals = [];
    selected = new Set();
    proposalPage = 0;
    renderProposals();
    if (!file) return;
    try {
      if (file.size > 12_000_000) throw new Error('CSVが大きすぎます。分割して読み込んでください。');
      const contents = await file.text();
      if (request !== proposalRequest) return;
      const [headers, ...rows] = app.parseCsv(contents.replace(/^\uFEFF/, ''), ',');
      if (!headers || !core.proposalColumns.every(column => headers.filter(name => name.trim() === column).length === 1)) {
        throw new Error('書き出し時の列名を使ってください。record_id、タグ3列、tag_status、tag_evidence が必要です。');
      }
      if (rows.some(row => row.length !== headers.length)) {
        throw new Error('列数が合わない行があります。CSVの引用符と列を確認してください。');
      }
      const records = rows.map(row => Object.fromEntries(headers.map((header, index) => [header.trim(), row[index]])));
      proposals = core.inspectTagProposals(records, core.countTrackKeys(app.tracks(), app.recordId), tags);
      renderProposals();
      setTagNotice(records.length ? '反映する行を選んでください。保留や照合できない行は読み飛ばします。' : 'タグ提案がありません。');
    } catch (error) {
      if (request === proposalRequest) setTagNotice(error.message);
    }
  }

  function tagChanges(entry, before) {
    const labels = { genre: 'ジャンル', mood: 'ムード', useCase: 'DJ用途' };
    return Object.entries(entry.changes).map(([axis, proposed]) => {
      const items = app.tagValues(entry.track, axis, before ? entry.current : { ...entry.current, [axis]: proposed });
      return `<span><b>${labels[axis]}</b> ${app.escape(items.join('・') || '未設定')}</span>`;
    }).join('');
  }

  function renderProposals() {
    const ready = proposals.filter(entry => entry.status === 'ready');
    const terminal = Math.max(0, Math.ceil(ready.length / proposalPageSize) - 1);
    proposalPage = Math.min(proposalPage, terminal);
    const start = proposalPage * proposalPageSize;
    $('tagPreview').hidden = !proposals.length;
    const held = proposals.length - ready.length - proposals.filter(entry => entry.status === 'same').length;
    $('tagPreviewSummary').textContent = `変更候補 ${ready.length}件・保留／照合外 ${held}件・選択 ${selected.size}件`;
    $('tagApply').disabled = !selected.size;
    $('tagPrev').disabled = proposalPage === 0;
    $('tagNext').disabled = proposalPage === terminal;
    $('tagSelectPage').disabled = !ready.length;
    $('tagPage').textContent = ready.length ? `${proposalPage + 1} / ${terminal + 1}` : '—';
    $('tagDiffRows').innerHTML = ready.slice(start, start + proposalPageSize).map((entry, index) => {
      const title = app.escape(entry.track.title);
      return `<tr><td><input type="checkbox" data-tag-index="${start + index}" aria-label="${title}を反映" ${selected.has(entry.id) ? 'checked' : ''}></td>
        <th scope="row">${title}<small>${app.escape(entry.track.artist)}</small></th>
        <td class="tag-before"><b class="tag-cell-title" aria-hidden="true">現在のタグ</b>${tagChanges(entry, true)}</td>
        <td class="tag-after"><b class="tag-cell-title" aria-hidden="true">提案タグ</b>${tagChanges(entry, false)}</td>
        <td class="tag-evidence"><b class="tag-cell-title" aria-hidden="true">根拠</b>${app.escape(entry.evidence)}</td></tr>`;
    }).join('');
    const skipped = proposals.filter(entry => entry.status !== 'ready' && entry.status !== 'same');
    $('tagSkipped').hidden = !skipped.length;
    $('tagSkippedRows').innerHTML = skipped.slice(0, 15).map(entry => {
      const label = entry.status === 'unknown' ? 'ID不一致・重複' : entry.status === 'held' ? '提案元で保留' : 'タグ形式・根拠を確認';
      const name = entry.track ? `${entry.track.title} / ${entry.track.artist}` : entry.id || 'IDなし';
      return `<li>${app.escape(name)} · ${label}</li>`;
    }).join('');
    $('tagSkippedMore').textContent = skipped.length > 15 ? `他 ${skipped.length - 15}件` : '';
  }

  function applyProposals() {
    const before = readTags();
    const live = core.countTrackKeys(app.tracks(), app.recordId);
    for (const entry of proposals) {
      if (!selected.has(entry.id)) continue;
      if (!live.get(entry.id) || JSON.stringify(before[entry.id] ?? {}) !== JSON.stringify(entry.current)) {
        setTagNotice('曲またはタグが別の操作で変わりました。CSVを読み込み直してください。');
        return;
      }
    }
    const next = core.applyTagProposals(before, proposals, selected);
    try {
      localStorage.setItem(tagKey, JSON.stringify(next));
    } catch {
      setTagNotice('端末に保存できませんでした。容量やブラウザの設定をご確認ください。');
      return;
    }
    tags = next;
    previousImport = { before, after: JSON.stringify(next), count: selected.size };
    $('tagUndo').hidden = false;
    setTagNotice(`${selected.size}曲のタグをこの端末に反映しました。`);
    selected.clear();
    proposals = [];
    renderProposals();
    app.refreshFilters();
    app.render();
  }

  function undoImport() {
    if (!previousImport) return;
    if (JSON.stringify(readTags()) !== previousImport.after) {
      $('tagUndo').hidden = true;
      previousImport = null;
      setTagNotice('別の操作でタグが変わったため、取り消しできませんでした。');
      return;
    }
    try {
      localStorage.setItem(tagKey, JSON.stringify(previousImport.before));
    } catch {
      setTagNotice('端末に保存できないため、取り消しできませんでした。');
      return;
    }
    tags = previousImport.before;
    setTagNotice(`${previousImport.count}曲のタグ反映を取り消しました。`);
    previousImport = null;
    $('tagUndo').hidden = true;
    app.refreshFilters();
    app.render();
  }

  async function chartFile(name) {
    if (!chartFiles.has(name)) {
      const pending = fetch(chartRoot + name + '.json?v=20261224').then(response => {
        if (!response.ok) throw new Error('チャートを読み込めませんでした。');
        return response.json();
      }).catch(error => {
        chartFiles.delete(name);
        throw error;
      });
      chartFiles.set(name, pending);
    }
    return chartFiles.get(name);
  }

  async function loadChart() {
    const request = ++chartRequest;
    selectedPeriod = null;
    loadingChart = true;
    $('hitStatus').textContent = '週次チャートを読み込み中…';
    $('hitResults').hidden = true;
    $('hitPagination').hidden = true;
    $('hitQueue').hidden = true;
    $('hitRetry').hidden = true;
    $('hitFindDj').disabled = true;
    $('hitAnalysisOpen').disabled = true;
    $('hitAnalysis').hidden = true;
    $('hitAnalysisOpen').setAttribute('aria-expanded', 'false');
    $('hitRange').textContent = '';
    $('hitDjTotal').textContent = '';
    try {
      if (!manifest) {
        manifest = await chartFile('index');
        const yearOptions = manifest.years.slice().reverse().map(year => `<option value="${year}">${year}年</option>`).join('');
        $('hitPeriod').innerHTML = '<option value="recent">直近1年</option><option value="week">最新収録週</option>' +
          '<option value="range">年の範囲を指定</option>' + yearOptions;
        $('hitStartYear').innerHTML = yearOptions;
        $('hitEndYear').innerHTML = yearOptions;
        $('hitStartYear').value = manifest.years.at(-2) ?? manifest.years[0];
        $('hitEndYear').value = manifest.years.at(-1);
        $('hitCoverage').textContent = `実収録 ${manifest.weekCount}週 · ${manifest.first} 〜 ${manifest.through}`;
      }
      if (request !== chartRequest) return;
      const choice = $('hitPeriod').value;
      $('hitYearRange').hidden = choice !== 'range';
      const period = core.chartPeriod(manifest, choice, $('hitStartYear').value, $('hitEndYear').value, core.chartDate());
      if (!period) {
        $('hitStatus').textContent = '終了年は開始年と同じか後の年を選んでください。';
        return;
      }
      const { from, through } = period;
      const years = from > through ? [] : manifest.years.filter(year => year >= from.slice(0, 4) && year <= through.slice(0, 4));
      const [verified, ...files] = await Promise.all([chartFile('verified-tracks'), ...years.map(chartFile)]);
      if (request !== chartRequest) return;
      verifiedTracks = core.verifiedChartIndex(verified);
      chartSongs = core.collectChartSongs(files, from, through);
      selectedPeriod = period;
      loadingChart = false;
      chartPage = 0;
      chartTracks = null;
      $('hitRange').textContent = from > through ? '選択期間の収録データなし' :
        from === through ? `${from} 公開` : `${from} 〜 ${through} 公開分`;
      renderChart();
    } catch {
      if (request !== chartRequest) return;
      $('hitStatus').textContent = 'チャートを読み込めませんでした。';
      $('hitRetry').hidden = false;
    } finally {
      if (request === chartRequest) loadingChart = false;
    }
  }

  function refreshChartMatches() {
    if (chartTracks === app.tracks()) return;
    chartTracks = app.tracks();
    chartMatches = core.matchChartSongs(chartSongs, chartTracks, verifiedTracks);
  }

  function hitRow(row, index) {
    const title = app.escape(row.title);
    const artist = app.escape(row.artist);
    const ready = core.djReady(row.track);
    const candidate = core.djReady(row.verified) ? '未収録 · DJデータあり' : row.verified ? '未収録 · Spotify確認済み' : '未収録候補';
    const labels = { listed: ready ? '収録済み · DJ可' : '収録済み · 分析待ち', unmatched: candidate, review: '照合要確認' };
    const spotifyId = row.track?.spotifyId || row.verified?.spotifyId;
    const url = spotifyId
      ? 'https://open.spotify.com/track/' + encodeURIComponent(spotifyId)
      : 'https://open.spotify.com/search/' + encodeURIComponent(row.title + ' ' + row.artist);
    let action;
    if (row.status === 'unmatched') action = `<button type="button" data-hit-index="${index}" aria-label="${title}を追加前の確認へ">追加確認</button>`;
    else if (ready) action = `<button type="button" data-hit-mix="${index}" aria-label="${title}を現在曲にして候補を探す">この曲から探す</button>`;
    else action = `<a href="${url}" target="_blank" rel="noreferrer">${spotifyId ? 'Spotify ↗' : 'Spotifyで探す ↗'}</a>`;
    const reason = core.chartReviewReasons[row.reason];
    const warning = reason ? `<details class="hit-review"><summary>照合要確認</summary><div><b>${app.escape(reason)}</b><ul>${row.candidates.slice(0, 4).map(track =>
      `<li>${app.escape(track.title + ' / ' + track.artist)}<small>${app.escape(track.bpm && track.camelot ? track.bpm + ' BPM · ' + track.camelot : 'DJデータなし')}${track.spotifyId ? ` · <a href="https://open.spotify.com/track/${encodeURIComponent(track.spotifyId)}" target="_blank" rel="noreferrer">Spotify ↗</a>` : ''}</small></li>`).join('')}</ul></div></details>` :
      `<span class="hit-state ${row.status}">${labels[row.status]}</span>`;
    return `<li class="hit-row">
      <div class="hit-rank" title="期間内の最高順位"><small>最高</small><b>#${row.peak}</b></div>
      <div class="hit-identity"><b title="${title}">${title}</b><span title="${artist}">${artist}</span></div>
      <div class="hit-stats"><b>${row.weeks}週</b><span>${row.latest}</span></div>
      <div class="hit-action">${warning}${action}</div>
    </li>`;
  }

  function newestUnmatched() {
    return chartMatches.filter(row => row.latest === manifest.through && row.latestRank <= 20 && row.status === 'unmatched')
      .sort((a, b) => a.latestRank - b.latestRank);
  }

  function renderChart() {
    refreshChartMatches();
    const query = $('hitSearch').value.normalize('NFKC').trim().toLowerCase();
    const filter = $('hitScope').value;
    const sort = $('hitSort').value;
    const list = chartMatches.map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => !query || (entry.title + ' ' + entry.artist).normalize('NFKC').toLowerCase().includes(query))
      .filter(({ entry }) => {
        if (filter === 'all') return true;
        if (filter === 'dj') return core.djReady(entry.track);
        if (filter === 'waiting') return entry.status === 'listed' && !core.djReady(entry.track);
        return entry.status === filter;
      })
      .sort((a, b) => core.sortChartSongs(a.entry, b.entry, sort));
    const maxPage = Math.max(0, Math.ceil(list.length / pageSize) - 1);
    chartPage = Math.min(chartPage, maxPage);
    const start = chartPage * pageSize;
    const visible = list.slice(start, start + pageSize);
    $('hitStatus').textContent = list.length
      ? `${start + 1}–${start + visible.length} / ${list.length.toLocaleString()}曲`
      : '条件に合う曲がありません。';
    $('hitResults').innerHTML = visible.map(({ entry, index }) => hitRow(entry, index)).join('');
    $('hitResults').hidden = !list.length;
    $('hitPagination').hidden = maxPage === 0;
    $('hitPrev').disabled = chartPage === 0;
    $('hitNext').disabled = chartPage === maxPage;
    $('hitPage').textContent = `${chartPage + 1} / ${maxPage + 1}`;
    const djCount = chartMatches.filter(row => core.djReady(row.track)).length;
    $('hitFindDj').disabled = !djCount;
    $('hitDjTotal').textContent = `${chartMatches.length.toLocaleString()}曲のうちDJ候補に使える曲 ${djCount.toLocaleString()}曲`;
    $('hitAnalysisOpen').disabled = chartMatches.length === djCount;
    const pending = $('hitPeriod').value === 'week' ? newestUnmatched() : [];
    $('hitQueue').hidden = !pending.length;
    $('hitQueue').textContent = `上位20の未収録候補 ${pending.length}曲を追加確認`;
    if (!$('hitAnalysis').hidden) renderAnalysis();
  }

  function queueHits(rows, audio = new Map()) {
    const index = core.chartTrackIndex(app.tracks());
    const eligible = rows.filter(row => core.matchChartSong(row, index, row.verified).status === 'unmatched');
    if (!eligible.length) return renderChart();
    const payload = eligible.map(row => {
      const id = core.chartIdentity(row.title, row.artist);
      const verified = audio.has(id) ? { ...row.verified, ...audio.get(id) } : row.verified;
      return core.chartImportRecord(row, verified);
    });
    if (!app.queueChartRows(payload)) $('hitStatus').textContent = '曲の追加画面に確認中の行があります。そちらを先に完了してください。';
  }

  function analysisRows() {
    return core.chartAnalysisRows(chartMatches).map(entry => {
      if (!entry.ref) {
        if (entry.row.status === 'unmatched' && core.djReady(entry.row.verified)) return { ...entry, state: 'ready', analysis: entry.row.verified };
        return { ...entry, state: 'held' };
      }
      const stored = entry.row.verified;
      if (Number.isInteger(stored?.pitchClass) && (stored.mode === 0 || stored.mode === 1)) {
        const publishedFeature = { tempo: stored.rawBpm, key: stored.pitchClass, mode: stored.mode, energy: stored.energy / 100 };
        return core.asAnalysisResult(entry, { status: 'matched', item: publishedFeature }, app.keyToCamelot);
      }
      const response = analysisResponses.get(analysisKey(entry.ref));
      return response === undefined ? { ...entry, state: 'queued' } : core.asAnalysisResult(entry, response, app.keyToCamelot);
    });
  }

  function orderedAnalysis(rows = analysisRows()) {
    return [...rows.filter(entry => entry.state === 'ready'), ...rows.filter(entry => entry.state !== 'ready')];
  }

  function renderAnalysis() {
    const rows = analysisRows();
    const queued = new Set(rows.filter(entry => entry.state === 'queued').map(entry => analysisKey(entry.ref))).size;
    const ready = rows.filter(entry => entry.state === 'ready');
    const readyNew = ready.filter(entry => entry.row.status === 'unmatched').length;
    const needsId = rows.filter(entry => entry.state === 'held' && entry.row.status !== 'review').length;
    const review = rows.filter(entry => entry.row.status === 'review' || entry.state === 'conflict').length;
    const missing = rows.filter(entry => entry.state === 'not_found' || entry.state === 'incomplete').length;
    $('hitAnalysisSummary').textContent = `未収録・未分析・照合待ち ${rows.length.toLocaleString()}曲 · ID照会待ち ${queued.toLocaleString()} · 取得済み ${ready.length} · ID確認 ${needsId.toLocaleString()} · 要確認 ${review.toLocaleString()} · 取得先データ不足 ${missing}`;
    $('hitAnalyze').textContent = queued ? `上位${Math.min(queued, analysisBatchSize)}曲のIDを一括照会` : '照会待ちのIDなし';
    $('hitAnalyze').disabled = !queued || analysisRunning;
    $('hitAnalyzeCancel').hidden = !analysisRunning;
    $('hitAnalysisQueue').hidden = !readyNew;
    $('hitAnalysisQueue').textContent = `取得済みの未収録 ${readyNew}曲を追加確認`;
    $('hitAnalysisExport').disabled = !rows.length;
    const ordered = orderedAnalysis(rows);
    const lastPage = Math.max(0, Math.ceil(ordered.length / analysisPageSize) - 1);
    analysisPage = Math.min(analysisPage, lastPage);
    const start = analysisPage * analysisPageSize;
    $('hitAnalysisRows').innerHTML = ordered.slice(start, start + analysisPageSize).map((entry, index) => {
      const { row, analysis, state } = entry;
      const label = analysisLabels[state] || entry.reason;
      const search = 'https://open.spotify.com/search/' + encodeURIComponent(row.title + ' ' + row.artist);
      const manual = state === 'ready' && row.status === 'listed'
        ? `<button type="button" data-hit-edit="${start + index}">BPM・キーを確認</button>`
        : `<a target="_blank" rel="noreferrer" href="${search}">Spotifyで確認 ↗</a>`;
      return `<li><div><b>${app.escape(row.title)}</b><span>${app.escape(row.artist)} · 最高#${row.peak}</span></div>
        <div><span>${app.escape(label)}${analysis ? ' · ' + analysis.bpm + ' BPM / ' + app.escape(analysis.camelot) : ''}</span>${manual}</div></li>`;
    }).join('');
    $('hitAnalysisPrev').disabled = analysisPage === 0;
    $('hitAnalysisNext').disabled = analysisPage === lastPage;
    $('hitAnalysisPage').textContent = `${analysisPage + 1} / ${lastPage + 1}`;
    $('hitAnalysisNav').hidden = !lastPage;
  }

  async function analyzeNextHits() {
    if (analysisRunning || loadingChart || !selectedPeriod) return;
    refreshChartMatches();
    const queued = analysisRows().filter(entry => entry.state === 'queued');
    const byRef = new Map();
    for (const entry of queued) if (!byRef.has(analysisKey(entry.ref))) byRef.set(analysisKey(entry.ref), entry.ref);
    const batch = [...byRef.values()].slice(0, analysisBatchSize);
    if (!batch.length) return;
    analysisRunning = true;
    analysisController = new AbortController();
    $('hitAnalysisProgress').textContent = `${batch.length}件のIDを照会中…`;
    renderAnalysis();
    try {
      const ids = [...new Set(batch.map(chunkKey))];
      const items = await app.chartFeatures(ids, analysisController.signal);
      const reviewed = new Set(batch.map(analysisKey));
      const selection = ref => core.selectAudioFeature(items, ref, app.spotifyIdFor);
      const needsIsrc = batch.filter(ref => ref.spotifyId && ref.isrc && selection(ref).status === 'not_found');
      const isrcs = [...new Set(needsIsrc.map(ref => ref.isrc))];
      if (isrcs.length) items.push(...await app.chartFeatures(isrcs, analysisController.signal));
      for (const ref of batch) analysisResponses.set(analysisKey(ref), selection(ref));
      const entries = queued.filter(entry => reviewed.has(analysisKey(entry.ref))).map(entry =>
        core.asAnalysisResult(entry, analysisResponses.get(analysisKey(entry.ref)), app.keyToCamelot));
      const ready = entries.filter(entry => entry.state === 'ready').length;
      $('hitAnalysisProgress').textContent = `${batch.length}件照会し、BPM・キーが ${ready}曲で揃いました。`;
    } catch {
      $('hitAnalysisProgress').textContent = analysisController.signal.aborted
        ? '照会を中止しました。もう一度ボタンを押すと再開します。'
        : '取得先から応答がありませんでした。時間を置いて再試行できます。';
    } finally {
      analysisRunning = false;
      analysisController = null;
      if (!$('hitAnalysis').hidden && selectedPeriod) renderAnalysis();
    }
  }

  function exportAnalysis() {
    refreshChartMatches();
    const rows = analysisRows().map(({ row, ref, reason, state, analysis }) => ({
      title: row.title, artist: row.artist, peak_rank: row.peak, chart_weeks: row.weeks,
      last_chart_date: row.latest, library_status: row.status, analysis_status: state,
      reason: analysisLabels[state] || reason, spotify_id: ref?.spotifyId || row.verified?.spotifyId,
      isrc: ref?.isrc || row.verified?.isrc, bpm: analysis?.bpm, raw_bpm: analysis?.rawBpm, camelot: analysis?.camelot,
      energy: analysis?.energy, feature_source: analysis ? (row.verified?.audioSource || 'ReccoBeats /v1/audio-features') : '',
      candidates: row.status === 'review' ? row.candidates.slice(0, 5).map(track => track.title + ' / ' + track.artist).join(' | ') : '',
      source: 'Billboard JAPAN Hot 100',
    }));
    if (rows.length) app.download(`hit-analysis-${selectedPeriod.from}_${selectedPeriod.through}.csv`, core.csvTable(rows), 'text/csv;charset=utf-8');
  }

  function useDjScope(track) {
    if (loadingChart || !selectedPeriod) return;
    const scope = core.makeChartDjScope(selectedPeriod, chartSongs, verifiedTracks, app.recordId);
    app.mixFrom(scope, track ?? null);
  }

  setTagFilters();
  $('tagExport').addEventListener('click', exportTagList);
  $('tagImport').addEventListener('change', event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) loadProposals(file);
  });
  $('tagDiffRows').addEventListener('change', event => {
    const input = event.target.closest('[data-tag-index]');
    if (!input) return;
    const entry = proposals.filter(proposal => proposal.status === 'ready')[Number(input.dataset.tagIndex)];
    if (!entry) return;
    if (input.checked) selected.add(entry.id);
    else selected.delete(entry.id);
    $('tagApply').disabled = !selected.size;
    $('tagPreviewSummary').textContent = $('tagPreviewSummary').textContent.replace(/選択 \d+件$/, `選択 ${selected.size}件`);
  });
  $('tagSelectPage').addEventListener('click', () => {
    const start = proposalPage * proposalPageSize;
    proposals.filter(entry => entry.status === 'ready').slice(start, start + proposalPageSize)
      .forEach(entry => selected.add(entry.id));
    renderProposals();
  });
  $('tagApply').addEventListener('click', applyProposals);
  $('tagUndo').addEventListener('click', undoImport);
  $('tagPrev').addEventListener('click', () => { proposalPage--; renderProposals(); });
  $('tagNext').addEventListener('click', () => { proposalPage++; renderProposals(); });
  window.addEventListener('storage', event => {
    if (event.key !== tagKey) return;
    tags = readTags();
    app.refreshFilters();
    app.render();
  });

  for (const id of ['hitPeriod', 'hitStartYear', 'hitEndYear']) $(id).addEventListener('change', loadChart);
  $('hitRetry').addEventListener('click', loadChart);
  $('hitFindDj').addEventListener('click', () => useDjScope());
  $('hitAnalysisOpen').addEventListener('click', () => {
    const show = $('hitAnalysis').hidden;
    $('hitAnalysis').hidden = !show;
    $('hitAnalysisOpen').setAttribute('aria-expanded', String(show));
    if (!show) return;
    analysisPage = 0;
    renderAnalysis();
  });
  $('hitAnalyze').addEventListener('click', analyzeNextHits);
  $('hitAnalyzeCancel').addEventListener('click', () => analysisController?.abort());
  $('hitAnalysisExport').addEventListener('click', exportAnalysis);
  $('hitAnalysisPrev').addEventListener('click', () => { analysisPage--; renderAnalysis(); });
  $('hitAnalysisNext').addEventListener('click', () => { analysisPage++; renderAnalysis(); });
  $('hitAnalysisQueue').addEventListener('click', () => {
    const ready = analysisRows().filter(entry => entry.state === 'ready' && entry.row.status === 'unmatched');
    const audio = new Map(ready.map(({ row, analysis }) => [core.chartIdentity(row.title, row.artist), analysis]));
    queueHits(ready.map(entry => entry.row), audio);
  });
  $('hitAnalysisRows').addEventListener('click', event => {
    const button = event.target.closest('[data-hit-edit]');
    if (!button) return;
    refreshChartMatches();
    const entries = orderedAnalysis();
    const entry = entries[Number(button.dataset.hitEdit)];
    if (entry?.state === 'ready' && entry.row.track) app.reviewChartAnalysis(entry.row.track, entry.analysis);
  });
  for (const id of ['hitSort', 'hitScope', 'hitSearch']) {
    $(id).addEventListener(id === 'hitSearch' ? 'input' : 'change', () => {
      if (loadingChart || !selectedPeriod) return;
      chartPage = 0;
      renderChart();
    });
  }
  function stepChart(direction) {
    chartPage += direction;
    renderChart();
    $('hitPanel').scrollIntoView({ block: 'start' });
  }
  $('hitPrev').addEventListener('click', () => stepChart(-1));
  $('hitNext').addEventListener('click', () => stepChart(1));
  $('hitResults').addEventListener('click', event => {
    const button = event.target.closest('[data-hit-index]');
    if (button) return queueHits([chartMatches[Number(button.dataset.hitIndex)]].filter(Boolean));
    const mix = event.target.closest('[data-hit-mix]');
    if (!mix) return;
    refreshChartMatches();
    const row = chartMatches[Number(mix.dataset.hitMix)];
    if (core.djReady(row?.track)) useDjScope(row.track);
  });
  $('hitQueue').addEventListener('click', () => queueHits(newestUnmatched()));
  return {
    tagsFor, loadChart, exportTags: () => ({ ...tags }),
    refresh() {
      if (!$('hitPanel').hidden && !loadingChart && selectedPeriod && chartTracks !== app.tracks()) renderChart();
    },
  };
};
