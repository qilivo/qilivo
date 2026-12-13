const file = (name, text, type = 'text/plain') => ({ name, text, type });
const lines = (text) => text.replace(/\r\n|\r/g, '\n').split('\n');
const unfolded = (text) => lines(text.replace(/\r?\n[ \t]/g, ''));
const prop = (line) => (line.split(':', 1)[0].split(';', 1)[0].split('.').pop() || '').toUpperCase();
const crlf = (rows) => rows.join('\r\n') + '\r\n';

function sanitizeHar(text) {
  const log = JSON.parse(text).log;
  if (!Array.isArray(log?.entries)) throw new Error('Choose a HAR with log.entries.');
  if (log.entries.length > 20000) throw new Error('Use at most 20,000 HTTP entries.');
  const number = (x) => (Number.isFinite(x) ? x : -1);
  const entries = log.entries.map((e) => {
    const q = e.request || {},
      s = e.response || {};
    let origin;
    try {
      const u = new URL(q.url);
      origin = /^https?:$/.test(u.protocol) ? u.origin : 'https://redacted.invalid';
    } catch {
      origin = 'https://redacted.invalid';
    }
    const sizes = { headersSize: -1, bodySize: -1 };
    return {
      startedDateTime: '1970-01-01T00:00:00.000Z',
      time: number(e.time),
      request: {
        method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(q.method)
          ? q.method
          : 'OTHER',
        url: origin + '/',
        httpVersion: '',
        cookies: [],
        headers: [],
        queryString: [],
        ...sizes,
      },
      response: {
        status: Number.isInteger(s.status) ? s.status : 0,
        statusText: '',
        httpVersion: '',
        cookies: [],
        headers: [],
        content: { size: number(s.content?.size), mimeType: 'application/octet-stream' },
        redirectURL: '',
        ...sizes,
      },
      cache: {},
      timings: Object.fromEntries(
        ['blocked', 'dns', 'connect', 'ssl', 'send', 'wait', 'receive'].map((k) => [
          k,
          number(e.timings?.[k]),
        ]),
      ),
    };
  });
  return {
    summary: entries.length + ' entries retained. Review host names and timing information before sharing.',
    files: [
      file(
        'sanitized.har',
        JSON.stringify(
          { log: { version: '1.2', creator: { name: 'Qilivo', version: '1' }, entries } },
          null,
          2,
        ),
        'application/json',
      ),
    ],
  };
}
function cleanMail(text, names) {
  const match = /\r?\n\r?\n/.exec(text);
  if (!match) throw new Error('Provide a complete EML message with a blank line before its body.');
  const remove = new Set(
    names
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((x) => x.toLowerCase()),
  );
  const blocks = [];
  for (const line of lines(text.slice(0, match.index))) {
    if (/^[ \t]/.test(line) && blocks.length) blocks.at(-1).push(line);
    else if (/^[\w!#$%&'*+.^|\x60~-]+:/.test(line)) blocks.push([line]);
    else throw new Error('Invalid email header.');
  }
  const keys = blocks.map((b) => b[0].split(':', 1)[0]),
    remaining = blocks.filter((_, i) => !remove.has(keys[i].toLowerCase()));
  return {
    summary:
      blocks.length -
      remaining.length +
      ' headers removed. Original headers: ' +
      [...new Set(keys)].join(', ') +
      '. The message body and attachments are preserved.',
    files: [
      file(
        'cleaned.eml',
        remaining.map((b) => b.join('\r\n')).join('\r\n') +
          '\r\n\r\n' +
          // Email lines end with CR LF. A text box hands the body over with bare LF,
          // so restore the line ends to match the headers written above.
          text.slice(match.index + match[0].length).replace(/\r\n|\r|\n/g, '\r\n'),
        'message/rfc822',
      ),
    ],
  };
}
function busyCalendar(text) {
  const all = unfolded(text);
  if (!all.includes('BEGIN:VCALENDAR')) throw new Error('Choose an iCalendar (.ics) file.');
  const calendar = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Qilivo//Busy Calendar//EN'];
  const ids = new Map(),
    stack = [];
  let event = [],
    timeZone = [],
    count = 0;
  const allowedEvent = new Set([
    'DTSTART',
    'DTEND',
    'DURATION',
    'RRULE',
    'RDATE',
    'EXDATE',
    'RECURRENCE-ID',
    'STATUS',
    'TRANSP',
  ]);
  const safeValue = (line) => {
    const sep = line.indexOf(':');
    if (sep < 0) return '';
    const header = line.slice(0, sep).split(';');
    return (
      [
        header[0],
        ...header
          .slice(1)
          .filter((p) => /^(?:TZID=[\w+\-/]+|VALUE=(?:DATE|DATE-TIME|PERIOD)|RANGE=THISANDFUTURE)$/i.test(p)),
      ].join(';') + line.slice(sep)
    );
  };
  for (const line of all) {
    if (line.startsWith('BEGIN:')) {
      stack.push(line.slice(6));
      if (stack.at(-1) === 'VEVENT') event = [];
      if (stack.at(-1) === 'VTIMEZONE') timeZone = ['BEGIN:VTIMEZONE'];
      else if (stack.includes('VTIMEZONE') && ['DAYLIGHT', 'STANDARD'].includes(stack.at(-1)))
        timeZone.push(line);
      continue;
    }
    if (line.startsWith('END:')) {
      const ending = line.slice(4);
      if (stack.pop() !== ending) throw new Error('Unbalanced iCalendar components.');
      if (ending === 'VEVENT') {
        const status = event.find((l) => prop(l) === 'STATUS'),
          trans = event.find((l) => prop(l) === 'TRANSP');
        const override = event.some((l) => prop(l) === 'RECURRENCE-ID');
        if ((status === 'STATUS:CANCELLED' || trans === 'TRANSP:TRANSPARENT') && !override) continue;
        if (!event.some((l) => prop(l) === 'DTSTART')) continue;
        const uid = event.find((l) => prop(l) === 'UID') ?? crypto.randomUUID();
        if (!ids.has(uid)) ids.set(uid, crypto.randomUUID() + '@qilivo.local');
        calendar.push(
          'BEGIN:VEVENT',
          'UID:' + ids.get(uid),
          'DTSTAMP:19700101T000000Z',
          ...event.filter((l) => allowedEvent.has(prop(l))).map(safeValue),
          'SUMMARY:Busy',
          'END:VEVENT',
        );
        count++;
      } else if (ending === 'VTIMEZONE') {
        calendar.push(...timeZone, 'END:VTIMEZONE');
      } else if (stack.includes('VTIMEZONE') && ['DAYLIGHT', 'STANDARD'].includes(ending))
        timeZone.push(line);
      continue;
    }
    if (stack.at(-1) === 'VEVENT') event.push(line);
    else if (
      stack.includes('VTIMEZONE') &&
      ['TZID', 'DTSTART', 'TZOFFSETFROM', 'TZOFFSETTO', 'RRULE', 'RDATE'].includes(prop(line))
    )
      timeZone.push(safeValue(line));
  }
  if (stack.length) throw new Error('Incomplete calendar.');
  calendar.push('END:VCALENDAR');
  return {
    summary: count + ' busy event records exported. Recurrences retain their scheduling rules.',
    files: [file('busy.ics', crlf(calendar), 'text/calendar')],
  };
}
function contacts(text, keepList) {
  const keep = new Set(
    keepList
      .toUpperCase()
      .split(/[\s,]+/)
      .filter(Boolean),
  );
  const cards = [],
    result = [];
  let current = null;
  for (const line of unfolded(text)) {
    if (line.toUpperCase() === 'BEGIN:VCARD') {
      if (current) throw new Error('Overlapping contacts.');
      current = [];
    } else if (line.toUpperCase() === 'END:VCARD') {
      if (!current) throw new Error('Unmatched end of contact.');
      cards.push(current);
      current = null;
    } else if (current && line) current.push(line);
  }
  if (current || !cards.length) throw new Error('Choose a complete vCard file.');
  for (const card of cards) {
    const kept = card.filter((l) => keep.has(prop(l)) && !['BEGIN', 'END', 'VERSION'].includes(prop(l)));
    result.push('BEGIN:VCARD', card.find((l) => prop(l) === 'VERSION') || 'VERSION:4.0');
    if (!kept.some((l) => prop(l) === 'FN')) result.push('FN:Contact');
    result.push(...kept, 'END:VCARD');
  }
  return {
    summary: cards.length + ' contacts exported. A generic name is used if FN is omitted.',
    files: [file('contacts.vcf', crlf(result), 'text/vcard')],
  };
}
function sanitizeGeo(text, v) {
  const root = JSON.parse(text),
    digits = Number(v.count);
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) throw new Error('Use 0 to 6 decimal places.');
  const excluded = new Set(
    (v.exclude || '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean),
  );
  const scale = 10 ** digits;
  let positions = 0,
    removed = 0;
  const depth = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };
  function coordinates(c, d) {
    if (!Array.isArray(c)) throw new Error('Invalid coordinate array.');
    if (d) return c.map((x) => coordinates(x, d - 1));
    if (c.length < 2 || c.some((n) => typeof n !== 'number' || !Number.isFinite(n)))
      throw new Error('Invalid point.');
    positions++;
    return c.slice(0, 2).map((n) => Math.round(n * scale) / scale);
  }
  function geometry(g) {
    if (g === null) return null;
    if (g.type === 'GeometryCollection') return { type: g.type, geometries: g.geometries.map(geometry) };
    if (!Object.hasOwn(depth, g.type)) throw new Error('Unsupported GeoJSON geometry.');
    return { type: g.type, coordinates: coordinates(g.coordinates, depth[g.type]) };
  }
  const strip = v.mode === 'remove';
  function feature(f, i) {
    if (f.type !== 'Feature') throw new Error('Expected GeoJSON features.');
    if (excluded.has(String(f.id ?? i + 1))) {
      removed++;
      return null;
    }
    return {
      type: 'Feature',
      geometry: strip ? null : geometry(f.geometry),
      properties: v.properties ? (f.properties ?? {}) : {},
    };
  }
  let out;
  if (root.type === 'FeatureCollection')
    out = { type: root.type, features: root.features.map(feature).filter(Boolean) };
  else if (root.type === 'Feature')
    out = { type: 'FeatureCollection', features: [feature(root, 0)].filter(Boolean) };
  else {
    const g = geometry(root);
    out = strip ? { type: 'Feature', geometry: null, properties: {} } : g;
  }
  const summary = strip ? 'All geometry removed.' : positions + ' coordinate pairs rounded.';
  return {
    summary: summary + ' ' + removed + ' features excluded. Bounds and elevations are omitted.',
    files: [file('reduced.geojson', JSON.stringify(out, null, 2), 'application/geo+json')],
  };
}
function trimTrack(text, v) {
  if (/<!DOCTYPE/i.test(text)) throw new Error('GPX with custom entities is unsupported.');
  const doc = new DOMParser().parseFromString(text, 'application/xml'),
    root = doc.documentElement;
  if (root.localName !== 'gpx' || doc.querySelector('parsererror')) throw new Error('Choose valid GPX XML.');
  const radius = Number(v.count);
  if (!Number.isFinite(radius) || radius < 1 || radius > 100000)
    throw new Error('Use a radius from 1 to 100,000 metres.');
  const point = (el) => {
    const lat = el.getAttribute('lat'),
      lon = el.getAttribute('lon');
    if (!lat?.trim() || !lon?.trim() || !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180))
      throw new Error('Invalid track coordinate.');
    return [Number(lat), Number(lon)];
  };
  const segs = Array.from(root.getElementsByTagNameNS('*', 'trkseg'), (s) =>
      Array.from(s.children)
        .filter((e) => e.localName === 'trkpt')
        .map(point),
    ),
    all = segs.flat();
  if (!all.length) throw new Error('No track points found.');
  const zones = (v.zones || '').trim()
    ? v.zones
        .trim()
        .split(/\r?\n/)
        .map((l) => {
          const parts = l.split(',');
          if (
            parts.length !== 2 ||
            parts.some((s) => !s.trim()) ||
            !(Math.abs(+parts[0]) <= 90 && Math.abs(+parts[1]) <= 180)
          )
            throw new Error('Use latitude,longitude for each zone.');
          return parts.map(Number);
        })
    : [all[0], all.at(-1)];
  const rad = (x) => (x * Math.PI) / 180;
  const near = ([la, lo]) =>
    zones.some(([a, b]) => {
      const h =
        Math.sin(rad(la - a) / 2) ** 2 +
        Math.cos(rad(la)) * Math.cos(rad(a)) * Math.sin(rad(lo - b) / 2) ** 2;
      return 12742000 * Math.asin(Math.sqrt(Math.min(1, h))) <= radius;
    });
  let removed = 0;
  const result = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Qilivo" xmlns="http://www.topografix.com/GPX/1/1"><trk>',
  ];
  for (const seg of segs) {
    let open = false;
    for (const p of seg) {
      if (near(p)) {
        removed++;
        if (open) result.push('</trkseg>');
        open = false;
        continue;
      }
      if (!open) result.push('<trkseg>');
      open = true;
      result.push('<trkpt lat="' + p[0] + '" lon="' + p[1] + '"/>');
    }
    if (open) result.push('</trkseg>');
  }
  result.push('</trk></gpx>');
  return {
    summary:
      removed + ' of ' + all.length + ' track points removed. The copy contains track coordinates only.',
    files: [file('trimmed.gpx', result.join('\n'), 'application/gpx+xml')],
  };
}
export function privacyOperation(rank, v) {
  if (!v.input || v.input.length > 5_000_000) throw new Error('Provide up to 5 million characters.');
  switch (rank) {
    case 106:
      return sanitizeHar(v.input);
    case 167:
      return cleanMail(v.input, v.columns);
    case 168:
      return busyCalendar(v.input);
    case 169:
      return contacts(v.input, v.columns);
    case 170:
      return sanitizeGeo(v.input, v);
    case 171:
      return trimTrack(v.input, v);
    default:
      throw new Error('Unknown operation.');
  }
}
