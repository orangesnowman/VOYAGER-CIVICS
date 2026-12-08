import { getAccessToken, googleSignIn } from './firebaseAuth';

export interface CalendarBusyInterval {
  start: string; // ISO 8601
  end: string;   // ISO 8601
}

export interface FreeBusyFetchResult {
  connected: boolean;
  verified: boolean;
  busyIntervals: CalendarBusyInterval[];
  syncedAt?: string;
  error?: string;
}

export interface WeeklyAvailabilityWindow {
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ... 6 = Sat
  enabled: boolean;
  startTime: string; // "HH:MM" 24-hour in teacher's timeZone
  endTime: string;   // "HH:MM" 24-hour in teacher's timeZone
}

export interface ProposedSessionSlot {
  id: string;
  dateISO: string;      // YYYY-MM-DD
  startTime: string;    // HH:MM (24h)
  endTime: string;      // HH:MM (24h)
  startISO: string;     // Full ISO timestamp
  endISO: string;       // Full ISO timestamp
  timeZone: string;
  availabilityStatus:
    | 'available_verified'
    | 'available_pending_teacher'
    | 'conflict_calendar'
    | 'conflict_teacher_hours'
    | 'conflict_existing_booking';
  conflictReason?: string;
}

export interface AvailabilityEvaluationResult {
  verifiedViaGoogleCalendar: boolean;
  teacherConfirmationRequired: boolean;
  sessions: ProposedSessionSlot[];
  hasConflicts: boolean;
  conflictsSummary: string[];
  suggestedAlternatives: ProposedSessionSlot[];
  checkedAt: string;
}

export interface CalendarEventCreationResult {
  success: boolean;
  syncedToGoogleCalendar: boolean;
  eventId?: string;
  htmlLink?: string;
  reason?: string;
}

export interface GoogleCalendarEventItem {
  id: string;
  calendarId: string;
  summary: string;
  description?: string;
  location?: string;
  startISO: string;
  endISO: string;
  dateKey: string;    // YYYY-MM-DD
  endDateKey: string; // inclusive YYYY-MM-DD
  isAllDay: boolean;
  startTimeLabel?: string; // HH:MM (24h local)
  endTimeLabel?: string;   // HH:MM (24h local)
  timeZone?: string;
  htmlLink?: string;
  status?: string;
  hangoutLink?: string;
}

export interface FetchGoogleCalendarEventsResult {
  connected: boolean;
  unauthorized: boolean;
  events: GoogleCalendarEventItem[];
  syncedAt?: string;
  error?: string;
}

export interface GoogleCalendarListEntry {
  id: string;
  summary: string;
  description?: string;
  primary?: boolean;
  accessRole: 'freeBusyReader' | 'reader' | 'writer' | 'owner' | string;
  timeZone?: string;
  backgroundColor?: string;
}

export interface FetchGoogleCalendarsResult {
  connected: boolean;
  unauthorized: boolean;
  calendars: GoogleCalendarListEntry[];
  error?: string;
}

export interface GoogleCalendarMutationResult {
  success: boolean;
  unauthorized?: boolean;
  event?: GoogleCalendarEventItem;
  error?: string;
}

function toLocalDateKey(d: Date): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

function toLocalTimeHHMM(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function subtractOneDayFromDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() - 1);
  return toLocalDateKey(dt);
}

function addOneDayToDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + 1);
  return toLocalDateKey(dt);
}

