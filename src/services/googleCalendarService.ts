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
}): Promise<CalendarEventCreationResult> {
  const token = await getAccessToken();
  if (!token) {
    return {
      success: false,
      syncedToGoogleCalendar: false,
      reason: 'Google Calendar is not connected. Teacher manual confirmation/calendar entry required.',
    };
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

    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(eventPayload),
    });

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
