(() => {
  'use strict';

  function parseClockTime(str) {
    if (!str) return NaN;
    const clean = str.replace(',', '.');
    const parts = clean.split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) return NaN;
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return NaN;
  }

  function parseTtmlTime(str, tickRate) {
    if (!str) return NaN;
    const trimmed = str.trim();
    if (trimmed.endsWith('t')) {
      return parseFloat(trimmed.slice(0, -1)) / tickRate;
    }
    if (trimmed.endsWith('ms')) {
      return parseFloat(trimmed.slice(0, -2)) / 1000;
    }
    if (trimmed.endsWith('s')) {
      return parseFloat(trimmed.slice(0, -1));
    }
    return parseClockTime(trimmed);
  }

  function cleanVttLine(str) {
    return str
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');
  }

  function parseWebVTT(vttText) {
    const cues = [];
    const normalized = vttText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.split(/\n{2,}/);

    for (const block of blocks) {
      const lines = block.trim().split('\n');
      const timeLineIdx = lines.findIndex((line) => line.includes('-->'));
      if (timeLineIdx === -1) continue;

      const timeLine = lines[timeLineIdx];
      const match = timeLine.match(
        /(\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}/
      );
      if (!match) continue;

      const [startStr, endStr] = match[0].split('-->').map((s) => s.trim());
      const start = parseClockTime(startStr);
      const end = parseClockTime(endStr);
      if (Number.isNaN(start) || Number.isNaN(end)) continue;

      const textLines = lines
        .slice(timeLineIdx + 1)
        .map((l) => cleanVttLine(l).trim())
        .filter(Boolean);

      if (textLines.length > 0) {
        cues.push({ start, end, text: textLines.join('\n') });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function extractTtmlText(node) {
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += child.nodeValue;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.localName === 'br') {
          out += '\n';
        } else {
          out += extractTtmlText(child);
        }
      }
    }
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');
  }

  function readTickRate(ttElem) {
    if (!ttElem || !ttElem.attributes) return 10000000;
    for (let i = 0; i < ttElem.attributes.length; i++) {
      const attr = ttElem.attributes[i];
      if (attr.localName === 'tickRate' || attr.name.endsWith('tickRate')) {
        const val = Number(attr.value);
        if (val > 0) return val;
      }
    }
    return 10000000;
  }

  function parseTTML(xmlText) {
    const cues = [];
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return cues;

    const ttElem = doc.getElementsByTagName('tt')[0];
    const tickRate = readTickRate(ttElem);

    const pNodes = doc.getElementsByTagName('p');
    for (let i = 0; i < pNodes.length; i++) {
      const p = pNodes[i];
      const beginAttr = p.getAttribute('begin');
      const endAttr = p.getAttribute('end');
      const durAttr = p.getAttribute('dur');

      const start = parseTtmlTime(beginAttr, tickRate);
      let end = parseTtmlTime(endAttr, tickRate);
      if (Number.isNaN(end) && durAttr) {
        end = start + parseTtmlTime(durAttr, tickRate);
      }
      if (Number.isNaN(start) || Number.isNaN(end)) continue;

      const text = extractTtmlText(p).trim();
      if (text) {
        cues.push({ start, end, text });
      }
    }

    return cues.sort((a, b) => a.start - b.start);
  }

  function parseSubtitle(rawText, formatHint) {
    if (!rawText) return [];
    if (formatHint === 'vtt' || rawText.trimStart().startsWith('WEBVTT')) {
      return parseWebVTT(rawText);
    }
    return parseTTML(rawText);
  }

  window.NDSParser = {
    parseSubtitle
  };
})();