function normalizeGoogleCalendarEvent(raw: any, calendarId: string): GoogleCalendarEventItem | null {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  if (raw.status === 'cancelled') return null;

  const isAllDay = Boolean(raw.start?.date && !raw.start?.dateTime);
  let dateKey = '';
  let endDateKey = '';
  let startISO = '';
  let endISO = '';
  let startTimeLabel: string | undefined;
  let endTimeLabel: string | undefined;

  if (isAllDay) {
    dateKey = String(raw.start.date);
    startISO = dateKey;
    const rawEndDate = raw.end?.date ? String(raw.end.date) : dateKey;
    endISO = rawEndDate;
    // Google Calendar all-day end.date is exclusive
    const inclusiveEnd = rawEndDate > dateKey ? subtractOneDayFromDateKey(rawEndDate) : dateKey;
    endDateKey = inclusiveEnd >= dateKey ? inclusiveEnd : dateKey;
  } else {
    startISO = String(raw.start?.dateTime || '');
    endISO = String(raw.end?.dateTime || startISO);
    const startDt = new Date(startISO);
    const endDt = new Date(endISO);
    if (isNaN(startDt.getTime())) return null;
    dateKey = toLocalDateKey(startDt);
    startTimeLabel = toLocalTimeHHMM(startDt);
    if (!isNaN(endDt.getTime())) {
      const endsAtMidnight =
        endDt.getTime() > startDt.getTime() &&
        endDt.getHours() === 0 &&
        endDt.getMinutes() === 0 &&
        endDt.getSeconds() === 0;
      endDateKey = toLocalDateKey(endsAtMidnight ? new Date(endDt.getTime() - 1) : endDt);
      endTimeLabel = toLocalTimeHHMM(endDt);
    } else {
      endDateKey = dateKey;
    }
  }

  return {
    id: String(raw.id),
    calendarId,
    summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : '(Untitled event)',
    description: typeof raw.description === 'string' ? raw.description : undefined,
    location: typeof raw.location === 'string' ? raw.location : undefined,
    startISO,
    endISO,
    dateKey,
    endDateKey,
    isAllDay,
    startTimeLabel,
    endTimeLabel,
    timeZone: raw.start?.timeZone || undefined,
    htmlLink: typeof raw.htmlLink === 'string' ? raw.htmlLink : undefined,
    status: typeof raw.status === 'string' ? raw.status : undefined,
    hangoutLink: typeof raw.hangoutLink === 'string' ? raw.hangoutLink : undefined,
  };
}

/**
 * Checks whether an in-memory Google Workspace OAuth access token is currently active.
 */
export async function isGoogleCalendarConnected(): Promise<boolean> {
  const token = await getAccessToken();
  return Boolean(token);
}

/**
 * Initiates interactive Google Sign-In with Calendar scopes (called from an explicit user button click).
 */
export async function connectGoogleCalendarInteractive(): Promise<{
  connected: boolean;
  email?: string | null;
  error?: string;
}> {
  try {
    const result = await googleSignIn();
    if (!result?.accessToken) {
      return { connected: false, error: 'No Google Calendar access token returned.' };
    }
    return { connected: true, email: result.user?.email || null };
  } catch (err: any) {
    return { connected: false, error: err?.message || 'Google sign-in failed.' };
  }
}

/**
 * Retrieves the signed-in user's accessible Google Calendars so Voyager can locate
 * a specific named calendar (e.g. "Voyager Student") by its unique Google Calendar ID.
 */
