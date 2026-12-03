(() => {
  'use strict';

  if (window.__NDS_INJECTED__) return;
  window.__NDS_INJECTED__ = true;

  const manifestCache = new Map();
  const PREFERRED_PROFILES = [
    'webvtt-lssdh-ios8',
    'dfxp-ls-sdh',
    'imsc1.1',
    'simplesdh'
  ];

  function collectHttpUrlsDeep(node, out, seen, depth = 0) {
    if (!node || depth > 5) return;
    if (typeof node === 'string') {
      if (node.startsWith('http://') || node.startsWith('https://')) {
        out.push(node);
      }
      return;
    }
    if (typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        collectHttpUrlsDeep(item, out, seen, depth + 1);
      }
    } else {
      for (const val of Object.values(node)) {
        collectHttpUrlsDeep(val, out, seen, depth + 1);
      }
    }
  }

  function extractUrls(downloadable) {
    if (!downloadable) return [];
    const results = [];
    collectHttpUrlsDeep(downloadable, results, new Set(), 0);
    return [...new Set(results)];
  }

  function extractTrackUrlsAndFormat(track) {
    const dlMap = track.ttDownloadables || track.downloadables;
    if (dlMap && typeof dlMap === 'object') {
      for (const profile of PREFERRED_PROFILES) {
        const dl = dlMap[profile];
        if (!dl || dl.isImage) continue;
        const found = extractUrls(dl);
        if (found.length > 0) {
          return {
            format: profile.toLowerCase().includes('vtt') ? 'vtt' : 'ttml',
            urls: found
          };
        }
      }

      for (const [profileName, dl] of Object.entries(dlMap)) {
        if (!dl || dl.isImage) continue;
        const found = extractUrls(dl);
        if (found.length > 0) {
          return {
            format: profileName.toLowerCase().includes('vtt') ? 'vtt' : 'ttml',
            urls: found
          };
        }
      }
    }

    // Fallback: direct urls/downloadUrls on track object
    const directUrls = extractUrls(track.urls || track.downloadUrls || track.url);
    if (directUrls.length > 0) {
      return { format: 'auto', urls: directUrls };
    }

    return { format: null, urls: [] };
  }

  function parseTracksFromMovie(movieObj, rawTrackList) {
    if (!Array.isArray(rawTrackList) || rawTrackList.length === 0) return null;

    const movieId = String(
      movieObj.movieId || movieObj.viewableId || movieObj.videoId || ''
    );
    const tracks = [];
    const seenKeys = new Set();

    for (const track of rawTrackList) {
      if (!track || typeof track !== 'object') continue;
      if (track.isNoneTrack || track.isForcedNarrative) continue;

      const { format, urls } = extractTrackUrlsAndFormat(track);
      if (urls.length === 0) continue;

      const isCC =
        track.trackType === 'CLOSEDCAPTIONS' ||
        track.rawTrackType === 'closedcaptions' ||
        track.isClosedCaptions === true ||
        track.cc === true;

      const langCode = track.language || track.bcp47 || track.lang || 'unknown';
      const baseDesc =
        track.languageDescription || track.displayName || track.label || langCode;
      const displayName =
        isCC && !/\(CC\)|\[CC\]/i.test(baseDesc) ? `${baseDesc} (CC)` : baseDesc;

      const uniqueKey = `${langCode}|${isCC ? 'cc' : 'sub'}|${displayName}`;
      if (seenKeys.has(uniqueKey)) continue;
      seenKeys.add(uniqueKey);

      tracks.push({
        id: track.new_track_id || track.newTrackId || track.trackId || track.id || uniqueKey,
        language: langCode,
        languageDescription: displayName,
        isCC,
        format: format || 'auto',
        urls
      });
    }

    if (tracks.length === 0) return null;
    return { movieId, tracks };
  }

  function emitTracks(extracted) {
    const key = extracted.movieId || '__latest__';
    manifestCache.set(key, extracted);
    manifestCache.set('__latest__', extracted);
    console.info(
      `[NDS] Captured ${extracted.tracks.length} subtitle tracks for movie ${key}`
    );
    window.postMessage(
      {
        source: 'NDS_INJECTED',
        type: 'NDS_TRACKS',
        movieId: extracted.movieId,
        tracks: extracted.tracks
      },
      '*'
    );
  }

  function findTimedTextTracksDeep(obj, seen, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 12 || seen.has(obj)) return;
    seen.add(obj);

    const rawList = Array.isArray(obj.timedtexttracks)
      ? obj.timedtexttracks
      : Array.isArray(obj.textTracks) &&
          obj.textTracks.length > 0 &&
          typeof obj.textTracks[0] === 'object'
        ? obj.textTracks
        : null;

    if (rawList) {
      const extracted = parseTracksFromMovie(obj, rawList);
      if (extracted) {
        emitTracks(extracted);
      } else {
        console.info(
          '[NDS] Found track list but no text URLs extracted. Sample keys:',
          Object.keys(rawList[0] || {}),
          rawList.slice(0, 2)
        );
      }
      return;
    }

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        findTimedTextTracksDeep(obj[i], seen, depth + 1);
      }
      return;
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        findTimedTextTracksDeep(val, seen, depth + 1);
      }
    }
  }

  function patchManifestRequestDeep(obj, seen, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 6 || seen.has(obj)) return;
    seen.add(obj);

    if (Array.isArray(obj.profiles)) {
      if (!obj.profiles.includes('webvtt-lssdh-ios8')) {
        obj.profiles.unshift('webvtt-lssdh-ios8');
      }
      if (!obj.profiles.includes('dfxp-ls-sdh')) {
        obj.profiles.push('dfxp-ls-sdh');
      }
      if ('showAllSubDubTracks' in obj) {
        obj.showAllSubDubTracks = true;
      }
      return;
    }

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        patchManifestRequestDeep(obj[i], seen, depth + 1);
      }
      return;
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        patchManifestRequestDeep(val, seen, depth + 1);
      }
    }
  }

  // 1. Hook JSON.stringify to request text-based WebVTT/TTML subtitle URLs
  const originalJsonStringify = JSON.stringify;
  JSON.stringify = function (value, ...rest) {
    try {
      if (value && typeof value === 'object') {
        patchManifestRequestDeep(value, new Set(), 0);
      }
    } catch (_) {
      // Never break Netflix's own JSON serialization
    }
    return originalJsonStringify.call(this, value, ...rest);
  };

  // 2. Hook JSON.parse to capture BOTH legacy (timedtexttracks) and 2026 (textTracks) manifests
  const originalJsonParse = JSON.parse;
  JSON.parse = function (text, ...rest) {
    const parsed = originalJsonParse.call(this, text, ...rest);
    try {
      if (
        typeof text === 'string' &&
        (text.includes('timedtexttracks') || text.includes('textTracks'))
      ) {
        findTimedTextTracksDeep(parsed, new Set(), 0);
      }
    } catch (_) {
      // Never break Netflix's own JSON parsing
    }
    return parsed;
  };

  // 3. Hook Response.prototype.json as backup
  if (typeof Response !== 'undefined' && Response.prototype && Response.prototype.json) {
    const originalResponseJson = Response.prototype.json;
    Response.prototype.json = function (...args) {
      return originalResponseJson.apply(this, args).then((data) => {
        try {
          if (data && typeof data === 'object') {
            findTimedTextTracksDeep(data, new Set(), 0);
          }
        } catch (_) {
          // Ignore
        }
        return data;
      });
    };
  }

  // 4. Allow content script to request cached tracks on late load or SPA navigation
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === 'NDS_CONTENT' && event.data.type === 'NDS_REQUEST_TRACKS') {
      const requestedId = event.data.movieId ? String(event.data.movieId) : '';
      const entry =
        (requestedId && manifestCache.get(requestedId)) ||
        manifestCache.get('__latest__');

      if (entry) {
        window.postMessage(
          {
            source: 'NDS_INJECTED',
            type: 'NDS_TRACKS',
            movieId: entry.movieId,
            tracks: entry.tracks
          },
          '*'
        );
      }
    }
  });
})();
