// Zero-dependency RFC 5545 iCalendar (.ics) parser & generator for iCloud / Google / CalDAV sync

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
}

function unfoldLines(raw: string): string[] {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(value: string): { date: Date; allDay: boolean } | null {
  const v = value.trim();
  // All-day YYYYMMDD
  if (/^\d{8}$/.test(v)) {
    const y = Number(v.slice(0, 4));
    const m = Number(v.slice(4, 6)) - 1;
    const d = Number(v.slice(6, 8));
    return { date: new Date(Date.UTC(y, m, d, 0, 0, 0)), allDay: true };
  }
  // Date-time YYYYMMDDTHHMMSS(Z)
  const match = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!match) return null;
  const [, yy, mm, dd, hh, mi, ss, z] = match;
  const iso = `${yy}-${mm}-${dd}T${hh}:${mi}:${ss}${z ? 'Z' : ''}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { date, allDay: false };
}

export function parseIcsCalendar(raw: string): ParsedIcsEvent[] {
  const lines = unfoldLines(raw);
  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let current: Partial<ParsedIcsEvent> & { uid?: string } = {};

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent && current.startAt && current.title) {
        const endAt =
          current.endAt && current.endAt.getTime() >= current.startAt.getTime()
            ? current.endAt
            : new Date(current.startAt.getTime() + (current.allDay ? 86400000 : 3600000));
        events.push({
          uid: current.uid || `${current.title}-${current.startAt.toISOString()}`,
          title: current.title,
          description: current.description ?? null,
          location: current.location ?? null,
          startAt: current.startAt,
          endAt,
          allDay: Boolean(current.allDay),
        });
      }
      inEvent = false;
      current = {};
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const rawKey = line.slice(0, colonIdx).toUpperCase();
    const key = rawKey.split(';')[0];
    const value = line.slice(colonIdx + 1);

    if (key === 'UID') current.uid = value.trim();
    else if (key === 'SUMMARY') current.title = unescapeIcsText(value);
    else if (key === 'DESCRIPTION') current.description = unescapeIcsText(value);
    else if (key === 'LOCATION') current.location = unescapeIcsText(value);
    else if (key === 'DTSTART') {
      const parsed = parseIcsDate(value);
      if (parsed) {
        current.startAt = parsed.date;
        if (parsed.allDay || rawKey.includes('VALUE=DATE')) current.allDay = true;
      }
    } else if (key === 'DTEND') {
      const parsed = parseIcsDate(value);
      if (parsed) current.endAt = parsed.date;
    }
  }

  return events;
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function toIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcsExport(
  events: Array<{
    id: string;
    title: string;
    description: string | null;
    location: string | null;
    startAt: Date;
    endAt: Date;
    allDay: boolean;
    latitude?: number | null;
    longitude?: number | null;
  }>
): string {
  const out = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SuperOffice//Calendar//CS',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:SuperOffice Kalendář',
  ];

  for (const ev of events) {
    out.push('BEGIN:VEVENT');
    out.push(`UID:${ev.id}@superoffice`);
    out.push(`DTSTAMP:${toIcsUtc(new Date())}`);
    if (ev.allDay) {
      const s = ev.startAt.toISOString().slice(0, 10).replace(/-/g, '');
      const e = ev.endAt.toISOString().slice(0, 10).replace(/-/g, '');
      out.push(`DTSTART;VALUE=DATE:${s}`);
      out.push(`DTEND;VALUE=DATE:${e}`);
    } else {
      out.push(`DTSTART:${toIcsUtc(ev.startAt)}`);
      out.push(`DTEND:${toIcsUtc(ev.endAt)}`);
    }
    out.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    const hasCoords = typeof ev.latitude === 'number' && typeof ev.longitude === 'number';
    const descParts: string[] = [];
    if (ev.description) descParts.push(ev.description);
    if (hasCoords) {
      const lat = ev.latitude!.toFixed(6);
      const lng = ev.longitude!.toFixed(6);
      out.push(`GEO:${lat};${lng}`);
      descParts.push(
        `Souřadnice: ${lat}, ${lng}\nOpenStreetMap: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}\nNavigace (Google): https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}\nNavigace (Waze): https://waze.com/ul?ll=${lat},${lng}&navigate=yes`
      );
    } else if (ev.location) {
      const q = encodeURIComponent(ev.location);
      descParts.push(
        `Navigace (Google): https://www.google.com/maps/dir/?api=1&destination=${q}\nOpenStreetMap: https://www.openstreetmap.org/search?query=${q}`
      );
    }
    if (descParts.length > 0) out.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`);
    if (ev.location) out.push(`LOCATION:${escapeIcsText(ev.location)}`);
    out.push('END:VEVENT');
  }

  out.push('END:VCALENDAR');
  return out.join('\r\n') + '\r\n';
}

export async function fetchCalDavOrIcs(opts: {
  url: string;
  provider: 'icloud' | 'google' | 'caldav' | 'ics';
  username?: string | null;
  password?: string | null;
}): Promise<ParsedIcsEvent[]> {
  const headers: Record<string, string> = {};
  if (opts.username && opts.password) {
    headers.Authorization = `Basic ${Buffer.from(`${opts.username}:${opts.password}`).toString('base64')}`;
  }

  // First try direct ICS GET (works for Google secret .ics, public feeds, Nextcloud ?export, etc.)
  if (opts.provider === 'ics' || opts.provider === 'google' || /\.ics(\?|$)/i.test(opts.url)) {
    const res = await fetch(opts.url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const body = await res.text();
    if (!body.includes('BEGIN:VCALENDAR')) {
      throw new Error('URL nevrátilo platný kalendář ve formátu iCal (.ics).');
    }
    return parseIcsCalendar(body);
  }

  // CalDAV / iCloud REPORT query (RFC 4791)
  const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT"/>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`;

  const reportRes = await fetch(opts.url, {
    method: 'REPORT',
    headers: {
      ...headers,
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    },
    body: reportBody,
  });

  if (!reportRes.ok) {
    // Fallback to plain GET if server expects GET
    const getRes = await fetch(opts.url, { headers });
    if (!getRes.ok) {
      throw new Error(`CalDAV HTTP ${reportRes.status}: zkontroluj URL, uživatelské jméno a aplikační heslo.`);
    }
    return parseIcsCalendar(await getRes.text());
  }

  const xml = await reportRes.text();
  const blocks = [...xml.matchAll(/<[^>]*calendar-data[^>]*>([\s\S]*?)<\/[^>]*calendar-data>/gi)];
  const parsedEvents: ParsedIcsEvent[] = [];
  for (const b of blocks) {
    const unescaped = b[1]
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"');
    parsedEvents.push(...parseIcsCalendar(unescaped));
  }
  return parsedEvents;
}