export async function fetchUserGoogleCalendars(): Promise<FetchGoogleCalendarsResult> {
  const token = await getAccessToken();
  if (!token) {
    return {
      connected: false,
      unauthorized: true,
      calendars: [],
      error: 'Google Calendar is not connected in this session.',
    };
  }

  try {
    const calendars: GoogleCalendarListEntry[] = [];
    let pageToken: string | undefined;
    let guard = 0;

    do {
      const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList');
      url.searchParams.set('minAccessRole', 'reader');
      url.searchParams.set('maxResults', '250');
      if (pageToken) {
        url.searchParams.set('pageToken', pageToken);
      }

      const response = await fetch(url.toString(), {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.status === 401 || response.status === 403) {
        const errText = await response.text().catch(() => '');
        return {
          connected: false,
          unauthorized: true,
          calendars: [],
          error: `Google Calendar list authorization required (${response.status}): ${errText.slice(0, 160)}`,
        };
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        return {
          connected: true,
          unauthorized: false,
          calendars: [],
          error: `Failed to retrieve Google Calendars (${response.status}): ${errText.slice(0, 160)}`,
        };
      }

      const data = await response.json();
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      rawItems.forEach((item: any) => {
        if (!item?.id) return;
        calendars.push({
          id: String(item.id),
          summary: typeof item.summaryOverride === 'string' && item.summaryOverride.trim()
            ? item.summaryOverride.trim()
            : typeof item.summary === 'string' && item.summary.trim()
              ? item.summary.trim()
              : '(Untitled calendar)',
          description: typeof item.description === 'string' ? item.description : undefined,
          primary: Boolean(item.primary),
          accessRole: typeof item.accessRole === 'string' ? item.accessRole : 'reader',
          timeZone: typeof item.timeZone === 'string' ? item.timeZone : undefined,
          backgroundColor: typeof item.backgroundColor === 'string' ? item.backgroundColor : undefined,
        });
      });

      pageToken = typeof data?.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : undefined;
      guard += 1;
    } while (pageToken && guard < 10);

    return {
      connected: true,
      unauthorized: false,
      calendars,
    };
  } catch (err: any) {
    return {
      connected: true,
      unauthorized: false,
      calendars: [],
      error: err?.message || 'Network error retrieving Google Calendars.',
    };
  }
}

/**
 * Fetches events from the specified Google Calendar ID within [timeMinISO, timeMaxISO].
 */
export async function fetchGoogleCalendarEvents(
  timeMinISO: string,
  timeMaxISO: string,
  calendarId: string
): Promise<FetchGoogleCalendarEventsResult> {
  const token = await getAccessToken();
  if (!token) {
    return {
      connected: false,
      unauthorized: true,
      events: [],
      error: 'Google Calendar is not connected in this session.',
    };
  }

  const targetCalendarId = (calendarId || '').trim();
  if (!targetCalendarId) {
    return {
      connected: true,
      unauthorized: false,
      events: [],
      error: 'No target Google Calendar selected.',
    };
  }

  try {
    const events: GoogleCalendarEventItem[] = [];
    let pageToken: string | undefined;
    let guard = 0;

    do {
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events`
      );
      url.searchParams.set('timeMin', timeMinISO);
      url.searchParams.set('timeMax', timeMaxISO);
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('orderBy', 'startTime');
      url.searchParams.set('maxResults', '250');
      if (pageToken) {
        url.searchParams.set('pageToken', pageToken);
      }

      const response = await fetch(url.toString(), {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.status === 401 || response.status === 403) {
        const errText = await response.text().catch(() => '');
        return {
          connected: false,
          unauthorized: true,
          events: [],
          error: `Google Calendar authorization required (${response.status}): ${errText.slice(0, 160)}`,
        };
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        return {
          connected: true,
          unauthorized: false,
          events: [],
          error: `Failed to fetch Google Calendar events (${response.status}): ${errText.slice(0, 160)}`,
        };
      }

      const data = await response.json();
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      rawItems.forEach((item: any) => {
        const normalized = normalizeGoogleCalendarEvent(item, targetCalendarId);
        if (normalized) events.push(normalized);
      });

      pageToken = typeof data?.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : undefined;
      guard += 1;
    } while (pageToken && guard < 10);

    return {
      connected: true,
      unauthorized: false,
      events,
      syncedAt: new Date().toISOString(),
    };
  } catch (err: any) {
    return {
      connected: true,
      unauthorized: false,
      events: [],
      error: err?.message || 'Network error fetching Google Calendar events.',
    };
  }
}

/**
 * Creates a new event in the explicitly selected Google Calendar.
 */
export async function createGoogleCalendarEvent(params: {
  calendarId: string;
  summary: string;
  description?: string;
  location?: string;
  dateKey: string; // YYYY-MM-DD
  isAllDay?: boolean;
  startTime?: string; // HH:MM
  endTime?: string;   // HH:MM
  timeZone?: string;
}): Promise<GoogleCalendarMutationResult> {
  const token = await getAccessToken();
  if (!token) {
    return { success: false, unauthorized: true, error: 'Google Calendar is not connected in this session.' };
  }

  const calendarId = (params.calendarId || '').trim();
  if (!calendarId) {
    return { success: false, error: 'No target Google Calendar selected.' };
  }
  const timeZone = params.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const payload: Record<string, any> = {
    summary: params.summary.trim(),
    reminders: { useDefault: true },
  };
  if (params.description?.trim()) payload.description = params.description.trim();
  if (params.location?.trim()) payload.location = params.location.trim();

  if (params.isAllDay) {
    payload.start = { date: params.dateKey };
    payload.end = { date: addOneDayToDateKey(params.dateKey) };
  } else {
    const startHHMM = params.startTime || '09:00';
    const endHHMM = params.endTime || minutesToTime(timeToMinutes(startHHMM) + 60);
    const startISO = buildIsoFromDateAndTime(params.dateKey, startHHMM);
    const endDateKey =
      timeToMinutes(endHHMM) <= timeToMinutes(startHHMM)
        ? addOneDayToDateKey(params.dateKey)
        : params.dateKey;
    const endISO = buildIsoFromDateAndTime(endDateKey, endHHMM);
    payload.start = { dateTime: startISO, timeZone };
    payload.end = { dateTime: endISO, timeZone };
  }

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    if (res.status === 401 || res.status === 403) {
      return { success: false, unauthorized: true, error: `Google Calendar authorization expired (${res.status}).` };
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { success: false, error: `Failed to create Google Calendar event (${res.status}): ${errText.slice(0, 160)}` };
    }

    const created = await res.json();
    const normalized = normalizeGoogleCalendarEvent(created, calendarId);
    return { success: true, event: normalized || undefined };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach Google Calendar API.' };
  }
}

/**
 * Updates an existing event in the explicitly selected Google Calendar via PATCH.
 * Caller MUST obtain explicit user confirmation in UI before invoking this mutation.
 */
export async function updateGoogleCalendarEvent(params: {
  calendarId: string;
  eventId: string;
  summary: string;
  description?: string;
  location?: string;
  dateKey: string;
  isAllDay?: boolean;
  startTime?: string;
  endTime?: string;
  timeZone?: string;
}): Promise<GoogleCalendarMutationResult> {
  const token = await getAccessToken();
  if (!token) {
    return { success: false, unauthorized: true, error: 'Google Calendar is not connected in this session.' };
  }

  const calendarId = (params.calendarId || '').trim();
  if (!calendarId) {
    return { success: false, error: 'No target Google Calendar selected.' };
  }
  const timeZone = params.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const payload: Record<string, any> = {
    summary: params.summary.trim(),
    description: params.description?.trim() ?? '',
    location: params.location?.trim() ?? '',
  };

  if (params.isAllDay) {
    payload.start = { date: params.dateKey, dateTime: null };
    payload.end = { date: addOneDayToDateKey(params.dateKey), dateTime: null };
  } else {
    const startHHMM = params.startTime || '09:00';
    const endHHMM = params.endTime || minutesToTime(timeToMinutes(startHHMM) + 60);
    const startISO = buildIsoFromDateAndTime(params.dateKey, startHHMM);
    const endDateKey =
      timeToMinutes(endHHMM) <= timeToMinutes(startHHMM)
        ? addOneDayToDateKey(params.dateKey)
        : params.dateKey;
    const endISO = buildIsoFromDateAndTime(endDateKey, endHHMM);
    payload.start = { dateTime: startISO, timeZone, date: null };
    payload.end = { dateTime: endISO, timeZone, date: null };
  }

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(params.eventId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    if (res.status === 401 || res.status === 403) {
      return { success: false, unauthorized: true, error: `Google Calendar authorization expired (${res.status}).` };
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { success: false, error: `Failed to update Google Calendar event (${res.status}): ${errText.slice(0, 160)}` };
    }

    const updated = await res.json();
    const normalized = normalizeGoogleCalendarEvent(updated, calendarId);
    return { success: true, event: normalized || undefined };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach Google Calendar API.' };
  }
}

/**
 * Deletes an event from the explicitly selected Google Calendar.
 * Caller MUST obtain explicit user confirmation in UI before invoking this destructive call.
 */
export async function deleteGoogleCalendarEvent(
  eventId: string,
  calendarId: string
): Promise<GoogleCalendarMutationResult> {
  const token = await getAccessToken();
  if (!token) {
    return { success: false, unauthorized: true, error: 'Google Calendar is not connected in this session.' };
  }

  const targetCalendarId = (calendarId || '').trim();
  if (!targetCalendarId) {
    return { success: false, error: 'No target Google Calendar selected.' };
  }

  try {
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (res.status === 401 || res.status === 403) {
      return { success: false, unauthorized: true, error: `Google Calendar authorization expired (${res.status}).` };
    }
    if (!res.ok && res.status !== 204) {
      const errText = await res.text().catch(() => '');
      return { success: false, error: `Failed to delete Google Calendar event (${res.status}): ${errText.slice(0, 160)}` };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Could not reach Google Calendar API.' };
  }
}

/**
 * Queries Google Calendar FreeBusy API for the signed-in teacher's primary calendar.
 * PRIVACY GUARANTEE: Returns ONLY anonymous { start, end } busy windows — never titles,
 * descriptions, locations, or attendee details from the teacher's private calendar.
 */
export async function fetchTeacherFreeBusy(
  timeMinISO: string,
  timeMaxISO: string,
  calendarId: string = 'primary'
): Promise<FreeBusyFetchResult> {
  const token = await getAccessToken();
  if (!token) {
    return {
      connected: false,
      verified: false,
      busyIntervals: [],
      error: 'Google Calendar is not connected in this session.',
    };
  }

  try {
    const response = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        timeMin: timeMinISO,
        timeMax: timeMaxISO,
        items: [{ id: calendarId }],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        connected: response.status !== 401 && response.status !== 403,
        verified: false,
        busyIntervals: [],
        error: `Google Calendar FreeBusy check failed (${response.status}): ${errText.slice(0, 180)}`,
      };
    }

    const data = await response.json();
    const rawBusy = data?.calendars?.[calendarId]?.busy;
    const busyIntervals: CalendarBusyInterval[] = Array.isArray(rawBusy)
      ? rawBusy
          .filter((b: any) => typeof b?.start === 'string' && typeof b?.end === 'string')
          .map((b: any) => ({ start: b.start, end: b.end }))
      : [];

    return {
      connected: true,
      verified: true,
      busyIntervals,
      syncedAt: new Date().toISOString(),
    };
  } catch (err: any) {
    return {
      connected: false,
      verified: false,
      busyIntervals: [],
      error: err?.message || 'Network error verifying Google Calendar availability.',
    };
  }
}

/**
 * Creates a confirmed private lesson event in Google Calendar.
 * Caller MUST obtain explicit user confirmation in UI before invoking this mutation.
 * Never simulates success if Google Calendar is disconnected or fails.
 */
export async function createPrivateLessonCalendarEvent(params: {
  summary: string;
  description: string;
  startISO: string;
  endISO: string;
  timeZone: string;
  attendeeEmail?: string;
  calendarId?: string;
  preferredCalendarSummary?: string;
}): Promise<CalendarEventCreationResult> {
  const token = await getAccessToken();
  if (!token) {
    return {
      success: false,
      syncedToGoogleCalendar: false,
      reason: 'Google Calendar is not connected. Teacher manual confirmation/calendar entry required.',
    };
  }

  let targetCalendarId = (params.calendarId || '').trim();
  if (!targetCalendarId && params.preferredCalendarSummary) {
    const calRes = await fetchUserGoogleCalendars();
    if (!calRes.connected || calRes.unauthorized) {
      return {
        success: false,
        syncedToGoogleCalendar: false,
        reason: calRes.error || 'Google Calendar authorization required to locate target calendar.',
      };
    }
    const needle = params.preferredCalendarSummary.trim().toLowerCase();
    const matches = calRes.calendars.filter(
      (c) =>
        c.summary.trim().toLowerCase() === needle &&
        (c.accessRole === 'owner' || c.accessRole === 'writer')
    );
    if (matches.length === 0) {
      return {
        success: false,
        syncedToGoogleCalendar: false,
        reason: `Calendar "${params.preferredCalendarSummary}" was not found with write permission. Primary calendar was not modified.`,
      };
    }
    targetCalendarId = matches[0].id;
  }

  if (!targetCalendarId) {
    targetCalendarId = 'primary';
  }

  try {
    const eventPayload: Record<string, any> = {
      summary: params.summary,
      description: params.description,
      start: { dateTime: params.startISO, timeZone: params.timeZone },
      end: { dateTime: params.endISO, timeZone: params.timeZone },
      reminders: { useDefault: true },
    };
    if (params.attendeeEmail && params.attendeeEmail.includes('@')) {
      eventPayload.attendees = [{ email: params.attendeeEmail }];
    }

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCalendarId)}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventPayload),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        success: false,
        syncedToGoogleCalendar: false,
        reason: `Google Calendar event creation failed (${res.status}): ${errText.slice(0, 180)}`,
      };
    }

    const created = await res.json();
    return {
      success: true,
      syncedToGoogleCalendar: true,
      eventId: created?.id,
      htmlLink: created?.htmlLink,
    };
  } catch (err: any) {
    return {
      success: false,
      syncedToGoogleCalendar: false,
      reason: err?.message || 'Could not reach Google Calendar API.',
    };
  }
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

function minutesToTime(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildIsoFromDateAndTime(dateISO: string, hhmm: string): string {
  const [y, mo, d] = dateISO.split('-').map((n) => parseInt(n, 10));
  const [h, mi] = hhmm.split(':').map((n) => parseInt(n, 10));
  const dt = new Date(y, (mo || 1) - 1, d || 1, h || 0, mi || 0, 0, 0);
  return dt.toISOString();
}

function intervalsOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  const a1 = new Date(startA).getTime();
  const a2 = new Date(endA).getTime();
  const b1 = new Date(startB).getTime();
  const b2 = new Date(endB).getTime();
  if (isNaN(a1) || isNaN(a2) || isNaN(b1) || isNaN(b2)) return false;
  return a1 < b2 && b1 < a2;
}

/**
 * Compares proposed lesson sessions against:
 * 1. Teacher's configured "Tiempo" weekly availability windows
 * 2. Existing confirmed Voyager reservations (prevents duplicate bookings)
 * 3. Teacher's verified Google Calendar free/busy intervals (anonymous only)
 * Automatically proposes alternative open slots before the deadline when conflicts occur.
 */
export function evaluateProposedSessionsAvailability(params: {
  proposedSessions: Array<{
    id?: string;
    dateISO: string;
    startTime: string;
    durationMinutes: number;
    timeZone: string;
  }>;
  weeklyAvailability: WeeklyAvailabilityWindow[];
  teacherTimeZone: string;
  existingConfirmedSlots: CalendarBusyInterval[];
  googleCalendarBusyIntervals?: CalendarBusyInterval[];
  googleCalendarVerified: boolean;
  deadlineDateISO?: string;
}): AvailabilityEvaluationResult {
  const {
    proposedSessions,
    weeklyAvailability,
    teacherTimeZone,
    existingConfirmedSlots,
    googleCalendarBusyIntervals = [],
    googleCalendarVerified,
    deadlineDateISO,
  } = params;

  const conflictsSummary: string[] = [];
  const evaluatedSessions: ProposedSessionSlot[] = proposedSessions.map((s, idx) => {
    const startMins = timeToMinutes(s.startTime);
    const endTime = minutesToTime(startMins + s.durationMinutes);
    const startISO = buildIsoFromDateAndTime(s.dateISO, s.startTime);
    const endISO = buildIsoFromDateAndTime(s.dateISO, endTime);
    const [y, mo, d] = s.dateISO.split('-').map((n) => parseInt(n, 10));
    const dayOfWeek = new Date(y, (mo || 1) - 1, d || 1).getDay();

    const dayRule = weeklyAvailability.find((w) => w.dayOfWeek === dayOfWeek);
    let availabilityStatus: ProposedSessionSlot['availabilityStatus'] = googleCalendarVerified
      ? 'available_verified'
      : 'available_pending_teacher';
    let conflictReason: string | undefined;

    if (!dayRule || !dayRule.enabled) {
      availabilityStatus = 'conflict_teacher_hours';
      conflictReason = 'Outside teacher configured availability days';
      conflictsSummary.push(`${s.dateISO} ${s.startTime}: ${conflictReason}`);
    } else {
      const ruleStart = timeToMinutes(dayRule.startTime);
      const ruleEnd = timeToMinutes(dayRule.endTime);
      if (startMins < ruleStart || startMins + s.durationMinutes > ruleEnd) {
        availabilityStatus = 'conflict_teacher_hours';
        conflictReason = `Outside teacher hours (${dayRule.startTime}–${dayRule.endTime} ${teacherTimeZone})`;
        conflictsSummary.push(`${s.dateISO} ${s.startTime}: ${conflictReason}`);
      }
    }

    if (
      availabilityStatus === 'available_verified' ||
      availabilityStatus === 'available_pending_teacher'
    ) {
      const hasBookingConflict = existingConfirmedSlots.some((b) =>
        intervalsOverlap(startISO, endISO, b.start, b.end)
      );
      if (hasBookingConflict) {
        availabilityStatus = 'conflict_existing_booking';
        conflictReason = 'Already reserved on Voyager schedule';
        conflictsSummary.push(`${s.dateISO} ${s.startTime}: ${conflictReason}`);
      }
    }

    if (
      (availabilityStatus === 'available_verified' ||
        availabilityStatus === 'available_pending_teacher') &&
      googleCalendarVerified
    ) {
      const hasCalendarConflict = googleCalendarBusyIntervals.some((b) =>
        intervalsOverlap(startISO, endISO, b.start, b.end)
      );
      if (hasCalendarConflict) {
        availabilityStatus = 'conflict_calendar';
        conflictReason = 'Busy on teacher Google Calendar';
        conflictsSummary.push(`${s.dateISO} ${s.startTime}: ${conflictReason}`);
      }
    }

    return {
      id: s.id || `slot-${idx + 1}-${s.dateISO}`,
      dateISO: s.dateISO,
      startTime: s.startTime,
      endTime,
      startISO,
      endISO,
      timeZone: s.timeZone || teacherTimeZone,
      availabilityStatus,
      conflictReason,
    };
  });

  const hasConflicts = evaluatedSessions.some((s) => s.availabilityStatus.startsWith('conflict_'));
  const suggestedAlternatives: ProposedSessionSlot[] = [];

  if (hasConflicts) {
    const durationMinutes = proposedSessions[0]?.durationMinutes || 60;
    const startSearch = new Date();
    startSearch.setDate(startSearch.getDate() + 2);
    const deadlineLimit = deadlineDateISO
      ? new Date(`${deadlineDateISO}T23:59:59`)
      : new Date(Date.now() + 35 * 24 * 60 * 60 * 1000);

    const cursor = new Date(startSearch);
    while (cursor <= deadlineLimit && suggestedAlternatives.length < 4) {
      const dow = cursor.getDay();
      const dayRule = weeklyAvailability.find((w) => w.dayOfWeek === dow && w.enabled);
      if (dayRule) {
        const y = cursor.getFullYear();
        const mo = String(cursor.getMonth() + 1).padStart(2, '0');
        const da = String(cursor.getDate()).padStart(2, '0');
        const dateISO = `${y}-${mo}-${da}`;
        const candidateStart = dayRule.startTime;
        const candidateEnd = minutesToTime(timeToMinutes(candidateStart) + durationMinutes);
        if (timeToMinutes(candidateEnd) <= timeToMinutes(dayRule.endTime)) {
          const startISO = buildIsoFromDateAndTime(dateISO, candidateStart);
          const endISO = buildIsoFromDateAndTime(dateISO, candidateEnd);
          const busyBooking = existingConfirmedSlots.some((b) =>
            intervalsOverlap(startISO, endISO, b.start, b.end)
          );
          const busyGcal =
            googleCalendarVerified &&
            googleCalendarBusyIntervals.some((b) =>
              intervalsOverlap(startISO, endISO, b.start, b.end)
            );
          if (!busyBooking && !busyGcal) {
            suggestedAlternatives.push({
              id: `alt-${dateISO}-${candidateStart}`,
              dateISO,
              startTime: candidateStart,
              endTime: candidateEnd,
              startISO,
              endISO,
              timeZone: teacherTimeZone,
              availabilityStatus: googleCalendarVerified
                ? 'available_verified'
                : 'available_pending_teacher',
            });
          }
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return {
    verifiedViaGoogleCalendar: googleCalendarVerified,
    teacherConfirmationRequired: !googleCalendarVerified || hasConflicts,
    sessions: evaluatedSessions,
    hasConflicts,
    conflictsSummary,
    suggestedAlternatives,
    checkedAt: new Date().toISOString(),
  };
}
