import { parseIcsCalendar, type ParsedIcsEvent } from './ics.js';

export interface GoogleAuthSecret {
  type: 'google_oauth';
  calendarId?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
}

export interface DiscoveredCalendar {
  url: string;
  name: string;
}

export interface CalDavDiscoveryResult {
  calendars: DiscoveredCalendar[];
  shardUrl: string;
}

export function parseGoogleSecret(raw: string | null): GoogleAuthSecret | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleAuthSecret>;
    if (parsed && typeof parsed === 'object') {
      return {
        type: 'google_oauth',
        calendarId: parsed.calendarId || 'primary',
        accessToken: parsed.accessToken || undefined,
        refreshToken: parsed.refreshToken || undefined,
        clientId: parsed.clientId || undefined,
        clientSecret: parsed.clientSecret || undefined,
      };
    }
  } catch {
    return {
      type: 'google_oauth',
      calendarId: 'primary',
      accessToken: raw,
    };
  }
  return null;
}

async function refreshGoogleAccessToken(secret: GoogleAuthSecret): Promise<string> {
  if (secret.refreshToken && secret.clientId && secret.clientSecret) {
    const body = new URLSearchParams({
      client_id: secret.clientId,
      client_secret: secret.clientSecret,
      refresh_token: secret.refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Google OAuth2 refresh selhal (HTTP ${res.status}): ${errText.slice(0, 180)}`);
    }
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) throw new Error('Google OAuth2 nevrátil access_token.');
    return json.access_token;
  }
  if (secret.accessToken) return secret.accessToken;
  throw new Error('Chybí Google OAuth2 Access Token (nebo Refresh Token + Client ID + Client Secret).');
}

export async function fetchGoogleCalendarApiEvents(opts: {
  calendarId?: string;
  secret: GoogleAuthSecret;
}): Promise<ParsedIcsEvent[]> {
  const token = await refreshGoogleAccessToken(opts.secret);
  const calendarId = opts.calendarId || opts.secret.calendarId || 'primary';
  const timeMin = new Date(Date.now() - 90 * 86400000).toISOString();
  const timeMax = new Date(Date.now() + 365 * 86400000).toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?singleEvents=true&maxResults=250&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Calendar API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id?: string;
      status?: string;
      summary?: string;
      description?: string;
      location?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  const out: ParsedIcsEvent[] = [];
  for (const item of data.items ?? []) {
    if (item.status === 'cancelled') continue;
    const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
    const startRaw = item.start?.dateTime ?? item.start?.date;
    if (!startRaw) continue;
    const startAt = new Date(isAllDay ? `${startRaw}T00:00:00.000Z` : startRaw);
    if (Number.isNaN(startAt.getTime())) continue;

    const endRaw = item.end?.dateTime ?? item.end?.date;
    let endAt = endRaw ? new Date(isAllDay ? `${endRaw}T00:00:00.000Z` : endRaw) : new Date(startAt.getTime() + 3600000);
    if (Number.isNaN(endAt.getTime()) || endAt.getTime() < startAt.getTime()) {
      endAt = new Date(startAt.getTime() + (isAllDay ? 86400000 : 3600000));
    }

    out.push({
      uid: item.id || `${item.summary ?? 'event'}-${startAt.toISOString()}`,
      title: item.summary?.trim() || '(Bez názvu)',
      description: item.description ?? null,
      location: item.location ?? null,
      startAt,
      endAt,
      allDay: isAllDay,
    });
  }
  return out;
}

function resolveHref(baseUrl: string, href: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractXmlTag(xml: string, localName: string): string | null {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localName}>`, 'i');
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1].trim()) : null;
}

/**
 * CalDAV-compliant HTTP fetch that preserves Authorization header across
 * cross-origin shard redirects (required for Apple iCloud: caldav.icloud.com -> pXX-caldav.icloud.com).
 */
async function caldavRequest(
  initialUrl: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  maxRedirects = 5
): Promise<{ res: Response; finalUrl: string }> {
  let url = initialUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    const res = await fetch(url, {
      method: init.method,
      headers: {
        'User-Agent': 'SuperOffice-CalDAV/1.0',
        Accept: 'application/xml, text/xml, */*;q=0.8',
        ...init.headers,
      },
      body: init.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) return { res, finalUrl: url };
      url = resolveHref(url, loc);
      continue;
    }
    return { res, finalUrl: url };
  }
  throw new Error('Příliš mnoho přesměrování při komunikaci s CalDAV serverem.');
}

function toCalDavUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function normalizeCalDavStartUrl(rawUrl: string): string {
  const u = new URL(rawUrl.trim());
  // For Apple iCloud root, use standard base URL
  if (u.hostname.toLowerCase() === 'caldav.icloud.com' && (u.pathname === '/' || !u.pathname)) {
    return 'https://caldav.icloud.com/';
  }
  return u.toString();
}

export async function discoverCalDavCollections(
  rawBaseUrl: string,
  headers: Record<string, string>
): Promise<CalDavDiscoveryResult> {
  const baseUrl = normalizeCalDavStartUrl(rawBaseUrl);

  // RFC 6764: Try current-user-principal on baseUrl first, fallback to /.well-known/caldav
  const principalBody = `<?xml version="1.0" encoding="utf-8" ?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:current-user-principal/>
  </d:prop>
</d:propfind>`;

  const candidates = [baseUrl];
  try {
    const u = new URL(baseUrl);
    const wellKnown = `${u.origin}/.well-known/caldav`;
    if (wellKnown !== baseUrl) candidates.push(wellKnown);
  } catch {
    // ignore
  }

  let principalUrl: string | null = null;
  let shardUrl = baseUrl;
  let lastStatus = 0;

  for (const candidate of candidates) {
    const { res, finalUrl } = await caldavRequest(candidate, {
      method: 'PROPFIND',
      headers: { ...headers, Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
      body: principalBody,
    });
    lastStatus = res.status;
    shardUrl = finalUrl;

    if (res.status === 401) {
      throw new Error(
        'CalDAV HTTP 401 (Neautorizováno): U iCloudu MUSÍŠ použít své Apple ID (e-mail) a speciální „Heslo pro aplikace“ z account.apple.com (ne běžné heslo k Apple ID).'
      );
    }
    if (res.status === 207 || res.ok) {
      const xml = await res.text();
      const principalBlock = extractXmlTag(xml, 'current-user-principal');
      const principalHref = principalBlock ? extractXmlTag(principalBlock, 'href') : null;
      if (principalHref) {
        principalUrl = resolveHref(finalUrl, principalHref);
        break;
      }
      // If server returned a direct calendar collection response without principal
      if (/<(?:[a-zA-Z0-9_-]+:)?calendar(?:\s|\/|>)/i.test(xml)) {
        return {
          calendars: [{ url: finalUrl, name: extractXmlTag(xml, 'displayname') || 'Kalendář' }],
          shardUrl: finalUrl,
        };
      }
    }
  }

  if (!principalUrl) {
    throw new Error(
      `CalDAV server nevrátil current-user-principal (poslední HTTP ${lastStatus}). Zkontroluj URL serveru a přihlašovací údaje.`
    );
  }

  // Step 2: RFC 4791 PROPFIND calendar-home-set on principalUrl
  const homeBody = `<?xml version="1.0" encoding="utf-8" ?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <c:calendar-home-set/>
  </d:prop>
</d:propfind>`;
  const { res: hRes, finalUrl: hFinalUrl } = await caldavRequest(principalUrl, {
    method: 'PROPFIND',
    headers: { ...headers, Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
    body: homeBody,
  });
  shardUrl = hFinalUrl;

  if (hRes.status === 401) {
    throw new Error('CalDAV HTTP 401 při načítání calendar-home-set. Zkontroluj aplikační heslo.');
  }
  if (!hRes.ok && hRes.status !== 207) {
    throw new Error(`CalDAV HTTP ${hRes.status} při načítání calendar-home-set.`);
  }

  const hXml = await hRes.text();
  const homeBlock = extractXmlTag(hXml, 'calendar-home-set');
  const homeHref = homeBlock ? extractXmlTag(homeBlock, 'href') : null;
  if (!homeHref) {
    throw new Error('CalDAV server nevrátil calendar-home-set.');
  }
  const homeUrl = resolveHref(hFinalUrl, homeHref);

  // Step 3: PROPFIND child collections & filter to VEVENT calendars only (skip Reminders/VTODO, inbox, outbox)
  const listBody = `<?xml version="1.0" encoding="utf-8" ?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:resourcetype/>
    <d:displayname/>
    <c:supported-calendar-component-set/>
  </d:prop>
</d:propfind>`;
  const { res: lRes, finalUrl: lFinalUrl } = await caldavRequest(homeUrl, {
    method: 'PROPFIND',
    headers: { ...headers, Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: listBody,
  });
  shardUrl = lFinalUrl;
  if (!lRes.ok && lRes.status !== 207) {
    throw new Error(`CalDAV HTTP ${lRes.status} při načítání seznamu kalendářů.`);
  }

  const lXml = await lRes.text();
  const responses = [
    ...lXml.matchAll(/<(?:[a-zA-Z0-9_-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?response>/gi),
  ];

  const calendars: DiscoveredCalendar[] = [];
  for (const r of responses) {
    const chunk = r[1];
    // Must be a calendar resource type (not schedule-inbox/outbox or plain collection)
    const resType = extractXmlTag(chunk, 'resourcetype') ?? '';
    if (!/<(?:[a-zA-Z0-9_-]+:)?calendar(?:\s|\/|>)/i.test(resType)) continue;
    if (/schedule-(?:inbox|outbox)/i.test(resType)) continue;

    // Must support VEVENT (skip iCloud Reminders which only support VTODO)
    const compSet = extractXmlTag(chunk, 'supported-calendar-component-set') ?? '';
    if (compSet && !/VEVENT/i.test(compSet)) continue;

    const href = extractXmlTag(chunk, 'href');
    if (!href) continue;
    const colUrl = resolveHref(lFinalUrl, href);
    const displayName = extractXmlTag(chunk, 'displayname') || href;
    calendars.push({ url: colUrl, name: displayName });
  }

  return { calendars, shardUrl };
}

export async function fetchCalDavApiEvents(opts: {
  url: string;
  username?: string | null;
  password?: string | null;
}): Promise<{ events: ParsedIcsEvent[]; calendars: DiscoveredCalendar[]; shardUrl: string }> {
  const headers: Record<string, string> = {};
  if (opts.username && opts.password) {
    headers.Authorization = `Basic ${Buffer.from(`${opts.username}:${opts.password}`).toString('base64')}`;
  }

  const discovery = await discoverCalDavCollections(opts.url, headers);
  const startRange = toCalDavUtc(new Date(Date.now() - 90 * 86400000));
  const endRange = toCalDavUtc(new Date(Date.now() + 365 * 86400000));

  const reportBody = `<?xml version="1.0" encoding="utf-8" ?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${startRange}" end="${endRange}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;

  const all: ParsedIcsEvent[] = [];
  for (const col of discovery.calendars) {
    const { res } = await caldavRequest(col.url, {
      method: 'REPORT',
      headers: {
        ...headers,
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: reportBody,
    });
    if (!res.ok && res.status !== 207) continue;
    const xml = await res.text();
    const blocks = [...xml.matchAll(/<[^>]*calendar-data[^>]*>([\s\S]*?)<\/[^>]*calendar-data>/gi)];
    for (const b of blocks) {
      const unescaped = decodeXmlEntities(b[1]);
      all.push(...parseIcsCalendar(unescaped));
    }
  }
  return { events: all, calendars: discovery.calendars, shardUrl: discovery.shardUrl };
}

export async function syncCalendarSourceViaApi(opts: {
  provider: 'icloud' | 'google' | 'caldav' | 'ics';
  url: string;
  username?: string | null;
  secretRaw?: string | null;
}): Promise<{ events: ParsedIcsEvent[]; calendars?: string[] }> {
  if (opts.provider === 'google') {
    const secret = parseGoogleSecret(opts.secretRaw ?? null);
    if (!secret) {
      throw new Error('Google Calendar API vyžaduje OAuth2 Access Token (nebo Refresh Token + Client ID + Client Secret).');
    }
    const match = opts.url.match(/\/calendars\/([^/?#]+)\/events/i);
    const calendarId = match ? decodeURIComponent(match[1]) : secret.calendarId || 'primary';
    const events = await fetchGoogleCalendarApiEvents({ calendarId, secret });
    return { events, calendars: [calendarId] };
  }

  const res = await fetchCalDavApiEvents({
    url: opts.url,
    username: opts.username,
    password: opts.secretRaw,
  });
  return { events: res.events, calendars: res.calendars.map((c) => c.name) };
}
