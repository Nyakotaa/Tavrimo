(() => {
  'use strict';

  const APP_VERSION = '17.0.2';
  const SCHEMA_VERSION = 17;
  const STORAGE_KEY = 'tavrimo-planner-v17';
  const LEGACY_KEYS = [
    'tavrimo-planner-v16', 'tavrimo-planner-v15', 'tavrimo-planner-v14', 'tavrimo-planner-v13', 'tavrimo-planner-v12', 'tavrimo-planner-v11', 'flowday-planner-v12', 'flowday-planner-v11', 'flowday-planner-v10', 'flowday-planner-v9', 'flowday-planner-v8', 'flowday-planner-v7', 'flowday-planner-v6', 'flowday-planner-v5',
    'flowday-planner-v4', 'flowday-planner-v3', 'flowday-planner-v2'
  ];
  const DEMO_TITLES = new Set([
    'Собрать структуру презентации', 'Ответить на важные письма',
    'Подготовить идеи для проекта', 'Записаться на стоматолога', 'Изучить 2 главы курса'
  ]);
  const ALLOWED_DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
  const ALLOWED_PRIORITIES = [1, 2, 3];
  const ALLOWED_BUFFERS = [0, 5, 10, 15];
  const ALLOWED_FOCUS = [25, 50, 90, 120];
  const ALLOWED_CATEGORIES = ['Учёба', 'Работа', 'Личное', 'Дом', 'Другое'];
  const APP_NAME = 'Tavrimo';
  const ONBOARDING_KEY = 'tavrimo-onboarding-v1';
  const ONBOARDING_STEPS = [
    { target: '#todayDateChip', view: 'today', icon: '01', title: 'Выбирай день', text: 'Нажми на дату, чтобы сменить день.' },
    { target: '#campusOpen', view: 'today', icon: '02', title: 'Добавляй календарь', text: 'Выбери вуз и группу или загрузи календарь.' },
    { target: '#tabAdd', view: 'today', icon: '03', title: 'Добавляй задачи', text: 'Нажми «+». Время можно выбрать позже.' },
    { target: '[data-view="calendar"]', view: 'calendar', icon: '04', title: 'Смотри неделю', text: 'Здесь собраны все события и задачи.' },
    { target: '[data-view="tasks"]', view: 'tasks', icon: '05', title: 'Управляй задачами', text: 'Найди задачу через поиск или фильтры.' },
    { target: '#moreProfile', view: 'more', icon: '06', title: 'Открой профиль', text: 'Здесь можно войти, добавить имя и фото.' },
    { target: '#moreSettings', view: 'more', icon: '07', title: 'Настрой приложение', text: 'Задай рабочие часы и перерыв. Здесь же есть резервные копии.' }
  ];
  let onboardingStep = 0;
  let onboardingTimer = null;
  let onboardingOpen = false;

  const DEFAULTS = {
    version: SCHEMA_VERSION,
    settings: {
      workStart: 9, workEnd: 18, lunchStart: 13, lunchEnd: 14,
      buffer: 10, focusLength: 25, habits:[], weekends: false, accent:'apricot', landscape:true, theme: 'dark', displayName: ''
    },
    tasks: [],
    focus: { totalMinutes: 0, sessions: [] },
    university: { groupCode: '', groupName: '', importedAt: null, source: 'rasp.rea.ru', events: [], syncHash: '', lastSyncAt: null, lastSnapshotCheckAt: null, snapshotCapturedAt: null, snapshotRevision: '', syncError: '', syncMode: 'auto' },
    externalCalendars: [],
    profile: { avatarDataUrl: '' }
  };

  let accountWrite = null;
  let dataLoadError = '';
  let data = loadData();
  let currentDate = startOfDay(new Date());
  let currentView = 'today';
  let selectedUniversityEventId = null;
  let activeFilter = 'all';
  let editingId = null;
  let toastTimer = null;
  let modalCloseTimers = new Map();
  let focusTimer = null;
  let focusRunning = false;
  let focusEndAt = null;
  let focusRemaining = Math.max(1, Number(data.settings.focusLength) || 25) * 60;
  let focusTaskId = null;
  let focusPlannedMinutes = Number(data.settings.focusLength) || 25;
  let focusSessionDate = null;
  let draftLinkedUniversityEventId = null;
  let swRegistration = null;
  let universitySyncInFlight = null;
  let universitySyncController = null;
  let universitySyncToken = 0;
  let universitySyncTimer = null;
  let universitySyncMessage = '';
  let universitySyncChangeCount = 0;
  let externalCalendarSyncInFlight = null;
  let externalCalendarSyncTimer = null;

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const byId = (id) => data.tasks.find((task) => String(task.id) === String(id));

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function uid() {
    return globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
  function hashString(value) {
    let hash = 2166136261;
    for (const char of String(value || '')) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
    return (hash >>> 0).toString(36);
  }
  function universityEventFingerprint(event) {
    return [event?.uid || '', event?.date || '', event?.start || '', event?.end || '', event?.subject || '', event?.room || ''].join('|').trim().toLowerCase();
  }
  function stableUniversityEventId(event) {
    return `rea-${hashString(universityEventFingerprint(event))}`;
  }
  function startOfDay(value) { const d = new Date(value); d.setHours(0, 0, 0, 0); return d; }
  function dateKey(value) {
    const d = startOfDay(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function parseDateKey(key) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!match) return null;
    const y = Number(match[1]); const m = Number(match[2]); const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const result = new Date(y, m - 1, d, 12);
    return result.getFullYear() === y && result.getMonth() === m - 1 && result.getDate() === d ? result : null;
  }
  function dateFromKey(key) { return parseDateKey(key) || startOfDay(new Date()); }
  function isValidDateKey(key) { return Boolean(parseDateKey(key)); }
  function addDays(value, days) { const d = new Date(value); d.setDate(d.getDate() + days); return d; }
  function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / 86400000); }
  function toMinutes(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const raw = String(value || '');
    if (!/^\d{2}:\d{2}$/.test(raw)) return NaN;
    const [hours, minutes] = raw.split(':').map(Number);
    if (hours > 23 || minutes > 59) return NaN;
    return hours * 60 + minutes;
  }
  function hm(minutes) {
    const value = Math.max(0, Math.round(Number(minutes) || 0));
    return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  }
  function shortDate(value) { return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(value).replace('.', ''); }
  function longDate(value) { return new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(value); }
  function weekdayShort(value) { return new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(value).replace('.', ''); }
  function formatDuration(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    const hours = Math.floor(m / 60); const mins = m % 60;
    if (hours && mins) return `${hours} ч ${mins} мин`;
    if (hours) return `${hours} ч`;
    return `${mins} мин`;
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  }
  function todayKey() { return dateKey(new Date()); }
  function nowMinutes() { const now = new Date(); return now.getHours() * 60 + now.getMinutes(); }
  function formatCount(count, one, few, many) {
    const n = Math.abs(count) % 100; const n10 = n % 10;
    if (n >= 11 && n <= 19) return many;
    if (n10 === 1) return one;
    if (n10 >= 2 && n10 <= 4) return few;
    return many;
  }

  function safeIso(value, fallback = null) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
  }

  function normalizeTime(value) {
    const minutes = toMinutes(value);
    return Number.isFinite(minutes) ? hm(minutes) : null;
  }

  function normalizeTask(task, index = 0, usedIds = new Set()) {
    const candidateDeadline = String(task?.deadline || '').trim();
    const deadline = candidateDeadline ? (isValidDateKey(candidateDeadline) ? candidateDeadline : null) : null;
    const deadlineTime = normalizeTime(task?.deadlineTime);
    const scheduledDateRaw = String(task?.scheduledDate || '');
    const scheduledStart = normalizeTime(task?.scheduledStart);
    const scheduledDate = isValidDateKey(scheduledDateRaw) && scheduledStart ? scheduledDateRaw : null;
    const createdAt = safeIso(task?.createdAt, new Date().toISOString());
    const completedAt = task?.done ? safeIso(task?.completedAt, createdAt) : null;
    const category = ALLOWED_CATEGORIES.includes(String(task?.category || '')) ? String(task.category) : 'Учёба';
    const rawId = task?.id != null && String(task.id).trim() ? String(task.id) : `task-${index + 1}`;
    let id = rawId; let suffix = 2;
    while (usedIds.has(id)) id = `${rawId}-${suffix++}`;
    usedIds.add(id);
    return {
      id,
      title: String(task?.title || '').trim().slice(0, 120),
      duration: ALLOWED_DURATIONS.includes(Number(task?.duration)) ? Number(task.duration) : 30,
      priority: ALLOWED_PRIORITIES.includes(Number(task?.priority)) ? Number(task.priority) : 2,
      deadline,
      deadlineTime: deadline ? deadlineTime : null,
      category,
      note: String(task?.note || '').slice(0, 300),
      linkedUniversityEventId: task?.linkedUniversityEventId != null && String(task.linkedUniversityEventId).trim() ? String(task.linkedUniversityEventId) : null,
      scheduledDate,
      scheduledStart,
      locked: Boolean(scheduledDate && scheduledStart),
      done: Boolean(task?.done),
      createdAt,
      completedAt
    };
  }

  function normalizeUniversityEvent(event, index = 0, usedIds = new Set()) {
    const date = isValidDateKey(event?.date) ? String(event.date) : null;
    const start = normalizeTime(event?.start || event?.scheduledStart);
    const end = normalizeTime(event?.end || event?.scheduledEnd);
    if (!date || !start || !end || toMinutes(end) <= toMinutes(start)) return null;
    const uidValue = String(event?.uid || '').trim();
    const normalized = {
      uid: uidValue, date, start, end,
      subject: String(event?.subject || event?.title || 'Событие').trim().slice(0, 160) || 'Событие',
      type: String(event?.type || 'Событие').trim().slice(0, 80) || 'Событие',
      teacher: String(event?.teacher || '').trim().slice(0, 160),
      room: String(event?.room || event?.location || '').trim().slice(0, 120),
      note: String(event?.note || event?.description || '').trim().slice(0, 500)
    };
    const rawId = String(event?.id || '').trim() || stableUniversityEventId(normalized);
    let id = rawId; let suffix = 2;
    while (usedIds.has(id)) id = `${rawId}-${suffix++}`;
    usedIds.add(id);
    return { id, ...normalized };
  }

  function normalizeUniversity(rawUniversity) {
    const raw = rawUniversity && typeof rawUniversity === 'object' ? rawUniversity : {};
    const usedIds = new Set(); const fingerprints = new Set();
    const events = [];
    const rawEvents = Array.isArray(raw.events) ? raw.events : [];
    for (let index = 0; index < rawEvents.length; index += 1) {
      const event = normalizeUniversityEvent(rawEvents[index], index, usedIds);
      if (!event) continue;
      const fingerprint = universityEventFingerprint(event);
      if (fingerprints.has(fingerprint)) continue;
      fingerprints.add(fingerprint); events.push(event);
    }
    events.sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`, 'ru') || a.subject.localeCompare(b.subject, 'ru'));
    return {
      groupCode: String(raw.groupCode || raw.groupName || '').trim().slice(0, 80),
      groupName: String(raw.groupName || raw.groupCode || '').trim().slice(0, 120),
      importedAt: safeIso(raw.importedAt, null),
      lastSyncAt: safeIso(raw.lastSyncAt, null),
      lastSnapshotCheckAt: safeIso(raw.lastSnapshotCheckAt, null),
      snapshotCapturedAt: safeIso(raw.snapshotCapturedAt, null),
      snapshotRevision: String(raw.snapshotRevision || '').trim().slice(0, 80),
      syncHash: String(raw.syncHash || '').trim().slice(0, 128),
      syncError: String(raw.syncError || '').trim().slice(0, 240),
      syncMode: ['auto', 'manual', 'snapshot'].includes(raw.syncMode) ? raw.syncMode : 'auto',
      source: String(raw.source || 'rasp.rea.ru').trim().slice(0, 80) || 'rasp.rea.ru',
      events
    };
  }

  function parseIcsLines(text) {
    return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').reduce((out, line) => {
      if (/^[ \t]/.test(line) && out.length) out[out.length - 1] += line.slice(1);
      else out.push(line);
      return out;
    }, []);
  }

  function icsUnescape(value) {
    return String(value || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
  }

  function cleanIcsText(value) {
    return icsUnescape(value).replace(/<br\s*\/?>(\s*)/gi, '\n').replace(/<[^>]+>/g, '').trim();
  }

  function parseIcsProperty(line) {
    const idx = String(line).indexOf(':');
    if (idx < 0) return null;
    const left = line.slice(0, idx); const value = icsUnescape(line.slice(idx + 1));
    const parts = left.split(';'); const name = parts.shift().toUpperCase(); const params = {};
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
    }
    return { name, params, value };
  }

  function parseIcsDateTime(value, params = {}) {
    if (String(params.VALUE || '').toUpperCase() === 'DATE') return null;
    const raw = String(value || '').trim();
    let match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(raw);
    if (!match) match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z)?$/.exec(raw);
    if (!match) return null;
    const y = Number(match[1]); const m = Number(match[2]); const d = Number(match[3]); const hh = Number(match[4] || 0); const mm = Number(match[5] || 0); const ss = Number(match[6] || 0);
    const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!isValidDateKey(key) || hh > 23 || mm > 59 || ss > 59) return null;
    if (match[7] === 'Z') {
      // REA timetable is Moscow time (UTC+3). Convert absolute UTC timestamps to Europe/Moscow wall time.
      const total = hh * 60 + mm + 180; const dayShift = Math.floor(total / 1440); const adjusted = ((total % 1440) + 1440) % 1440;
      const shifted = addDays(dateFromKey(key), dayShift);
      return { date: dateKey(shifted), time: hm(adjusted) };
    }
    return { date: key, time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` };
  }

  function guessUniversityType(summary, description = '') {
    const text = `${summary} ${description}`.toLowerCase();
    if (text.includes('лаборатор')) return 'Лабораторная';
    if (text.includes('семинар')) return 'Семинар';
    if (text.includes('практич')) return 'Практика';
    if (text.includes('лекц')) return 'Лекция';
    if (text.includes('экзам')) return 'Экзамен';
    if (text.includes('зачет') || text.includes('зачёт')) return 'Зачет';
    if (text.includes('курсов')) return 'Курсовая';
    return 'Занятие';
  }

  function stripUniversityType(summary) {
    return String(summary || 'Занятие').replace(/\s*[([{—-]\s*(лекция|практическое? занятие|практика|семинар|лабораторная работа|экзамен|зач[её]т|курсовая работа)\s*[)\]}]?\s*$/i, '').trim() || 'Занятие';
  }

  function extractTeacher(description) {
    const source = icsUnescape(description).replace(/\\n/g, '\n');
    const labeled = source.match(/(?:преподаватель|преп\.?|препод\.?)[^:—-]*[:—-]\s*([^\n;]+)/i);
    if (labeled?.[1]) return labeled[1].trim();
    const fio = source.match(/([А-ЯЁA-Z][А-ЯЁA-Zа-яёa-z-]{2,})\s+([А-ЯЁA-Z][а-яёa-z-]{2,})(?:\s+([А-ЯЁA-Z][а-яёa-z-]{2,}))?/);
    return fio ? fio[0].trim() : '';
  }

  function parseUniversityIcs(text) {
    const lines = parseIcsLines(text); const events = []; let current = null; let calendarName = '';
    for (const line of lines) {
      const property = parseIcsProperty(line); if (!property) continue;
      if (property.name === 'X-WR-CALNAME' && !calendarName) calendarName = property.value;
      if (line.toUpperCase() === 'BEGIN:VEVENT') { current = {}; continue; }
      if (line.toUpperCase() === 'END:VEVENT') {
        if (current) {
          const start = parseIcsDateTime(current.dtstart, current.dtstartParams); const end = parseIcsDateTime(current.dtend, current.dtendParams);
          if (start && end && start.date === end.date && toMinutes(end.time) > toMinutes(start.time)) {
            const description = cleanIcsText(current.description || ''); const summary = cleanIcsText(current.summary || 'Занятие');
            const type = current.type || guessUniversityType(summary, description);
            events.push({ uid: current.uid || '', date: start.date, start: start.time, end: end.time, subject: stripUniversityType(summary), type, teacher: current.teacher || extractTeacher(description), room: current.location || current.room || '', note: description });
          }
        }
        current = null; continue;
      }
      if (!current) continue;
      if (property.name === 'DTSTART') { current.dtstart = property.value; current.dtstartParams = property.params; }
      if (property.name === 'DTEND') { current.dtend = property.value; current.dtendParams = property.params; }
      if (property.name === 'SUMMARY') current.summary = property.value;
      if (property.name === 'DESCRIPTION') current.description = property.value;
      if (property.name === 'LOCATION') current.location = property.value;
      if (property.name === 'UID') current.uid = property.value;
      if (property.name === 'CATEGORIES') current.type = property.value.split(',')[0]?.trim();
      if (property.name === 'X-TEACHER' || property.name === 'TEACHER') current.teacher = property.value;
      if (property.name === 'X-ROOM' || property.name === 'ROOM') current.room = property.value;
    }
    return { calendarName, events };
  }

  function externalCalendarProviderFromUrl(value) {
    try {
      const url = new URL(String(value || '').replace(/^webcal:/i, 'https:'));
      const host = url.hostname.toLowerCase().replace(/\.$/, '');
      if (host === 'calendar.google.com') return 'google';
      if (host === 'outlook.office365.com' || host === 'outlook.live.com') return 'outlook';
      if (host === 'caldav.icloud.com' || /^p\d+-caldav\.icloud\.com$/.test(host)) return 'apple';
      return 'other';
    } catch { return 'other'; }
  }

  function normalizeCalendarFeedUrl() { return ''; }

  function parseExternalIcsDateTime(value, params = {}) {
    const raw = String(value || '').trim();
    const dateMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
    if (String(params.VALUE || '').replace(/"/g, '').toUpperCase() === 'DATE' || dateMatch) {
      if (!dateMatch) return null;
      const key = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
      return isValidDateKey(key) ? { date: key, time: '00:00', allDay: true } : null;
    }
    let match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(raw);
    if (!match) match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z)?$/.exec(raw);
    if (!match) return null;
    const [, ys, ms, ds, hs, mins, secs = '0', zulu] = match;
    const y = Number(ys), m = Number(ms), d = Number(ds), h = Number(hs), minute = Number(mins), second = Number(secs);
    const key = `${ys}-${ms}-${ds}`;
    if (!isValidDateKey(key) || h > 23 || minute > 59 || second > 59) return null;
    let instant = null;
    const tzid = String(params.TZID || '').replace(/^"|"$/g, '').trim();
    if (zulu) instant = new Date(Date.UTC(y, m - 1, d, h, minute, second));
    else if (tzid) {
      try {
        const wallAsUtc = Date.UTC(y, m - 1, d, h, minute, second);
        const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tzid, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(wallAsUtc));
        const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
        const representedAsUtc = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
        const offset = representedAsUtc - wallAsUtc;
        instant = new Date(wallAsUtc - offset);
      } catch { instant = null; }
    }
    if (instant) return { date: dateKey(instant), time: `${String(instant.getHours()).padStart(2, '0')}:${String(instant.getMinutes()).padStart(2, '0')}`, allDay: false };
    return { date: key, time: `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, allDay: false };
  }

  function parseIcsRule(value) {
    return Object.fromEntries(String(value || '').split(';').map((part) => {
      const idx = part.indexOf('='); return idx > 0 ? [part.slice(0, idx).toUpperCase(), part.slice(idx + 1).toUpperCase()] : ['', ''];
    }).filter(([key]) => key));
  }

  function expandExternalIcsEvent(event, exclusions = []) {
    const start = parseExternalIcsDateTime(event.dtstart, event.dtstartParams);
    let end = event.dtend ? parseExternalIcsDateTime(event.dtend, event.dtendParams) : null;
    if (!start) return [];
    if (!end) end = { date: start.date, time: hm(Math.min(1439, toMinutes(start.time) + 30)), allDay: start.allDay };
    const startDate = dateFromKey(start.date);
    const rawEndDate = dateFromKey(end.date);
    const durationDays = Math.max(0, Math.min(31, daysBetween(startDate, rawEndDate) - (start.allDay ? 1 : 0)));
    const allDay = Boolean(start.allDay || end.allDay);
    const startMinutes = allDay ? 0 : toMinutes(start.time);
    const endMinutes = allDay ? 1439 : (durationDays ? 1439 : toMinutes(end.time));
    if (!allDay && durationDays === 0 && endMinutes <= startMinutes) return [];
    const base = {
      uid: String(event.uid || '').trim(),
      subject: cleanIcsText(event.summary || 'Событие календаря').slice(0, 160) || 'Событие календаря',
      type: cleanIcsText(event.categories || 'Внешний календарь').slice(0, 80),
      teacher: cleanIcsText(event.teacher || '').slice(0, 160),
      room: cleanIcsText(event.location || event.room || '').slice(0, 120),
      note: cleanIcsText(event.description || '').slice(0, 500),
      allDay,
      transparent: String(event.transp || '').toUpperCase() === 'TRANSPARENT'
    };
    const recurrence = parseIcsRule(event.rrule);
    const excludedDates = new Set();
    for (const item of exclusions) {
      const property = parseIcsProperty(item);
      const values = String(property?.value || '').split(',');
      for (const value of values) {
        const parsed = parseExternalIcsDateTime(value.trim(), property?.params || {});
        if (parsed) excludedDates.add(`${parsed.date}|${parsed.time}`);
      }
    }
    const occurrenceDates = [];
    if (!event.rrule) occurrenceDates.push(start.date);
    else {
      const freq = recurrence.FREQ || '';
      const interval = Math.max(1, Math.min(52, Number(recurrence.INTERVAL || 1)));
      const countLimit = Math.max(0, Math.min(1000, Number(recurrence.COUNT || 1000)));
      const untilRaw = recurrence.UNTIL || '';
      const untilParsed = untilRaw ? parseExternalIcsDateTime(untilRaw, {}) : null;
      const untilDate = untilParsed?.date || dateKey(addDays(startDate, 550));
      const byDay = String(recurrence.BYDAY || '').split(',').filter(Boolean).map((day) => day.slice(-2));
      const dayCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
      let count = 0;
      const maxDate = dateFromKey(untilDate < dateKey(addDays(startDate, 550)) ? untilDate : dateKey(addDays(startDate, 550)));
      for (let cursor = new Date(startDate); cursor <= maxDate && occurrenceDates.length < 500; cursor = addDays(cursor, 1)) {
        const days = daysBetween(startDate, cursor);
        const weeks = Math.floor(days / 7);
        const months = (cursor.getFullYear() - startDate.getFullYear()) * 12 + cursor.getMonth() - startDate.getMonth();
        let matches = false;
        if (freq === 'DAILY') matches = days % interval === 0;
        else if (freq === 'WEEKLY') matches = weeks % interval === 0 && (byDay.length ? byDay.includes(dayCodes[cursor.getDay()]) : cursor.getDay() === startDate.getDay());
        else if (freq === 'MONTHLY') matches = months % interval === 0 && cursor.getDate() === startDate.getDate();
        else if (freq === 'YEARLY') matches = (cursor.getFullYear() - startDate.getFullYear()) % interval === 0 && cursor.getMonth() === startDate.getMonth() && cursor.getDate() === startDate.getDate();
        if (!matches) continue;
        count += 1;
        if (count > countLimit) break;
        if (dateKey(cursor) >= todayKey() || days >= -60) occurrenceDates.push(dateKey(cursor));
      }
      if (!occurrenceDates.includes(start.date) && start.date >= todayKey()) occurrenceDates.unshift(start.date);
    }
    // RDATE adds explicit dates to recurring sets.
    for (const rdate of (event.rdates || [])) {
      const property = parseIcsProperty(rdate);
      for (const value of String(property?.value || '').split(',')) {
        const parsed = parseExternalIcsDateTime(value.trim(), property?.params || {});
        if (parsed && !occurrenceDates.includes(parsed.date)) occurrenceDates.push(parsed.date);
      }
    }
    const output = [];
    const seen = new Set();
    for (const occurrenceDate of occurrenceDates) {
      const occurrenceStart = dateFromKey(occurrenceDate);
      const firstKey = `${occurrenceDate}|${allDay ? '00:00' : start.time}`;
      if (excludedDates.has(firstKey)) continue;
      for (let dayOffset = 0; dayOffset <= durationDays; dayOffset += 1) {
        const date = dateKey(addDays(occurrenceStart, dayOffset));
        if (date < dateKey(addDays(new Date(), -60)) || date > dateKey(addDays(new Date(), 550))) continue;
        const startTime = allDay || dayOffset > 0 ? '00:00' : start.time;
        const endTime = allDay || dayOffset < durationDays ? '23:59' : end.time;
        if (toMinutes(endTime) <= toMinutes(startTime)) continue;
        const fingerprint = `${event.uid || base.subject}|${date}|${startTime}|${endTime}`;
        if (seen.has(fingerprint)) continue;
        seen.add(fingerprint);
        output.push({ ...base, date, start: startTime, end: endTime, id: `ext-${hashString(fingerprint)}` });
      }
    }
    return output;
  }

  function parseExternalCalendarIcs(text) {
    const source = String(text || '').replace(/^\uFEFF/, '');
    if (!/^\s*BEGIN:VCALENDAR\b/i.test(source) || !/END:VCALENDAR\s*$/i.test(source.trim())) throw new Error('Файл не похож на календарь iCalendar (.ics).');
    const lines = parseIcsLines(source);
    let calendarName = '';
    let current = null;
    const events = [];
    for (const line of lines) {
      const property = parseIcsProperty(line);
      if (property?.name === 'X-WR-CALNAME' && !calendarName) calendarName = property.value;
      if (/^BEGIN:VEVENT$/i.test(line.trim())) { current = { rdates: [], exdates: [] }; continue; }
      if (/^END:VEVENT$/i.test(line.trim())) {
        if (current && String(current.status || '').toUpperCase() !== 'CANCELLED') events.push(...expandExternalIcsEvent(current, current.exdates));
        current = null; continue;
      }
      if (!current || !property) continue;
      const keyMap = { DTSTART: 'dtstart', DTEND: 'dtend', SUMMARY: 'summary', DESCRIPTION: 'description', LOCATION: 'location', UID: 'uid', RRULE: 'rrule', STATUS: 'status', TRANSP: 'transp', CATEGORIES: 'categories', 'X-TEACHER': 'teacher', TEACHER: 'teacher', 'X-ROOM': 'room', ROOM: 'room' };
      const key = keyMap[property.name];
      if (key) { current[key] = property.value; if (property.name === 'DTSTART') current.dtstartParams = property.params; if (property.name === 'DTEND') current.dtendParams = property.params; }
      if (property.name === 'EXDATE') current.exdates.push(line);
      if (property.name === 'RDATE') current.rdates.push(line);
    }
    const unique = new Map();
    for (const event of events) unique.set(`${event.uid}|${event.date}|${event.start}|${event.end}`, event);
    const normalizedEvents = [...unique.values()].sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`));
    if (!normalizedEvents.length) throw new Error('В календаре не найдено событий для отображения.');
    if (normalizedEvents.length > 5000) throw new Error('В календаре слишком много событий (более 5000).');
    return { calendarName: cleanIcsText(calendarName).slice(0, 100), events: normalizedEvents };
  }

  function normalizeExternalCalendarEvent(event, calendarId, calendarName, index = 0, usedIds = new Set()) {
    const date = isValidDateKey(event?.date) ? String(event.date) : null;
    const allDay = Boolean(event?.allDay);
    const start = normalizeTime(event?.start) || (allDay ? '00:00' : null);
    const end = normalizeTime(event?.end) || (allDay ? '23:59' : null);
    if (!date || !start || !end || toMinutes(end) <= toMinutes(start)) return null;
    const uidValue = String(event?.uid || '').trim().slice(0, 240);
    const normalized = {
      uid: uidValue,
      date, start, end,
      subject: String(event?.subject || 'Событие календаря').trim().slice(0, 160) || 'Событие календаря',
      type: String(event?.type || 'Внешний календарь').trim().slice(0, 80),
      teacher: String(event?.teacher || '').trim().slice(0, 160),
      room: String(event?.room || '').trim().slice(0, 120),
      note: String(event?.note || '').trim().slice(0, 500),
      allDay,
      transparent: Boolean(event?.transparent),
      calendarId,
      calendarName
    };
    const rawId = String(event?.id || '').trim() || `ext-${hashString(`${calendarId}|${uidValue}|${date}|${start}|${end}|${index}`)}`;
    let id = rawId; let suffix = 2;
    while (usedIds.has(id)) id = `${rawId}-${suffix++}`;
    usedIds.add(id);
    return { id, ...normalized };
  }

  function normalizeExternalCalendars(rawCalendars) {
    const list = Array.isArray(rawCalendars) ? rawCalendars.slice(0, 20) : [];
    return list.map((raw, index) => {
      const provider = ['google', 'outlook', 'apple', 'ics', 'other'].includes(raw?.provider) ? raw.provider : 'ics';
      // All imported sources are local snapshots in 17.0.2.
      const sourceType = 'file';
      const feedUrl = '';
      const id = String(raw?.id || `calendar-${index + 1}`).trim().slice(0, 100) || `calendar-${index + 1}`;
      const name = String(raw?.name || 'Мой календарь').trim().slice(0, 100) || 'Мой календарь';
      const usedIds = new Set();
      const events = (Array.isArray(raw?.events) ? raw.events.slice(0, 5000) : []).map((event, eventIndex) => normalizeExternalCalendarEvent(event, id, name, eventIndex, usedIds)).filter(Boolean);
      return {
        id, name, provider, sourceType, feedUrl,
        ...(id==='campus' && /^[a-f0-9]{32}$/.test(raw.campus?.id) && typeof raw.campus.name==='string' && raw.campus.known ? {campus:raw.campus} : {}),
        enabled: raw?.enabled !== false,
        color: ['#1ed760', '#539df5', '#b99bff', '#ffa42b', '#f3727f', '#42c8c8'].includes(String(raw?.color || '').toLowerCase()) ? String(raw.color).toLowerCase() : ['#539df5', '#b99bff', '#ffa42b', '#f3727f'][index % 4],
        importedAt: safeIso(raw?.importedAt, new Date().toISOString()),
        lastSyncAt: safeIso(raw?.lastSyncAt, null),
        syncError: String(raw?.syncError || '').trim().slice(0, 240),
        events
      };
    }).filter((calendar) => calendar.sourceType !== 'feed' || Boolean(calendar.feedUrl));
  }


  function migrateCalendarData(raw) {
    const source = clone(raw && typeof raw === 'object' ? raw : {});
    const university = source.university && typeof source.university === 'object' ? { ...source.university } : {};
    const legacyEvents = Array.isArray(university.events) ? university.events : [];
    const calendars = Array.isArray(source.externalCalendars) ? source.externalCalendars.map((calendar) => ({ ...calendar, events: Array.isArray(calendar?.events) ? calendar.events.slice() : [] })) : [];
    if (legacyEvents.length) {
      const destinationId = 'legacy-rea-schedule';
      let destination = calendars.find((calendar) => String(calendar.id || '') === destinationId);
      if (!destination) {
        const group = String(university.groupName || university.groupCode || '').trim();
        destination = { id: destinationId, name: group ? 'Расписание РЭУ · ' + group : 'Расписание РЭУ', provider: 'ics', sourceType: 'file', feedUrl: '', enabled: true, color: '#1ed760', importedAt: safeIso(university.importedAt, new Date().toISOString()), lastSyncAt: null, syncError: '', events: [] };
        calendars.push(destination);
      }
      const existingIds = new Map();
      for (const calendar of calendars) for (const event of (Array.isArray(calendar.events) ? calendar.events : [])) { const id = String(event?.id || ''); if (id && !existingIds.has(id)) existingIds.set(id, event); }
      const seenLegacyIds = new Map();
      legacyEvents.forEach((rawEvent, index) => {
        const event = normalizeUniversityEvent(rawEvent, index, new Set());
        if (!event) throw new Error('Событие старого расписания ' + String(rawEvent?.subject || rawEvent?.title || index + 1) + ' имеет некорректные дату или время. Сохранённые данные не заменены.');
        const oldId = String(rawEvent?.id || event.id);
        const fingerprint = JSON.stringify([event.uid, event.date, event.start, event.end, event.subject, event.type, event.teacher, event.room, event.note]);
        const duplicate = seenLegacyIds.get(oldId);
        if (duplicate) { if (duplicate === fingerprint) return; throw new Error('Разные старые события используют одинаковый ID ' + oldId + '. Миграция остановлена без изменения исходных данных.'); }
        seenLegacyIds.set(oldId, fingerprint);
        const existing = existingIds.get(oldId);
        if (existing) {
          const existingFingerprint = JSON.stringify([String(existing.uid || ''), String(existing.date || ''), String(existing.start || ''), String(existing.end || ''), String(existing.subject || ''), String(existing.type || ''), String(existing.teacher || ''), String(existing.room || ''), String(existing.note || '')]);
          if (existingFingerprint === fingerprint) return;
          throw new Error('ID старого события ' + oldId + ' уже занят другим событием. Миграция остановлена без изменения исходных данных.');
        }
        const migrated = normalizeExternalCalendarEvent({ ...event, id: oldId, allDay: false, transparent: false }, destinationId, destination.name, index, new Set());
        if (!migrated) throw new Error('Не удалось перенести старое событие ' + oldId + '. Исходные данные не заменены.');
        destination.events.push(migrated);
        existingIds.set(oldId, migrated);
      });
      destination.sourceType = 'file'; destination.feedUrl = '';
      destination.importedAt = safeIso(destination.importedAt, safeIso(university.importedAt, new Date().toISOString()));
    }
    source.externalCalendars = calendars.map((calendar) => ({ ...calendar, sourceType: 'file', feedUrl: '' }));
    source.university = { ...university, events: [] };
    return source;
  }
  function getGreeting(hour = new Date().getHours(), name = '') {
    const greeting = hour >= 5 && hour < 12 ? 'Доброе утро' : hour >= 12 && hour < 18 ? 'Добрый день' : hour >= 18 && hour < 23 ? 'Добрый вечер' : 'Доброй ночи';
    const cleanName = String(name || '').trim().replace(/[<>\r\n]/g, '').slice(0, 40);
    return cleanName ? `${greeting}, ${cleanName}!` : `${greeting}!`;
  }

  function externalCalendarEventsForDate(date, calendars = data.externalCalendars) {
    const key = typeof date === 'string' ? date : dateKey(date);
    return (Array.isArray(calendars) ? calendars : []).filter((calendar) => calendar.enabled !== false)
      .flatMap((calendar) => (Array.isArray(calendar.events) ? calendar.events : []).filter((event) => event.date === key).map((event) => ({ ...event, calendarKind: 'external' })));
  }

  function allCalendarEventsForDate(date) {
    const key = typeof date === 'string' ? date : dateKey(date);
    return externalCalendarEventsForDate(key).sort((a, b) => {
      const aStart = a.allDay ? 0 : toMinutes(a.start);
      const bStart = b.allDay ? 0 : toMinutes(b.start);
      return aStart - bStart || toMinutes(a.end) - toMinutes(b.end);
    });
  }

  function anyCalendarEventById(id) {
    const event = data.externalCalendars.flatMap((calendar) => calendar.events || []).find((item) => String(item.id) === String(id));
    return event ? { ...event, calendarKind: 'external' } : null;
  }

  function calendarConflict(taskDate, start, end, calendars = data.externalCalendars) {
    return externalCalendarEventsForDate(taskDate, calendars).find((event) => !event.transparent && start < (event.allDay ? 1440 : toMinutes(event.end)) && end > (event.allDay ? 0 : toMinutes(event.start))) || null;
  }

  function repairUniversityTaskConflicts() {
    let count = 0;
    for (const task of data.tasks) {
      if (task.done || !task.scheduledDate || !task.scheduledStart) continue;
      const start = toMinutes(task.scheduledStart);
      const end = start + task.duration + Number(data.settings.buffer || 0);
      if (calendarConflict(task.scheduledDate, start, end)) { task.scheduledDate = null; task.scheduledStart = null; task.locked = false; count += 1; }
    }
    return count;
  }
  function normalizeQuarterHour(value, fallback, min = 0, max = 23.75) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max) return fallback;
    return Math.round(number * 4) / 4;
  }

  function normalizeData(raw) {
    const base = clone(DEFAULTS);
    if (!raw || typeof raw !== 'object') return base;
    const migratedRaw = migrateCalendarData(raw);
    const rawSettings = migratedRaw.settings && typeof migratedRaw.settings === 'object' ? migratedRaw.settings : {};
    const settings = { ...base.settings, ...rawSettings };
    settings.workStart = normalizeQuarterHour(settings.workStart, 9);
    settings.workEnd = normalizeQuarterHour(settings.workEnd, 18);
    settings.lunchStart = normalizeQuarterHour(settings.lunchStart, 13);
    settings.lunchEnd = normalizeQuarterHour(settings.lunchEnd, 14);
    if (!(settings.workEnd > settings.workStart)) { settings.workStart = 9; settings.workEnd = 18; }
    if (!(settings.lunchEnd > settings.lunchStart) || settings.lunchStart < settings.workStart || settings.lunchEnd > settings.workEnd) { settings.lunchStart = 13; settings.lunchEnd = 14; }
    settings.buffer = ALLOWED_BUFFERS.includes(Number(settings.buffer)) ? Number(settings.buffer) : 10;
    settings.focusLength = ALLOWED_FOCUS.includes(Number(settings.focusLength)) ? Number(settings.focusLength) : 25;
    settings.habits=normalizeHabits(rawSettings.habits);
    settings.weekends = Boolean(settings.weekends);
    settings.accent=['apricot','mint','iris'].includes(settings.accent)?settings.accent:'apricot';
    settings.landscape=settings.landscape!==false;
    settings.theme = ['system', 'light', 'dark'].includes(settings.theme) ? settings.theme : 'system';
    settings.displayName = String(settings.displayName || '').trim().replace(/[<>\r\n]/g, '').slice(0, 40);

    const rawTasks = Array.isArray(migratedRaw.tasks) ? migratedRaw.tasks : [];
    const usedIds = new Set();
    const tasks = rawTasks.map((task, index) => normalizeTask(task, index, usedIds)).filter((task) => task.title);
    const taskIds = new Set(tasks.map((task) => String(task.id)));
    const focusRaw = migratedRaw.focus && typeof migratedRaw.focus === 'object' ? migratedRaw.focus : {};
    const sessions = Array.isArray(focusRaw.sessions) ? focusRaw.sessions.slice(-500).map((session) => {
      const minutes = Math.round(Number(session?.minutes) || 0);
      const date = isValidDateKey(session?.date) ? String(session.date) : null;
      if (minutes <= 0 || !date) return null;
      return { date, taskId: session?.taskId != null && taskIds.has(String(session.taskId)) ? String(session.taskId) : null,
        minutes: Math.min(1440, minutes), completedAt: safeIso(session?.completedAt, new Date().toISOString()) };
    }).filter(Boolean) : [];
    const totalMinutes = sessions.reduce((sum, session) => sum + session.minutes, 0);
    const university = normalizeUniversity(migratedRaw.university);
    const externalCalendars = normalizeExternalCalendars(migratedRaw.externalCalendars);
    const profileRaw = migratedRaw.profile && typeof migratedRaw.profile === 'object' ? migratedRaw.profile : {};
    const avatarDataUrl = String(profileRaw.avatarDataUrl || '');
    const profile = { avatarDataUrl: avatarDataUrl.length <= 400_000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/i.test(avatarDataUrl) ? avatarDataUrl : '' };
    const calendarEventIds = new Set([...university.events, ...externalCalendars.flatMap((calendar) => calendar.events)].map((event) => String(event.id)));
    for (const task of tasks) {
      if (task.linkedUniversityEventId && !calendarEventIds.has(String(task.linkedUniversityEventId))) task.linkedUniversityEventId = null;
    }
    const normalized = { version: SCHEMA_VERSION, settings, tasks, focus: { totalMinutes, sessions }, university, externalCalendars, profile };
    return repairData(normalized, normalized.settings).data;
  }

  function repairData(input, settings = data?.settings || DEFAULTS.settings) {
    const repaired = clone(input);
    let changed = false;
    const seenSlots = {};

    const sorted = [...repaired.tasks].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (Boolean(a.locked) !== Boolean(b.locked)) return a.locked ? -1 : 1;
      const ad = `${a.scheduledDate || '9999-99-99'} ${a.scheduledStart || '99:99'}`;
      const bd = `${b.scheduledDate || '9999-99-99'} ${b.scheduledStart || '99:99'}`;
      return ad.localeCompare(bd) || String(a.createdAt).localeCompare(String(b.createdAt));
    });

    for (const task of sorted) {
      if (task.done) {
        if (!task.completedAt) { task.completedAt = safeIso(task.createdAt, new Date().toISOString()); changed = true; }
        continue;
      }
      if (task.scheduledDate && task.scheduledStart) {
        const validSlot = validatePersistedSlot(task, settings, { allowPast: true });
        if (!validSlot.ok) {
          task.scheduledDate = null; task.scheduledStart = null; task.locked = false; changed = true;
          continue;
        }
        const start = toMinutes(task.scheduledStart);
        const end = start + task.duration + Number(settings.buffer || 0);
        const day = task.scheduledDate;
        const list = (seenSlots[day] ||= []);
        const conflict = list.some((item) => start < item.e && end > item.s);
        if (conflict) {
          task.scheduledDate = null; task.scheduledStart = null; task.locked = false; changed = true;
          continue;
        }
        list.push({ s: start, e: end, locked: Boolean(task.locked) });
      } else if (task.scheduledDate || task.scheduledStart || task.locked) {
        task.scheduledDate = null; task.scheduledStart = null; task.locked = false; changed = true;
      }
    }

    if ((Array.isArray(repaired.university?.events) && repaired.university.events.length) || (Array.isArray(repaired.externalCalendars) && repaired.externalCalendars.length)) {
      for (const task of repaired.tasks) {
        if (task.done || !task.scheduledDate || !task.scheduledStart) continue;
        const start = toMinutes(task.scheduledStart); const end = start + task.duration + Number(repaired.settings.buffer || 0);
        const extConflict = (repaired.externalCalendars || []).filter((calendar) => calendar.enabled !== false && calendar.id !== 'campus').flatMap((calendar) => calendar.events || []).find((event) => event.date === task.scheduledDate && !event.transparent && start < (event.allDay ? 1440 : toMinutes(event.end)) && end > (event.allDay ? 0 : toMinutes(event.start)));
        if (extConflict) {
          task.scheduledDate = null; task.scheduledStart = null; task.locked = false; changed = true;
        }
      }
    }

    if (repaired.focus.totalMinutes !== repaired.focus.sessions.reduce((sum, session) => sum + session.minutes, 0)) {
      repaired.focus.totalMinutes = repaired.focus.sessions.reduce((sum, session) => sum + session.minutes, 0);
      changed = true;
    }
    return { data: repaired, changed };
  }

  function isOnlyLegacyDemo(value) {
    return value.tasks?.length === 5 && value.tasks.every((task) => DEMO_TITLES.has(task.title)) &&
      value.tasks.every((task) => !task.done) && Number(value.focus?.totalMinutes || 0) === 0;
  }

  function loadData() {
    try {
      for (const key of [STORAGE_KEY, ...LEGACY_KEYS]) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        let source;
        try { source = JSON.parse(raw); } catch { continue; }
        const parsed = normalizeData(source);
        if (isOnlyLegacyDemo(parsed)) {
          [STORAGE_KEY, ...LEGACY_KEYS].forEach((legacy) => localStorage.removeItem(legacy));
          return clone(DEFAULTS);
        }
        // Write only after the migrated snapshot is complete. A quota error leaves the old
        // JSON untouched, so migration can be safely retried on the next launch.
        if (key !== STORAGE_KEY || JSON.stringify(source) !== JSON.stringify(parsed)) {
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed)); } catch { /* preserve original data */ }
        }
        return parsed;
      }
    } catch (error) { dataLoadError = error?.message || 'Не удалось безопасно открыть сохранённые данные. Исходная копия оставлена на устройстве.'; }
    return clone(DEFAULTS);
  }

  function saveData() {
    try {
      if (accountWrite) accountWrite();
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      campus?.schedule();
      return true;
    } catch {
      showToast('Не удалось сохранить данные на устройстве.');
      return false;
    }
  }

  function settingsMinutes() {
    return {
      workStart: Math.round(data.settings.workStart * 60),
      workEnd: Math.round(data.settings.workEnd * 60),
      lunchStart: Math.round(data.settings.lunchStart * 60),
      lunchEnd: Math.round(data.settings.lunchEnd * 60)
    };
  }

  function isWorkingDay(value) {
    const day = startOfDay(value).getDay();
    return data.settings.weekends || (day !== 0 && day !== 6);
  }

  function workingCapacityMinutes() {
    const s = settingsMinutes();
    return Math.max(0, (s.workEnd - s.workStart) - Math.max(0, s.lunchEnd - s.lunchStart));
  }

  function priorityLabel(priority) { return priority === 3 ? 'Высокий' : priority === 1 ? 'Низкий' : 'Средний'; }
  function priorityClass(priority) { return priority === 3 ? 'priority-high' : priority === 1 ? 'priority-low' : 'priority-mid'; }
  function deadlineMinutes(task) { return task.deadlineTime ? toMinutes(task.deadlineTime) : 1439; }
  function deadlineTimestamp(task) { return task.deadline ? startOfDay(dateFromKey(task.deadline)).getTime() + deadlineMinutes(task) * 60000 : Infinity; }
  function deadlineLabel(task) {
    if (task.done) return 'Выполнено';
    if (!task.deadline) return 'Без дедлайна';
    const diff = daysBetween(new Date(), dateFromKey(task.deadline));
    const now = Date.now();
    const deadlineAt = deadlineTimestamp(task);
    const time = task.deadlineTime ? ` до ${task.deadlineTime}` : '';
    if (deadlineAt < now) return diff === 0 ? `Просрочено${task.deadlineTime ? ` · ${task.deadlineTime}` : ''}` : `Просрочено · ${Math.abs(diff)}д`;
    if (diff === 0) return `Сегодня${time}`;
    if (diff === 1) return `Завтра${time}`;
    return `До ${shortDate(dateFromKey(task.deadline))}${time}`;
  }
  function scheduleLabel(task) {
    return task.scheduledDate && task.scheduledStart ? `${shortDate(dateFromKey(task.scheduledDate))}, ${task.scheduledStart}` : 'Без времени';
  }
  function getScheduled(date, includeDone = true) {
    const key = typeof date === 'string' ? date : dateKey(date);
    return data.tasks.filter((task) => task.scheduledDate === key && task.scheduledStart && (includeDone || !task.done))
      .sort((a, b) => toMinutes(a.scheduledStart) - toMinutes(b.scheduledStart) || a.title.localeCompare(b.title, 'ru'));
  }
  function getOpenInbox() {
    return data.tasks.filter((task) => !task.done && !task.scheduledDate)
      .sort((a, b) => taskUrgencyScore(a) - taskUrgencyScore(b) || b.priority - a.priority || String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  function getWeekStart(date) {
    const d = startOfDay(date); const day = d.getDay();
    d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
    return d;
  }

  function validatePersistedSlot(task, settingsOverride = data?.settings || DEFAULTS.settings, options = {}) {
    if (!isValidDateKey(task.scheduledDate) || !normalizeTime(task.scheduledStart)) return { ok: false, reason: 'Неполный слот.' };
    const day = dateFromKey(task.scheduledDate);
    const dayOfWeek = day.getDay();
    if (Boolean(settingsOverride.weekends) === false && (dayOfWeek === 0 || dayOfWeek === 6)) return { ok: false, reason: 'Выходной.' };
    if (!options.allowPast && dateFromKey(task.scheduledDate) < startOfDay(new Date()) && !task.done) return { ok: false, reason: 'Дата в прошлом.' };
    const start = toMinutes(task.scheduledStart);
    const s = {
      workStart: Math.round(Number(settingsOverride.workStart) * 60),
      workEnd: Math.round(Number(settingsOverride.workEnd) * 60),
      lunchStart: Math.round(Number(settingsOverride.lunchStart) * 60),
      lunchEnd: Math.round(Number(settingsOverride.lunchEnd) * 60)
    };
    const end = start + task.duration; const buffer = Number(settingsOverride.buffer ?? data.settings.buffer ?? 0); const reservedEnd = end + buffer;
    if (!options.allowPast && !task.done && dateKey(day) === todayKey() && start < nowMinutes()) return { ok: false, reason: 'Время уже прошло.' };
    if (start % 15 !== 0) return { ok: false, reason: 'Некратное время.' };
    if (start < s.workStart || end > s.workEnd || reservedEnd > s.workEnd) return { ok: false, reason: 'За пределами рабочего дня.' };
    if (start < s.lunchEnd && end > s.lunchStart) return { ok: false, reason: 'Перерыв.' };
    if (start < s.lunchEnd && reservedEnd > s.lunchStart) return { ok: false, reason: 'Резерв пересекает перерыв.' };
    if (task.deadline && day > dateFromKey(task.deadline)) return { ok: false, reason: 'Дата позже дедлайна.' };
    if (task.deadline && dateKey(day) === task.deadline && end > deadlineMinutes(task)) return { ok: false, reason: 'После дедлайна.' };
    return { ok: true };
  }

  function taskUrgencyScore(task) {
    const deadline = task.deadline ? deadlineTimestamp(task) : Infinity;
    const overdueLead = taskIsOverdue(task) ? -(10 ** 14) : 0;
    const priorityLead = task.priority === 3 ? -2_000_000 : task.priority === 2 ? -1_000_000 : 0;
    return deadline + priorityLead + overdueLead + Number(task.duration || 0) * 10;
  }

  function validateManualSlot(task, scheduledDate, scheduledStart, duration) {
    if (!scheduledDate || !scheduledStart) return 'Укажи дату и время.';
    const date = parseDateKey(scheduledDate); const today = startOfDay(new Date());
    if (!date) return 'Выбери существующую дату.';
    if (!isWorkingDay(date)) return 'Этот день не входит в рабочие дни.';
    if (date < today) return 'Нельзя поставить задачу в прошлое.';
    if (task.deadline && date > dateFromKey(task.deadline)) return 'Слот позже дедлайна.';
    const start = toMinutes(scheduledStart); const end = start + duration;
    const s = settingsMinutes(); const buffer = Number(data.settings.buffer || 0);
    if (!Number.isFinite(start)) return 'Неверное время.';
    if (start % 15 !== 0) return 'Время должно быть кратно 15 минутам.';
    if (dateKey(date) === todayKey() && start < nowMinutes()) return 'Это время уже прошло.';
    if (start < s.workStart || end > s.workEnd || end + buffer > s.workEnd) return 'Слот выходит за пределы рабочего дня.';
    if (start < s.lunchEnd && end > s.lunchStart) return 'Слот пересекается с перерывом.';
    if (start < s.lunchEnd && end + buffer > s.lunchStart) return 'Резерв после задачи пересекает перерыв.';
    if (task.deadline && dateKey(date) === task.deadline && end > deadlineMinutes(task)) return task.deadlineTime ? `Слот заканчивается позже ${task.deadlineTime}.` : 'Слот заканчивается после дедлайна.';

    const newStart = start; const newEnd = end + buffer;
    const externalBlock = externalCalendarEventsForDate(scheduledDate).find((event) => !event.transparent && newStart < (event.allDay ? 1440 : toMinutes(event.end)) && newEnd > (event.allDay ? 0 : toMinutes(event.start)));
    if (externalBlock) return `В это время занято: ${externalBlock.subject}${externalBlock.calendarName ? ` · ${externalBlock.calendarName}` : ''}.`;
    const conflict = data.tasks.some((other) => {
      if (String(other.id) === String(task.id) || other.done || other.scheduledDate !== scheduledDate || !other.scheduledStart) return false;
      const otherStart = toMinutes(other.scheduledStart);
      const otherEnd = otherStart + other.duration + buffer;
      return newStart < otherEnd && newEnd > otherStart;
    });
    return conflict ? 'На это время уже стоит другая задача.' : '';
  }

  function slotValidationText(task) {
    const date = $('#taskScheduleDate')?.value || ''; const time = $('#taskScheduleTime')?.value || ''; const duration = Number($('#taskDuration')?.value || 0);
    if (!date && !time) return 'Без времени — во входящие.';
    if (!date || !time) return 'Укажи и дату, и время или очисти оба поля.';
    const taskLike = task || { id: editingId || '__new__', deadline: $('#taskDeadline')?.value || null, deadlineTime: $('#taskDeadlineTime')?.value || null };
    const error = validateManualSlot(taskLike, date, time, duration);
    return error || `Свободно · ${time}–${hm(toMinutes(time) + duration)} · резерв ${Number(data.settings.buffer || 0)}м`;
  }

  function completeTask(id) {
    const task = byId(id); if (!task) return;
    const before = {...task};
    if (!task.done) {
      task.done = true;
      task.completedAt = new Date().toISOString();
    } else {
      task.done = false;
      task.completedAt = null;
      const slotStillValid = task.scheduledDate && task.scheduledStart && validatePersistedSlot(task).ok && (task.deadline == null || deadlineTimestamp(task) >= Date.now());
      if (!slotStillValid) {
        task.scheduledDate = null; task.scheduledStart = null;
        task.locked = false;
      }
      // Returning a completed task must not silently change manual/auto mode if the slot is still valid.
    }
    if (!saveData()) { Object.assign(task,before); return; }
    renderAll();
    showToast(task.done ? 'Задача выполнена.' : task.scheduledDate ? 'Задача снова в расписании.' : 'Задача возвращена в план.');
  }

  function deleteTask(id) {
    const before=data.tasks;
    data.tasks=before.filter(t=>String(t.id)!==String(id));
    if(!saveData()){data.tasks=before;return;}
    closeAllModals(); renderAll(); showToast('Задача удалена.');
  }


  function resetAllData() {
    data = clone(DEFAULTS);
    campus?.stop();
    if (!accountWrite) [STORAGE_KEY, ...LEGACY_KEYS].forEach((key) => localStorage.removeItem(key));
    currentDate = startOfDay(new Date()); activeFilter = 'all'; resetFocusTimer(); closeAllModals(); saveData(); renderAll();
    showToast('Данные очищены.');
  }

  function applyTheme() {
    // Tavrimo 12.2.0 adopts one consistent Spotify-inspired dark interface.
    // Legacy theme preferences remain in stored data for safe backup compatibility,
    // but no longer switch the visual system to light mode.
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.dataset.accent=data.settings.accent;
    document.documentElement.dataset.landscape=data.settings.landscape?'on':'off';
  }

  const staleViews = new Set();
  function refreshView(name) {
    if(name==='today') { renderToday(); updateFocusUI(); }
    else if(name==='calendar') renderCalendar();
    else if(name==='tasks') renderTasks();
    staleViews.delete(name);
  }
  function invalidateViews(...names) {
    for(const name of names) {
      if(name===currentView && !drag) refreshView(name);
      else staleViews.add(name);
    }
  }

  function renderAll() {
    staleViews.clear();
    applyTheme(); renderChrome(); renderToday(); renderCalendar(); renderCalendarMode(); renderTasks(); renderProfile(); renderSettings();
    populateFocusTasks(); updateAppVersion(); updateManualHint(); updateFocusUI();
  }

  function renderChrome() {
    $('#headerContext').textContent = ({ today: 'Сегодня', calendar: 'Неделя', tasks: 'Задачи', more: 'Ещё', profile: 'Профиль' }[currentView] || APP_NAME);
    const activeTab = currentView === 'profile' ? 'more' : currentView;
    $$('.tab[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === activeTab));
    $$('.view').forEach((view) => view.classList.toggle('active', view.dataset.view === currentView));
  }


  function dayLoad(date) {
    const tasks = getScheduled(date, false);
    const classes = allCalendarEventsForDate(date);
    const buffer = Number(data.settings.buffer || 0);
    const work = tasks.reduce((sum, task) => sum + task.duration, 0);
    const reserve = tasks.length * buffer;
    const busy=classes.filter(e=>!e.transparent).map(e=>e.allDay?[0,1440]:[toMinutes(e.start),toMinutes(e.end)]);
    const union=spans=>{
      let end=0, minutes=0;
      for (const [a,b] of spans.sort((x,y)=>x[0]-y[0])) {
        minutes+=Math.max(0,b-Math.max(a,end)); end=Math.max(end,b);
      }
      return minutes;
    };
    const classWork=union(busy);
    const occupied=union([...busy,...tasks.map(t=>[toMinutes(t.scheduledStart),toMinutes(t.scheduledStart)+t.duration+buffer])]);
    return { tasks, classes, work, reserve, classWork, occupied };
  }

  function taskIsOverdue(task) {
    return !task.done && Boolean(task.deadline) && deadlineTimestamp(task) < Date.now();
  }


  function clearTaskSchedule(id) {
    const task = byId(id);
    if (!task) return false;
    task.scheduledDate = null; task.scheduledStart = null; task.locked = false;
    saveData(); renderAll();
    return true;
  }

  function getAgendaItemsForDate(date, includeDone = false) {
    const taskItems = getScheduled(date, includeDone).map((task) => ({ kind: 'task', item: task, start: toMinutes(task.scheduledStart), end: toMinutes(task.scheduledStart) + task.duration }));
    const classItems = allCalendarEventsForDate(date).map((event) => ({ kind: 'class', item: event, start: event.allDay ? 0 : toMinutes(event.start), end: event.allDay ? 1440 : toMinutes(event.end) }));
    return [...taskItems, ...classItems].sort((a, b) => a.start - b.start || a.end - b.end || (a.kind === 'class' ? -1 : 1));
  }

  function getNextAgendaItem(date = currentDate) {
    const items = getAgendaItemsForDate(date, false);
    if (!items.length) return null;
    const key = typeof date === 'string' ? date : dateKey(date);
    if (key !== todayKey()) return items[0];
    const now = nowMinutes();
    return items.find((entry) => now >= entry.start && now < entry.end) || items.find((entry) => entry.start >= now) || null;
  }

  function getNextUpTask(date = currentDate) {
    const next = getNextAgendaItem(date);
    return next?.kind === 'task' ? next.item : null;
  }

  function getPlanHealth() {
    const open = data.tasks.filter((task) => !task.done);
    const overdue = open.filter(taskIsOverdue).length;
    const inbox = open.filter((task) => !task.scheduledDate).length;
    const next7 = Array.from({ length: 7 }, (_, index) => addDays(startOfDay(new Date()), index));
    const overloaded = next7.filter((day) => {
      if (!isWorkingDay(day)) return false;
      const load = dayLoad(day);
      return load.occupied > workingCapacityMinutes();
    }).length;
    const due48h = open.filter((task) => task.deadline && deadlineTimestamp(task) >= Date.now() && deadlineTimestamp(task) <= Date.now() + 48 * 3600000).length;
    return { open: open.length, overdue, inbox, overloaded, due48h };
  }

  function formatImportedAt(value) {
    if (!value) return 'Календарь ещё не добавлен.';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Календарь ещё не добавлен.';
    return `Обновлено ${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} в ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function renderCalendarMode() { /* unified local Week view */ }

  function isIcsScheduleFile(file) {
    const name = String(file?.name || '').toLowerCase();
    const type = String(file?.type || '').toLowerCase();
    return name.endsWith('.ics') || type === 'text/calendar' || type === 'application/ics' || type === 'application/calendar+json';
  }

  function handleSettingsImportFile(file) {
    if (!file) return;
    if (isIcsScheduleFile(file)) importUniversityIcs(file);
    else importData(file);
  }

  function importUniversityIcs(file) { importExternalCalendarFile(file); }

  function openUniversityEvent(id) {
    const event = anyCalendarEventById(id); if (!event) return;
    selectedUniversityEventId = String(id);
    $('#universityEventKicker').textContent = event.calendarKind === 'external' ? event.calendarName || 'КАЛЕНДАРЬ' : event.type || 'ПАРА';
    $('#universityEventTitle').textContent = event.subject;
    $('#universityEventDetails').innerHTML = `\n      <div><span>Дата</span><strong>${escapeHtml(longDate(dateFromKey(event.date)))}</strong></div>\n      <div><span>Время</span><strong>${event.allDay ? 'Весь день' : `${escapeHtml(event.start)}–${escapeHtml(event.end)} · ${formatDuration(toMinutes(event.end)-toMinutes(event.start))}`}</strong></div>\n      ${event.teacher ? `<div><span>Преподаватель</span><strong>${escapeHtml(event.teacher)}</strong></div>` : ''}\n      ${event.room ? `<div><span>Аудитория</span><strong>${escapeHtml(event.room)}</strong></div>` : ''}\n      ${event.note ? `<div class="uni-detail-note"><span>Примечание</span><small>${escapeHtml(event.note).slice(0, 400)}</small></div>` : ''}`;
    openModal('universityEventBackdrop');
  }

  function addTaskFromUniversityEvent(id) {
    const event = anyCalendarEventById(id); if (!event) return;
    closeModal('universityEventBackdrop');
    openTaskSheet(null, {
      title: `Подготовиться к «${event.subject}»`,
      category: 'Учёба',
      deadline: event.date,
      deadlineTime: event.allDay ? null : event.start,
      note: `К событию: ${event.subject}${event.teacher ? ` · ${event.teacher}` : ''}${event.room ? ` · ${event.room}` : ''}`,
      linkedUniversityEventId: event.id
    });
  }

  // Combine calendar and scheduled work without assuming that all events are classes.
  function upcomingRows(limitDay) {
    const rows=[];
    const first=todayKey(),minute=nowMinutes();
    for(const c of data.externalCalendars) if(c.enabled) for(const e of c.events){
      if(e.date<first || (limitDay && e.date>limitDay) || (e.date===first&&!e.allDay&&toMinutes(e.end)<=minute)) continue;
      rows.push({date:e.date,start:e.allDay?0:toMinutes(e.start),end:e.allDay?1440:toMinutes(e.end),
        title:e.subject,room:e.room,kind:'class',allDay:e.allDay,lesson:c.id==='campus',item:e});
    }
    for(const t of data.tasks){
      if(t.done||!t.scheduledDate||!t.scheduledStart||t.scheduledDate<first||(limitDay&&t.scheduledDate>limitDay)) continue;
      const start=toMinutes(t.scheduledStart), end=start+t.duration;
      if(t.scheduledDate===first && end<=minute) continue;
      rows.push({date:t.scheduledDate,start,end,title:t.title,kind:'task',item:t});
    }
    return rows.sort((a,b)=>a.date.localeCompare(b.date)||Number(!!a.allDay)-Number(!!b.allDay)||a.start-b.start||a.end-b.end);
  }

  function publishWidgets(force=false) {
    if(!window.updateWidgets) return;
    const rows=upcomingRows(dateKey(addDays(new Date(),7))).slice(0,200);
    window.updateWidgets(rows.map(r=>{
      const day=dateFromKey(r.date);
      const ms=m=>new Date(day.getFullYear(),day.getMonth(),day.getDate(),0,m).getTime();
      return {title:r.title,room:r.room||'',lesson:!!r.lesson,allDay:!!r.allDay,start:ms(r.start),end:ms(r.end)};
    }),force,campusCalendar()?.campus?.id||"");
  }

  function renderNext(isToday,key) {
    const next=isToday && upcomingRows()[0];
    const card=$('#nextClassCard'),button=$('#nextClassOpenBtn');
    card.classList.toggle('hidden',!next);
    button.onclick=null;
    if(!next) return;
    const now=nowMinutes(),same=next.date===key,live=same&&!next.allDay&&next.start<=now;
    const delta=live?next.end-now:next.start-now;
    const label=!same?shortDate(dateFromKey(next.date)):next.allDay?'Сегодня':live?
      'Осталось '+formatDuration(delta):'Через '+formatDuration(delta);
    card.classList.toggle('live',live);
    $('#nextClassCard .next-class-time span').textContent=label;
    $('#nextClassTime').textContent=next.allDay?'Весь день':hm(next.start)+'–'+hm(next.end);
    $('#nextClassTitle').textContent=next.title;
    $('#nextClassMeta').textContent=(next.kind==='task'?[next.item.category,formatDuration(next.item.duration)]:
      [next.room,next.item.teacher,next.lesson?next.item.type:next.item.calendarName]).filter(Boolean).join(' · ');
    button.onclick=()=>next.kind==='task'?openTaskSheet(next.item.id):openUniversityEvent(next.item.id);
    button.setAttribute('aria-label','Открыть · '+next.title);
  }

  function matchingEvents(query) {
    const fold=s=>String(s).toLowerCase().replace(/ё/g,'е');
    const words=fold(query).trim().split(/\s+/);
    const matches=data.externalCalendars.filter(c=>c.enabled).flatMap(c=>c.events).filter(e=>{
      const text=fold([e.subject,e.room,e.teacher,e.type,e.note,e.calendarName,e.date].join(' '));
      return words.every(w=>text.includes(w));
    });
    const today=todayKey();
    return matches.sort((a,b)=>Number(a.date<today)-Number(b.date<today)||
      (a.date<today?b.date.localeCompare(a.date):a.date.localeCompare(b.date))||a.start.localeCompare(b.start));
  }
  let searchLimit=30;
  function showMatches() {
    const q=$('#scheduleQuery').value.trim(), results=$('#scheduleResults');
    results.hidden=!q;
    $('#calendarPlanPanel').hidden=!!q;
    $('#weekControls').hidden=!!q;
    if(!q){results.replaceChildren();return;}
    const hits=matchingEvents(q);
    results.innerHTML='<p class="found-count">Найдено · '+hits.length+'</p>'+hits.slice(0,searchLimit).map(e=>
      `<button class="match-event" data-match="${escapeHtml(e.id)}" data-date="${e.date}">
       <span>${escapeHtml(shortDate(dateFromKey(e.date)))}<small>${e.allDay?'Весь день':escapeHtml(e.start)}</small></span>
       <span>${escapeHtml(e.subject)}<small>${escapeHtml([e.room,e.teacher,e.calendarName].filter(Boolean).join(' · '))}</small></span>
       </button>`).join('')+(hits.length>searchLimit?'<button type="button" class="secondary-button wide" data-more>Показать ещё</button>':'');
  }
  let moving=false,moveId='',drag=null;
  function renderMove(monday){
    $('#movePanel').hidden=!moving;
    $('#showPlanner').setAttribute('aria-pressed',String(moving));
    $('#moveStatus').textContent='';
    if(!moving)return;
    const day=dateKey(currentDate);
    $('#moveDays').innerHTML=Array.from({length:7},(_,i)=>{
      const d=addDays(monday,i);
      return `<button data-move-date="${dateKey(d)}" aria-pressed="${day===dateKey(d)}"><small>${weekdayShort(d)}</small>${d.getDate()}</button>`;
    }).join('');
    const open=data.tasks.filter(t=>!t.done);
    const task=open.find(t=>t.id===moveId)||open.find(t=>t.scheduledDate===day)||open[0];
    const box=$('#moveContents');
    if(!task){box.innerHTML=emptyState('Нет открытых задач','Добавь задачу через «+».');return;}
    moveId=task.id;
    const chunks=[];
    const {workStart,workEnd}=settingsMinutes();
    for(let i=workStart;i<workEnd;i+=15){
      const time=hm(i);
      const error=validateManualSlot(task,day,time,task.duration);
      const here=task.scheduledDate===day && task.scheduledStart===time;
      chunks.push(`<button data-slot="${time}" aria-pressed="${here}" aria-disabled="${!!error}" title="${escapeHtml(error||time)}">${time}</button>`);
    }
    const campus=campusCalendar()?.campus;
    box.innerHTML=`<label for="movePick">Выбери задачу</label><select id="movePick">${open.map(t=>`<option value="${escapeHtml(t.id)}" ${t===task?'selected':''}>${escapeHtml(t.title)} · ${formatDuration(t.duration)}</option>`).join('')}</select>
      <div class="moveAnchor"><div id="dragCard"><span aria-hidden="true">⠿</span><div><strong>${escapeHtml(task.title)}</strong><small>${task.scheduledDate?shortDate(dateFromKey(task.scheduledDate))+' · '+task.scheduledStart:'Без времени'} · ${formatDuration(task.duration)}</small></div></div></div>
      <p>Перетащи карточку или выбери время.</p>
      ${campus&&!campus.known[day]?'<p>Расписание вуза на этот день ещё неизвестно.</p>':''}
      <div id="moveGrid">${chunks.join('')}</div>`;
    box.querySelector('select').onchange=e=>{moveId=e.target.value;renderMove(monday);};
  }
  function placeTask(id,day,time){
    const task=byId(id);
    if(!task || task.done)return 'Задача больше недоступна.';
    const reason=validateManualSlot(task,day,time,task.duration);
    if(reason)return reason;
    const before={...task};
    Object.assign(task,{scheduledDate:day,scheduledStart:time,locked:true});
    if(!saveData()){Object.assign(task,before);return 'Перенос не сохранён.';}
    return '';
  }
  function finishMove(time){
    const reason=placeTask(moveId,dateKey(currentDate),time);
    if(!reason)renderAll();
    const text=reason||'Запланировано на '+shortDate(currentDate)+' в '+time;
    $('#moveStatus').textContent=text;
    showToast(text);
  }
  function cancelDrag(){
    if(!drag)return;
    drag.slot?.classList.remove('over');
    cancelAnimationFrame(drag.frame);
    drag.ghost?.remove();
    drag=null;
  }
  function bindMove(){
    $('#showPlanner').onclick=()=>{moving=true;weekList=false;renderCalendar();};
    $('#moveDays').onclick=e=>{
      const day=e.target.closest('[data-move-date]')?.dataset.moveDate;
      if(day)updateDateFromInput(day);
    };
    const box=$('#moveContents');
    box.onclick=e=>{
      const slot=e.target.closest('[data-slot]');
      if(slot)finishMove(slot.dataset.slot);
    };
    box.onpointerdown=e=>{
      const card=e.target.closest('#dragCard');
      if(!card || !e.isPrimary || e.button!==0)return;
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      const ghost=document.createElement('span');
      ghost.className='dragGhost';
      ghost.textContent=byId(moveId).title;
      document.body.append(ghost);
      drag={id:e.pointerId,task:moveId,date:dateKey(currentDate),ghost};
      box.onpointermove(e);
      const scroll=()=>{
        if(!drag)return;
        const dy=drag.y>innerHeight-115?9:drag.y<86?-9:0;
        if(dy){
          window.scrollBy(0,dy);
          highlightSlot();
        }
        drag.frame=requestAnimationFrame(scroll);
      };
      drag.frame=requestAnimationFrame(scroll);
    };
    box.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      drag.ghost.style.transform='translate('+e.clientX+'px,'+e.clientY+'px) translate(-50%,-125%)';
      drag.x=e.clientX;drag.y=e.clientY;
      highlightSlot();
    };
    function highlightSlot(){
      drag.slot?.classList.remove('over');
      drag.slot=document.elementFromPoint(drag.x,drag.y)?.closest('[data-slot]');
      drag.slot?.classList.add('over');
    };
    box.onpointerup=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      box.onpointermove(e);
      const time=drag.slot?.dataset.slot;
      const valid=drag.date===dateKey(currentDate)&&drag.task===moveId;
      cancelDrag();
      if(time&&valid)finishMove(time);
    };
    box.onlostpointercapture=box.onpointercancel=cancelDrag;
    window.addEventListener('blur',cancelDrag);
  }

  let weekList=false;
  function renderOverview(monday) {
    renderMove(monday);
    $('#wholeWeek').hidden=!weekList;
    $('#oneDay').hidden=weekList||moving;
    $('#showOneDay').setAttribute('aria-pressed',String(!weekList&&!moving));
    $('#showWholeWeek').setAttribute('aria-pressed',String(weekList));
    if(!weekList){$('#wholeWeek').replaceChildren();return;}
    const c=campusCalendar()?.campus;
    $('#wholeWeek').innerHTML=Array.from({length:7},(_,i)=>{
      const day=addDays(monday,i),key=dateKey(day),entries=getAgendaItemsForDate(day,true);
      const rows=entries.map(({kind,item,start,end})=>{
        const isTask=kind==='task';
        return `<button class="week-entry ${isTask?'work':''}" ${isTask?'data-edit-task':'data-open-uni-event'}="${escapeHtml(item.id)}">
          <span>${item.allDay?'Весь день':hm(start)}<small>${item.allDay?'':hm(end)}</small></span>
          <span>${escapeHtml(isTask?item.title:item.subject)}<small>${escapeHtml(isTask?(item.done?'Готово':item.category):[item.room,item.teacher].filter(Boolean).join(' · '))}</small></span></button>`;
      }).join('');
      return `<section class="week-group"><button class="week-heading" data-show-date="${key}">${escapeHtml(longDate(day))}<small>${formatDuration(dayLoad(day).occupied)} ›</small></button>${rows}${c&&!c.known[key]?'<p>Нет данных вуза</p>':!entries.length?'<p>Нет планов</p>':''}</section>`;
    }).join('');
  }

  function bindAgenda() {
    bindMove();bindHabits();
    $('#moreStats').onclick=$('#dailyPulse').onclick=renderInsights;
    $('#statsRange').onclick=e=>{if(e.target.dataset.range)drawReport(Number(e.target.dataset.range));};
    $('#scheduleQuery').oninput=()=>{searchLimit=30;showMatches();};
    $('#scheduleResults').onclick=e=>{
      if(e.target.closest('[data-more]')){searchLimit+=30;showMatches();return;}
      const hit=e.target.closest('[data-match]');
      if(!hit) return;
      $('#scheduleQuery').value='';
      moving=false;weekList=false;
      updateDateFromInput(hit.dataset.date);
      openUniversityEvent(hit.dataset.match);
    };
    $('#showWholeWeek').onclick=()=>{moving=false;weekList=true;renderCalendar();};
    $('#showOneDay').onclick=()=>{moving=false;weekList=false;renderCalendar();};
    $('#wholeWeek').onclick=e=>{
      const date=e.target.closest('[data-show-date]');
      if(date){weekList=false;updateDateFromInput(date.dataset.showDate);window.scrollTo(0,0);}
      else handleDelegatedActions(e);
    };
    $('#goToday').onclick=()=>updateDateFromInput(todayKey());
    for(const id of ['dayRail','weekStrip']){
      let start;
      const rail=$('#'+id);
      rail.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null;},{passive:true});
      rail.addEventListener('touchend',e=>{
        if(!start||e.touches.length) return;
        const dx=e.changedTouches[0].clientX-start.clientX,dy=e.changedTouches[0].clientY-start.clientY;
        start=null;
        if(Math.abs(dx)>48 && Math.abs(dx)>Math.abs(dy)*1.8) updateDateFromInput(dateKey(addDays(currentDate,dx<0?7:-7)));
      },{passive:true});
    }
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)publishWidgets(true);});
  }

  function renderToday() {
    const key = dateKey(currentDate); const load = dayLoad(key); const inbox = getOpenInbox();
    const capacity = workingCapacityMinutes(); const pctRaw = capacity ? Math.round((load.occupied / capacity) * 100) : 0; const pct = Math.min(100, Math.max(0, pctRaw));
    const isToday = key === todayKey(); const working = isWorkingDay(currentDate);
    const classes = allCalendarEventsForDate(currentDate); const tasks = getScheduled(currentDate, true);
    renderPulse(key,load);
    renderRail(key);
    $('#todayEyebrow').textContent = isToday?getGreeting(new Date().getHours(),data.settings.displayName):'Выбранный день';
    $('#todayTitle').textContent = new Intl.DateTimeFormat('ru-RU',{weekday:'long'}).format(currentDate);
    const c=campusCalendar()?.campus;
    const conflict=tasks.some(t=>!t.done && calendarConflict(key,toMinutes(t.scheduledStart),toMinutes(t.scheduledStart)+t.duration));
    $('#todaySubtitle').textContent = conflict?'Задача пересекается с событием':c && !c.known[key]?'Нет расписания вуза':load.occupied?formatDuration(load.occupied)+' в плане':'Пока нет планов';
    $('#todayDateText').textContent = shortDate(currentDate);
    const phase=new Date().getHours();
    $('#dayCover').dataset.phase=phase<6||phase>=21?'night':phase<12?'dawn':phase<17?'day':'dusk';
    $('#todayScheduleTitle').textContent = 'План дня';
    $('#todayClassCount').textContent = String(classes.length+tasks.length);
    $('#focusValue').closest('.compact-load-card').hidden=!load.occupied;
    $('#focusValue').textContent = `${pct}%`; $('#focusRingValue').textContent = `${pct}%`;
    $('#focusLabel').textContent = formatDuration(load.occupied)+' занято из '+formatDuration(capacity);
    $('#focusProgress').style.width = `${pct}%`; $('#focusRing').style.setProperty('--ring-pct', `${pct * 3.6}deg`);
    $('#focusProgress').dataset.over = pctRaw > 100 ? 'true' : 'false'; $('#focusRing').dataset.over = pctRaw > 100 ? 'true' : 'false';
    $('#dayStatusText').textContent = !working ? 'ВЫХОДНОЙ' : pctRaw > 100 ? 'ПЕРЕГРУЗ' : classes.length || tasks.length ? 'ПЛАН ДНЯ' : 'СВОБОДНЫЙ ДЕНЬ';
    $('#statusDot').dataset.state = !working ? 'off' : pctRaw > 100 ? 'over' : classes.length || tasks.length ? 'on' : 'idle';

    renderNext(isToday,key);
    publishWidgets();
    $('#goToday').hidden=isToday;
    const timeline=getAgendaItemsForDate(currentDate,true);
    $('#todayScheduleTimeline').innerHTML = timeline.length ? timeline.map((entry) => entry.kind === 'class' ? renderHomeUniversityEvent(entry.item) : renderHomeTask(entry.item)).join('') : emptyState(c&&!c.known[key]?'Расписание пока недоступно':'День свободен', 'Добавь задачу через «+».');
    $('.schedule-primary-section').hidden = !timeline.length && inbox.length>0 && isToday && !(c&&!c.known[key]);
    $('#inboxSection').hidden=!inbox.length;
    $('#inboxCount').textContent = String(inbox.length);
    $('#todayInbox').innerHTML = inbox.length ? inbox.slice(0, 8).map(renderInboxRow).join('') : emptyState('Входящих задач нет.', 'Все открытые задачи уже имеют ручное время.');
  }

  function renderHomeUniversityEvent(event) {
    const meta = [event.calendarId==='campus' ? event.type : event.calendarKind === 'external' ? event.calendarName : event.type, event.teacher, event.room].filter(Boolean).join(' · ');
    return `<div class="home-schedule-row university" data-home-uni="${escapeHtml(event.id)}"><button class="home-schedule-main" data-open-uni-event="${escapeHtml(event.id)}" type="button"><span class="home-time"><strong>${event.allDay ? 'Весь день' : escapeHtml(event.start)}</strong><small>${event.allDay ? '' : escapeHtml(event.end)}</small></span><span class="home-schedule-copy"><strong>${escapeHtml(event.subject)}</strong><small>${escapeHtml(meta || 'Событие')}</small></span><span class="home-chevron">›</span></button><button class="home-schedule-add" data-add-task-uni="${escapeHtml(event.id)}" type="button" aria-label="Добавить задачу к событию">+</button></div>`;
  }

  function renderHomeTask(task) {
    return `<button class="home-schedule-row task" data-edit-task="${escapeHtml(task.id)}" type="button"><span class="home-time"><strong>${escapeHtml(task.scheduledStart)}</strong><small>${escapeHtml(scheduleEnd(task))}</small></span><span class="home-schedule-copy"><strong>${escapeHtml(task.title)}</strong><small>${formatDuration(task.duration)} · ${escapeHtml(task.category)}${task.done ? ' · готово' : ''}</small></span><span class="home-chevron">›</span></button>`;
  }

  function renderHomeTaskCompact(task) { return renderHomeTask(task); }

  function scheduleEnd(task) { return hm(toMinutes(task.scheduledStart) + task.duration); }
  function renderAgendaUniversityCard(event) {
    const meta = [event.type, event.teacher, event.room].filter(Boolean).join(' · ');
    return `<button class="agenda-card university" data-open-uni-event="${escapeHtml(event.id)}" type="button"><span class="agenda-time"><strong>${escapeHtml(event.start)}</strong><small>${escapeHtml(event.end)}</small></span><span class="agenda-main"><strong class="agenda-title">${escapeHtml(event.subject)}</strong><small class="agenda-meta">${escapeHtml(meta || 'Пара')}</small></span><span class="chevron">›</span></button>`;
  }

  function renderAgendaCard(task) {
    return `<button class="agenda-card manual" data-edit-task="${escapeHtml(task.id)}" type="button"><span class="agenda-time">${escapeHtml(task.scheduledStart)}<small>${escapeHtml(scheduleEnd(task))}</small></span><span class="agenda-main"><strong class="agenda-title">${escapeHtml(task.title)}</strong><small class="agenda-meta">${formatDuration(task.duration)} · ${escapeHtml(task.category)} · ${escapeHtml(deadlineLabel(task))}</small></span><span class="chevron">›</span></button>`;
  }
  function renderInboxRow(task) {
    return `<div class="inbox-row"><button class="task-check" data-toggle-task="${escapeHtml(task.id)}" type="button" aria-label="Отметить выполненной">✓</button><button class="row-main" data-edit-task="${escapeHtml(task.id)}" type="button"><strong class="inbox-title">${escapeHtml(task.title)}</strong><small class="inbox-meta">${deadlineLabel(task)} · ${formatDuration(task.duration)} · ${priorityLabel(task.priority)}${taskIsOverdue(task) ? ' · нужен перенос' : ''}</small></button></div>`;
  }
  function emptyState(title, subtitle) { return `<div class="empty-card"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(subtitle)}</span></div>`; }

  function renderCalendar() {
    const monday = getWeekStart(currentDate);
    renderOverview(monday); showMatches();
    $('#weekRange').textContent = `${shortDate(monday)} — ${shortDate(addDays(monday, 6))}`;
    $('#weekStrip').innerHTML = Array.from({ length: 7 }, (_, index) => {
      const day = addDays(monday, index); const key = dateKey(day); const count = getAgendaItemsForDate(key, false).length;
      const load = dayLoad(day); const cap = workingCapacityMinutes(); const pct = cap ? Math.min(100, Math.round(load.occupied / cap * 100)) : 0;
      return `<button class="week-day ${key === dateKey(currentDate) ? 'active' : ''} ${key === todayKey() ? 'today' : ''} ${count ? 'has-task' : ''}" data-day="${key}" type="button"><span class="dow">${escapeHtml(weekdayShort(day))}</span><span class="num">${day.getDate()}</span><span class="load-mini"><span style="width:${Math.min(100,pct)}%"></span></span></button>`;
    }).join('');
    const load = dayLoad(currentDate); const pctRaw = workingCapacityMinutes() ? Math.round((load.occupied / workingCapacityMinutes()) * 100) : 0;
    $('#calendarDateLabel').textContent = dateKey(currentDate) === todayKey() ? 'Сегодня' : longDate(currentDate);
    $('#calendarLoadLabel').textContent = formatDuration(load.occupied)+' занято · '+(load.tasks.length+load.classes.length)+' '+formatCount(load.tasks.length+load.classes.length,'запись','записи','записей');
    $('#calendarLoadValue').textContent = `${Math.min(100, Math.max(0, pctRaw))}%`;
    const agenda = getAgendaItemsForDate(currentDate, true);
    const unknown=campusCalendar()?.campus && !campusCalendar().campus.known[dateKey(currentDate)];
    $('#calendarAgenda').innerHTML = agenda.length ? agenda.map((entry) => entry.kind === 'class' ? renderCalendarUniversityBlock(entry.item) : `<button class="calendar-block" data-edit-task="${escapeHtml(entry.item.id)}" type="button"><span class="calendar-time">${escapeHtml(entry.item.scheduledStart)}<small>${escapeHtml(scheduleEnd(entry.item))}</small></span><span class="calendar-slot manual ${entry.item.done ? 'done' : ''} ${taskIsOverdue(entry.item) ? 'overdue' : ''}"><strong>${escapeHtml(entry.item.title)}</strong><small>${formatDuration(entry.item.duration)} · ${escapeHtml(deadlineLabel(entry.item))}${entry.item.category ? ` · ${escapeHtml(entry.item.category)}` : ''}</small></span></button>`).join('') : emptyState(unknown?'Нет расписания вуза':'Нет событий и задач.', 'Выбери день или нажми «+».');
  }

  function renderCalendarUniversityBlock(event) {
    return `<button class="calendar-block university" data-open-uni-event="${escapeHtml(event.id)}" type="button"><span class="calendar-time">${event.allDay ? 'Весь день' : escapeHtml(event.start)}<small>${event.allDay ? '' : escapeHtml(event.end)}</small></span><span class="calendar-slot university"><strong>${escapeHtml(event.subject)}</strong><small>${escapeHtml([event.calendarId==='campus' ? event.type : event.calendarKind === 'external' ? event.calendarName : event.type, event.teacher, event.room].filter(Boolean).join(' · ') || 'Пара')}</small></span></button>`;
  }

  function taskMatches(task, query, filter, day) {
    if (filter==='today' && (task.done || (task.scheduledDate!==day && task.deadline!==day))) return false;
    const fold = text=>text.toLowerCase().replace(/ё/g,'е');
    const text=fold([task.title,task.note,task.category].join(' '));
    return fold(query).trim().split(/\s+/).every(word=>text.includes(word));
  }
  function renderTasks() {
    const search = ($('#taskSearch')?.value || '').trim();
    const day=todayKey();
    const tasks = data.tasks.filter((task) => {
      const matchesFilter = activeFilter === 'today' || activeFilter === 'all' || (activeFilter === 'open' && !task.done) || (activeFilter === 'planned' && !task.done && !!task.scheduledDate) || (activeFilter === 'due' && !task.done && !!task.deadline) || (activeFilter === 'inbox' && !task.done && !task.scheduledDate) || (activeFilter === 'overdue' && taskIsOverdue(task)) || (activeFilter === 'done' && task.done);
      return matchesFilter && taskMatches(task,search,activeFilter,day);
    }).sort((a, b) => { if (a.done !== b.done) return a.done ? 1 : -1; return taskUrgencyScore(a) - taskUrgencyScore(b) || b.priority - a.priority; });
    const open = data.tasks.filter((task) => !task.done).length;
    const inbox=getOpenInbox().length;
    $('#taskCounts').innerHTML=[['inbox','Без времени',inbox],['planned','В плане',open-inbox],['done','Готово',data.tasks.length-open]].map(([key,title,n])=>
      `<button data-quick="${key}" aria-pressed="${activeFilter===key}"><b>${n}</b>${title}</button>`).join('');
    $('#taskSummary').textContent = `${open} ${formatCount(open, 'открытая задача', 'открытые задачи', 'открытых задач')}`;
    const filtered=!!search || activeFilter!=='all';
    $('#clearLens').hidden=!filtered;
    $$('#taskLens [data-quick]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.quick===activeFilter)));
    if(filtered) $('#taskSummary').textContent='Найдено · '+tasks.length;
    $('#filterCount').textContent = ['due','open'].includes(activeFilter) ? '· '+filterLabel(activeFilter) : '';
    $('#filterButton').setAttribute('aria-label','Фильтр · '+filterLabel(activeFilter));
    $$('#filterPopover button').forEach((button) => button.classList.toggle('active', button.dataset.filter === activeFilter));
    $('#allTaskList').innerHTML = tasks.length ? tasks.map(renderTaskRow).join('') : emptyState(filtered ? 'Нет совпадений' : 'Задач пока нет.', filtered ? 'Измени поиск или сбрось фильтры.' : 'Добавь первую задачу через +.');
  }
  function filterLabel(filter) { return ({ today:'сегодня', open: 'открытые', planned: 'в плане', due: 'с дедлайном', inbox: 'без времени', overdue: 'просроченные', done: 'готово' }[filter] || 'все'); }
  function renderTaskRow(task) {
    const priority = priorityLabel(task.priority); const deadline = deadlineLabel(task); const schedule = scheduleLabel(task);
    const status = task.done ? 'Готово' : taskIsOverdue(task) ? 'Нужен перенос' : schedule;
    const linkedClass = task.linkedUniversityEventId && anyCalendarEventById(task.linkedUniversityEventId) ? 'К событию календаря' : '';
    const move=task.done?'':`<button class="toPlanner" data-plan-task="${escapeHtml(task.id)}" aria-label="Выбрать время для задачи ${escapeHtml(task.title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></button>`;
    return `<div class="task-row ${task.done ? 'done' : ''}"><button class="task-check ${task.done ? 'done' : ''}" data-toggle-task="${escapeHtml(task.id)}" type="button" aria-label="${task.done ? 'Вернуть в работу' : 'Выполнить'}">${task.done ? '✓' : ''}</button><button class="task-main" data-edit-task="${escapeHtml(task.id)}" type="button"><strong class="task-title">${escapeHtml(task.title)}</strong><span class="task-badges"><span class="badge ${priorityClass(task.priority)}">${escapeHtml(priority)}</span><span class="badge">${escapeHtml(formatDuration(task.duration))}</span>${task.deadline && !task.done ? `<span class="badge">${escapeHtml(deadline)}</span>` : ''}<span class="badge">${escapeHtml(status)}</span>${linkedClass ? `<span class="badge">${escapeHtml(linkedClass)}</span>` : ''}</span></button>${move}</div>`;
  }

  function calendarFileFingerprint(fileName, calendarName) {
    return `file:${String(fileName || '').trim().toLowerCase()}|${String(calendarName || '').trim().toLowerCase()}`;
  }

  function upsertExternalCalendar(calendar) {
    const existingIndex = data.externalCalendars.findIndex((item) => item.id === calendar.id);
    if (existingIndex >= 0) data.externalCalendars[existingIndex] = calendar;
    else {
      if (data.externalCalendars.length >= 20) throw new Error('Можно подключить не более 20 календарей.');
      data.externalCalendars.push(calendar);
    }
    data.externalCalendars = normalizeExternalCalendars(data.externalCalendars);
    repairAndPersist(); saveData(); renderAll();
    return calendar;
  }

  function importExternalCalendarFile(file) {
    if (!file || !String(file.name || '').toLowerCase().endsWith('.ics')) { showToast('Выбери файл календаря с расширением .ics.'); return; }
    if (file.size > 5_000_000) { showToast('Файл календаря слишком большой (лимит 5 МБ).'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseExternalCalendarIcs(String(reader.result || ''));
        const name = parsed.calendarName || String(file.name).replace(/\.ics$/i, '').slice(0, 100) || 'Импортированный календарь';
        const id = `file-${hashString(calendarFileFingerprint(file.name, parsed.calendarName))}`;
        const events = parsed.events.map((event, index) => normalizeExternalCalendarEvent({ ...event, id: `${id}-${event.id}` }, id, name, index, new Set())).filter(Boolean);
        if (!events.length) throw new Error('Не удалось распознать события в этом календаре.');
        const prior = data.externalCalendars.find((item) => item.id === id);
        upsertExternalCalendar({ id, name, provider: 'ics', sourceType: 'file', feedUrl: '', enabled: prior?.enabled !== false, color: prior?.color || '#539df5', importedAt: new Date().toISOString(), lastSyncAt: new Date().toISOString(), syncError: '', events });
        showToast(`Календарь «${name}» импортирован: ${events.length} событий.`);
      } catch (error) { showToast(error?.message || 'Не удалось импортировать календарь.'); }
    };
    reader.onerror = () => showToast('Не удалось прочитать файл календаря.');
    reader.readAsText(file, 'UTF-8');
  }

  async function fetchExternalCalendarFeed() {
    throw new Error('Ссылки календарей отключены. Импортируй локальный .ics-файл.');
  }
  async function addExternalCalendarFeed() { showToast('Выбери файл .ics.'); return false; }
  async function refreshExternalCalendar() { return false; }
  async function refreshExternalCalendars() { return false; }
  function scheduleExternalCalendarSync() { return false; }

  function renderSettings() {
    $('#workStartInput').value = hm(data.settings.workStart * 60); $('#workEndInput').value = hm(data.settings.workEnd * 60);
    $('#lunchStartInput').value = hm(data.settings.lunchStart * 60); $('#lunchEndInput').value = hm(data.settings.lunchEnd * 60);
    $('#bufferInput').value = String(data.settings.buffer); $('#blockInput').value = String(data.settings.focusLength);
    $('#weekendsInput').checked = data.settings.weekends; $('#appearanceInput').value=data.settings.accent; $('#landscapeInput').checked=data.settings.landscape;
  }


  function renderProfile() {
    const avatar = String(data.profile?.avatarDataUrl || '');
    const avatarEl = $('#profileAvatar');
    if (!avatarEl) return;
    const name = String(data.settings.displayName || '').trim();
    const initials = name ? name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() : 'TV';
    avatarEl.innerHTML = avatar ? `<img src="${escapeHtml(avatar)}" alt="Аватар профиля" />` : `<span aria-hidden="true">${escapeHtml(initials)}</span>`;
    const nameInput = $('#profileNameInput');
    if (nameInput) nameInput.value = name;
    const removeButton = $('#profileRemoveAvatarBtn');
    if (removeButton) removeButton.hidden = !avatar;
    const label = $('#profileNamePreview');
    if (label) label.textContent = name || 'Имя ещё не указано';
  }

  function saveProfileName() {
    const nextName = String($('#profileNameInput')?.value || '').trim().replace(/[<>\r\n]/g, '').slice(0, 40);
    const previous = data;
    data = { ...data, settings: { ...data.settings, displayName: nextName } };
    if (!saveData()) { data = previous; renderProfile(); return false; }
    renderAll();
    showToast('Профиль сохранён.');
    return true;
  }

  async function compressProfileAvatar(file) {
    if (!file || !String(file.type || '').startsWith('image/')) throw new Error('Выбери файл изображения.');
    if (Number(file.size || 0) > 10_000_000) throw new Error('Изображение слишком большое (лимит исходного файла — 10 МБ).');
    const source = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
      reader.readAsDataURL(file);
    });
    const image = await new Promise((resolve, reject) => {
      const preview = new Image();
      preview.onload = () => resolve(preview);
      preview.onerror = () => reject(new Error('Не удалось открыть изображение.'));
      preview.src = source;
    });
    const size = 320;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Браузер не поддерживает обработку изображения.');
    const width = image.naturalWidth || image.width; const height = image.naturalHeight || image.height;
    const side = Math.min(width, height);
    if (!side) throw new Error('В изображении нет доступных пикселей.');
    const sx = Math.floor((width - side) / 2); const sy = Math.floor((height - side) / 2);
    context.drawImage(image, sx, sy, side, side, 0, 0, size, size);
    let output = canvas.toDataURL('image/jpeg', 0.78);
    if (output.length > 400_000) output = canvas.toDataURL('image/jpeg', 0.62);
    if (output.length > 400_000) throw new Error('Не удалось сжать фото до 300 КБ. Выбери изображение попроще.');
    return output;
  }

  async function saveProfileAvatar(file) {
    const avatarDataUrl = await compressProfileAvatar(file);
    const previous = data;
    data = { ...data, profile: { ...data.profile, avatarDataUrl } };
    if (!saveData()) { data = previous; renderProfile(); return false; }
    renderAll();
    showToast('Фото сохранено только на этом устройстве.');
    return true;
  }

  function updateAppVersion() { $('#appVersionLabel').textContent = `v${APP_VERSION}`; }

  function openModal(id) {
    const modal = $(`#${id}`); if (!modal) return;
    if (modalCloseTimers.has(id)) { clearTimeout(modalCloseTimers.get(id)); modalCloseTimers.delete(id); }
    modal.hidden = false;
    const sheet=modal.querySelector('.sheet');
    if(sheet)sheet.scrollTop=0;
    requestAnimationFrame(() => {
      if(!modal.hidden && !modalCloseTimers.has(id)) modal.classList.add('open');
    });
    document.body.classList.add('modal-open');
  }

  function closeModal(id) {
    const modal = $(`#${id}`); if (!modal) return;
    modal.classList.remove('open');
    if (modalCloseTimers.has(id)) clearTimeout(modalCloseTimers.get(id));
    modalCloseTimers.set(id, setTimeout(() => {
      modal.hidden = true; modalCloseTimers.delete(id);
      if (!$$('.modal-backdrop.open').length) document.body.classList.remove('modal-open');
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 210));
  }

  function closeAllModals() {
    modalCloseTimers.forEach((timer) => clearTimeout(timer)); modalCloseTimers.clear();
    $$('.modal-backdrop').forEach((modal) => { modal.classList.remove('open'); modal.hidden = true; });
    document.body.classList.remove('modal-open'); editingId = null;
  }

  function openTaskSheet(id = null, preset = null) {
    editingId = id ? String(id) : null;
    const task = id ? byId(id) : null;
    $('#taskForm').reset();
    $('#taskSheetKicker').textContent = task ? 'РЕДАКТИРОВАНИЕ' : 'НОВАЯ ЗАДАЧА';
    $('#taskSheetTitle').textContent = task ? 'Измени задачу' : 'Что нужно сделать?';
    $('#saveTaskBtn').textContent = task ? 'Сохранить' : 'Добавить'; $('#deleteTaskBtn').hidden = !task; $('#taskSmartActions').classList.toggle('hidden', !task || task.done || !task.scheduledDate);
    $('#clearTaskScheduleBtn').disabled = !task || task.done || (!task.scheduledDate && !task.scheduledStart);
    draftLinkedUniversityEventId = task?.linkedUniversityEventId || preset?.linkedUniversityEventId || null;
    $('#taskTitle').value = task?.title || preset?.title || ''; $('#taskDuration').value = String(task?.duration || preset?.duration || 60); $('#taskPriority').value = String(task?.priority || preset?.priority || 2);
    $('#taskDeadline').value = task ? (task.deadline || '') : (preset?.deadline || ''); $('#taskDeadlineTime').value = task?.deadlineTime || preset?.deadlineTime || '';
    $('#taskCategory').value = task?.category || preset?.category || 'Учёба'; $('#taskNote').value = task?.note || preset?.note || '';
    $('#taskScheduleDate').value = task?.scheduledDate || preset?.scheduledDate || ''; $('#taskScheduleTime').value = task?.scheduledStart || preset?.scheduledStart || '';
    const linkedClass = draftLinkedUniversityEventId ? anyCalendarEventById(draftLinkedUniversityEventId) : null;
    $('#taskLinkedClassContext')?.classList.toggle('hidden', !linkedClass);
    if (linkedClass) $('#taskLinkedClassText').textContent = `${linkedClass.subject} · ${linkedClass.start}–${linkedClass.end}${linkedClass.room ? ` · ${linkedClass.room}` : ''}`;
    const today = todayKey(); $('#taskDeadline').min = today; $('#taskScheduleDate').min = today;
    updateManualHint(); openModal('taskSheetBackdrop');
    if(!task && matchMedia('(pointer: fine)').matches) $('#taskTitle').focus({preventScroll:true});
  }

  function updateManualHint() {
    const hint = $('#manualScheduleHint'); if (!hint) return;
    const existing = editingId ? byId(editingId) : null;
    const taskLike = { ...(existing || {}), id: existing?.id || '__new__', duration: Number($('#taskDuration')?.value || 0), deadline: $('#taskDeadline')?.value || null, deadlineTime: $('#taskDeadlineTime')?.value || null };
    const text = slotValidationText(taskLike); hint.textContent = text; hint.dataset.state = text.startsWith('Свободно') || text.startsWith('Без времени') ? 'ok' : 'error';
  }

  function populateFocusTasks() {
    const select = $('#focusTaskSelect'); if (!select) return;
    const open = data.tasks.filter((task) => !task.done);
    if(focusTaskId && !open.some(t=>t.id===focusTaskId)){
      resetFocusTimer();focusTaskId=null;
    }
    const current = focusTaskId || select.value;
    select.innerHTML = open.length ? open.map((task) => `<option value="${escapeHtml(task.id)}">${escapeHtml(task.title)}</option>`).join('') : '<option value="">Нет открытых задач</option>';
    if (open.some((task) => String(task.id) === String(current))) {select.value = String(current); focusTaskId=String(current);}
    else if (open[0] && !focusRunning) { select.value = String(open[0].id); focusTaskId = String(open[0].id); }
    select.disabled = focusRunning;
  }

  function openFocusSheet() { populateFocusTasks(); openModal('focusSheetBackdrop'); updateFocusTip(); updateFocusUI(); }
  function updateFocusTip() {
    const hasTask = Boolean($('#focusTaskSelect').value);
    $('#focusTip').textContent = focusRunning ? 'Сессия идёт.' : hasTask ? 'Итоги появятся в статистике.' : 'Сначала добавь задачу.';
  }

  function focusBaseSeconds() { return Math.max(1, Number(focusPlannedMinutes || data.settings.focusLength) || 25) * 60; }
  function tickFocusTimer() {
    clearTimeout(focusTimer);
    focusTimer=null;
    if (!focusRunning || !focusEndAt) return;
    const left=focusEndAt-Date.now();
    const seconds=Math.max(0,Math.ceil(left/1000));
    if(!seconds){finishFocusSession();return;}
    if(seconds!==focusRemaining){
      focusRemaining=seconds;
      const label=timerLabel(seconds);
      $('#timerText').textContent=label;
      $('#dockCaption').textContent='Фокус · '+label;
      $('#timerRing').style.setProperty('--timer-pct', (1-seconds/focusBaseSeconds())*360+'deg');
    }
    if(!document.hidden) focusTimer=setTimeout(tickFocusTimer,Math.max(16,left-(seconds-1)*1000));
  }
  function timerLabel(seconds) {
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function updateFocusUI() {
    const length = Math.max(1, focusBaseSeconds());
    const pct = Math.max(0, Math.min(1, 1 - focusRemaining / length));
    const seconds = Math.max(0, focusRemaining);
    $('#timerText').textContent = timerLabel(seconds);
    $('#timerRing').style.setProperty('--timer-pct', `${pct * 360}deg`);
    const paused=!focusRunning && !!focusSessionDate;
    const selected=focusTaskId && byId(focusTaskId);
    $('#focusDock').hidden=!selected || selected.done || dateKey(currentDate)!==todayKey();
    $('#dockTitle').textContent=selected?.title || 'Фокус';
    $('#dockCaption').textContent=(paused?'Пауза': 'Фокус')+' · '+$('#timerText').textContent;
    $('#timerStart').textContent = focusRunning ? 'Пауза' : paused ? 'Продолжить' : 'Старт';
    $('#dockToggle').textContent=$('#timerStart').textContent;
    $('#timerStart').disabled=!selected || selected.done;
    $('#timerMode').textContent = focusRunning ? 'ФОКУС' : paused ? 'ПАУЗА' : 'ГОТОВ';
    $('#focusTaskSelect').disabled = focusRunning;
    updateFocusTip();
  }

  function resetFocusTimer() {
    clearTimeout(focusTimer); focusTimer = null; focusRunning = false; focusEndAt = null; focusSessionDate = null;
    campus?.schedule();
    focusPlannedMinutes = Number(data.settings.focusLength) || 25; focusRemaining = focusBaseSeconds();
    focusTaskId = $('#focusTaskSelect')?.value || null; updateFocusUI();
  }

  function toggleFocusTimer() {
    const selectId = $('#focusTaskSelect').value;
    if (!selectId || !byId(selectId) || byId(selectId).done) { showToast('Сначала добавь задачу.'); return; }
    if (focusRunning) {
      tickFocusTimer();
      if (!focusRunning) return;
      clearTimeout(focusTimer); focusTimer = null; focusRunning = false; focusEndAt = null; campus?.schedule(); updateFocusUI(); showToast('Фокус на паузе.');
      return;
    }
    focusTaskId = focusTaskId || selectId; focusPlannedMinutes = focusPlannedMinutes || Number(data.settings.focusLength) || 25;
    if (focusRemaining <= 0 || focusRemaining > focusBaseSeconds()) focusRemaining = focusBaseSeconds();
    focusRunning = true; focusSessionDate = focusSessionDate || todayKey(); focusEndAt = Date.now() + focusRemaining * 1000; campus?.schedule();
    updateFocusUI(); tickFocusTimer();
  }

  function finishFocusSession() {
    if (!focusRunning && focusRemaining > 0) return;
    clearTimeout(focusTimer); focusTimer = null; focusRunning = false; focusEndAt = null;
    const taskId = focusTaskId || $('#focusTaskSelect').value || null;
    const task = taskId ? byId(taskId) : null;
    const minutes = Math.max(1, Number(focusPlannedMinutes || data.settings.focusLength));
    data.focus.sessions.push({ date: focusSessionDate || todayKey(), taskId: taskId ? String(taskId) : null, minutes, completedAt: new Date().toISOString() });
    data.focus.sessions = data.focus.sessions.slice(-500); data.focus.totalMinutes = data.focus.sessions.reduce((sum, session) => sum + session.minutes, 0);
    campus?.notify('Фокус завершён', task?.title || 'Время для перерыва', 'focus');
    focusRemaining = 0; saveData(); renderAll();
    showToast(task ? `Фокус завершён · ${task.title}` : 'Фокус-сессия завершена.');
    focusRemaining = focusBaseSeconds(); focusSessionDate = null; updateFocusUI();
  }

  function renderPlanHealth() {
    const health = getPlanHealth();
    const statusClass = health.overloaded || health.overdue ? 'warning' : '';
    $('#healthGrid').innerHTML = `
      <div class="health-card"><strong>${health.open}</strong><small>открытых задач</small></div>
      <div class="health-card ${health.inbox ? 'warning' : ''}"><strong>${health.inbox}</strong><small>без времени</small></div>
      <div class="health-card ${health.overdue ? 'danger' : ''}"><strong>${health.overdue}</strong><small>просрочено</small></div>
    `;
    const items = [];
    if (health.overdue) items.push(`<div class="health-item"><span class="health-icon health-icon-danger" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 22 20H2L12 3Z"/><path d="M12 9v5M12 17.5v.1"/></svg></span><div><strong>${health.overdue} просрочено</strong><small>Открой задачу и поставь новый дедлайн или ближайшее свободное окно.</small></div></div>`);
    if (health.inbox) items.push(`<div class="health-item"><span class="health-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/><path d="M4 14h4l2 3h4l2-3h4"/></svg></span><div><strong>${health.inbox} без времени</strong><small>Их можно поставить вручную в карточке задачи.</small></div></div>`);
    if (health.due48h) items.push(`<div class="health-item"><span class="health-icon health-icon-warning" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><div><strong>${health.due48h} с дедлайном в ближайшие 48 часов</strong><small>Проверь, хватает ли свободного времени до срока.</small></div></div>`);
    if (health.overloaded) items.push(`<div class="health-item"><span class="health-icon health-icon-warning" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 22 20H2L12 3Z"/><path d="M12 9v5M12 17.5v.1"/></svg></span><div><strong>${health.overloaded} перегруженных дня</strong><small>Открой задачи и перенеси часть слотов на свободные дни.</small></div></div>`);
    if (!items.length) items.push(`<div class="health-item"><span class="health-icon health-icon-check" aria-hidden="true">✓</span><div><strong>План в порядке</strong><small>Критичных конфликтов, просрочек и перегруженных дней не найдено.</small></div></div>`);
    $('#healthList').innerHTML = items.join('');
    openModal('healthSheetBackdrop');
  }

  function normalizeHabits(input){
    const unique=new Set(), habits=[];
    for(const h of Array.isArray(input)?input:[]){
      const name=String(h?.name||'').trim().slice(0,60);
      if(!name || typeof h.id!=='string' || !h.id || unique.has(h.id))continue;
      unique.add(h.id);
      const dates=[...new Set((Array.isArray(h.dates)?h.dates:[]).filter(d=>typeof d==='string' && isValidDateKey(d)))].sort();
      habits.push({id:h.id,name,start:isValidDateKey(h.start)?h.start:dates[0]||todayKey(),dates});
    }
    return habits;
  }
  const lastDays=(n,end=new Date())=>Array.from({length:n},(_,i)=>dateKey(addDays(end,i+1-n)));
  function streak(h,end=new Date()){
    const marks=new Set(h.dates);
    let count=0,day=marks.has(dateKey(end))?end:addDays(end,-1);
    while(marks.has(dateKey(day))){count++;day=addDays(day,-1);}
    return count;
  }
  function markButton(h,key,compact){
    const done=h.dates.includes(key);
    return `<button data-habit="${escapeHtml(h.id)}" data-mark="${key}" aria-pressed="${done}" aria-label="${escapeHtml(h.name)} · ${key}" ${key<h.start||key>todayKey()?'disabled':''}>
      ${compact?'<small>'+weekdayShort(dateFromKey(key))+'</small>':''}<i>${done?'✓':compact?dateFromKey(key).getDate():''}</i>${compact?'':'<span>'+escapeHtml(h.name)+'</span>'}</button>`;
  }
  function renderPulse(key,load){
    const habits=data.settings.habits||[];
    const active=habits.filter(h=>h.start<=key);
    const tasks=getScheduled(key,true);
    const focused=data.focus.sessions.filter(s=>s.date===key).reduce((n,s)=>n+s.minutes,0);
    $('#dailyPulse').innerHTML=[[tasks.filter(t=>t.done).length+' / '+tasks.length,'По плану'],[formatDuration(load.occupied),'Занято'],[formatDuration(focused),'Фокус']].map(([value,label])=>`<span><b>${value}</b>${label}</span>`).join('');
    $('#habitSummary').textContent=habits.length?habits.filter(h=>h.dates.includes(todayKey())).length+' из '+habits.length+' сегодня':'Добавить первую';
    $('#dailyHabits').hidden=!active.length || key>todayKey();
    $('#habitChecks').innerHTML=active.map(h=>markButton(h,key,false)).join('');
  }
  function renderHabits(){
    const days=lastDays(7);
    $('#habitRows').innerHTML=data.settings.habits.map(h=>{
      const n=streak(h);
      return `<article><div class="v15head"><strong>${escapeHtml(h.name)}</strong><button data-rename="${escapeHtml(h.id)}">Изменить</button></div>
        <div class="habitWeek">${days.map(d=>markButton(h,d,true)).join('')}</div>
        <div class="v15head"><small>Серия · ${n} ${formatCount(n,'день','дня','дней')}</small><button data-remove="${escapeHtml(h.id)}">Удалить</button></div></article>`;
    }).join('') || '<p>Отмечай привычки на главной.</p>';
  }
  let editHabit='';
  function editName(h){
    editHabit=h?.id||'';
    $('#habitName').value=h?.name||'';
    $('#habitSave').textContent=h?'Сохранить':'Добавить';
    $('#cancelHabitEdit').hidden=!h;
    if(h)$('#habitName').focus();
  }
  function updateHabits(change){
    const before=data.settings.habits;
    const next=clone(before);
    change(next);
    data.settings.habits=next;
    if(!saveData()){data.settings.habits=before;return false;}
    renderToday();renderHabits();return true;
  }
  function bindHabits(){
    $('#moreHabits').onclick=$('#manageHabits').onclick=()=>{
      editName();renderHabits();$('#habitDialog').showModal();
    };
    $('#closeHabits').onclick=()=>$('#habitDialog').close();
    $('#cancelHabitEdit').onclick=()=>editName();
    $('#habitForm').onsubmit=e=>{
      e.preventDefault();
      const name=$('#habitName').value.trim();
      if(!name)return;
      if(updateHabits(list=>{
        if(editHabit)list.find(h=>h.id===editHabit).name=name;
        else list.push({id:uid(),name,start:todayKey(),dates:[]});
      }))editName();
    };
    $('#habitRows').onclick=$('#habitChecks').onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const {habit,mark,rename,remove}=b.dataset;
      const h=data.settings.habits.find(h=>h.id===(habit||rename||remove));
      if(!h)return;
      if(rename)return editName(h);
      if(remove){
        if(confirm('Удалить «'+h.name+'» и все отметки?') && updateHabits(list=>list.splice(list.findIndex(x=>x.id===remove),1)) && editHabit===remove)editName();
      }else if(mark>=h.start && mark<=todayKey()){
        updateHabits(list=>{
          const item=list.find(x=>x.id===habit);
          item.dates=item.dates.includes(mark)?item.dates.filter(d=>d!==mark):[...item.dates,mark].sort();
        });
      }
    };
  }

  function reportFor(count,end=new Date()){
    const days=lastDays(count,end);
    const byDay=new Map(days.map(d=>[d,{done:0,focus:0,marks:0}]));
    const categories=new Map();
    let done=0,focus=0,marks=0;
    for(const task of data.tasks){
      if(!task.done || !task.completedAt)continue;
      const bucket=byDay.get(dateKey(task.completedAt));
      if(!bucket)continue;
      bucket.done++;done++;
      categories.set(task.category,(categories.get(task.category)||0)+1);
    }
    for(const session of data.focus.sessions){
      const bucket=byDay.get(session.date);
      if(bucket){bucket.focus+=session.minutes;focus+=session.minutes;}
    }
    const habits=(data.settings.habits||[]).map(h=>{
      const eligible=days.filter(day=>day>=h.start);
      const checked=eligible.filter(d=>h.dates.includes(d));
      for(const day of checked)byDay.get(day).marks++;
      marks+=checked.length;
      return [h.name,checked.length,eligible.length];
    });
    return {days,byDay,categories,done,focus,habits,marks};
  }
  function drawReport(count){
    const r=reportFor(count),previous=reportFor(count,addDays(new Date(),-count));
    const delta=r.done-previous.done;
    $$('#statsRange button').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.range)===count)));
    $('#statsDates').textContent=shortDate(dateFromKey(r.days[0]))+' — '+shortDate(new Date());
    $('#statsDelta').textContent=(delta>0?'+':'')+delta+' к прошлым '+count+' дням';
    $('#insightStats').innerHTML=[[r.done,'Задачи'],[formatDuration(r.focus),'Фокус'],[r.marks,'Отметки']].map(([n,label])=>`<div><b>${n}</b>${label}</div>`).join('');
    const max=Math.max(1,...Array.from(r.byDay.values(),v=>v.done));
    $('#barChart').innerHTML=r.days.map(day=>{
      const n=r.byDay.get(day).done;
      return `<button data-report-day="${day}" aria-label="${day} · ${n}"><i style="height:${Math.max(3,Math.round(n*100/max))}%"></i>${count===7?'<small>'+weekdayShort(dateFromKey(day))+'</small>':''}</button>`;
    }).join('');
    function showDay(key){
      const d=r.byDay.get(key);
      if(!d)return;
      $$('#barChart button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.reportDay===key)));
      $('#statDetail').textContent=shortDate(dateFromKey(key))+' · задач '+d.done+' · фокус '+formatDuration(d.focus)+' · отметок '+d.marks;
    }
    $('#barChart').onclick=e=>showDay(e.target.closest('button')?.dataset.reportDay);
    showDay(r.days.at(-1));
    const line=(name,value,total,ratio)=>`<div class="metric15"><span>${escapeHtml(name)}</span><b>${value}${ratio?' / '+total:''}</b><progress value="${value}" max="${total||1}"></progress></div>`;
    $('#categoryStats').innerHTML=[...r.categories].sort((a,b)=>b[1]-a[1]).map(([k,n])=>line(k,n,r.done,false)).join('')||'<p>Нет выполненных задач.</p>';
    $('#habitStats').innerHTML=r.habits.map(([k,n,total])=>line(k,n,total,true)).join('')||'<p>Пока нет привычек.</p>';
  }
  function renderInsights(){
    drawReport(7);openModal('insightsSheetBackdrop');
  }

  function downloadBackup(json, fileName) {
    const blob = new Blob([json], { type: 'application/json' }); const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = fileName; document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 250); showToast('Резервная копия подготовлена.');
  }

  function exportData() {
    const json = JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2);
    if(window.exportPlan){
      window.exportPlan(json).then(r=>showToast(r.saved?'Копия передана.':'Экспорт отменён.'))
        .catch(()=>showToast('Не удалось открыть меню экспорта.'));
      return;
    }
    const fileName = `tavrimo-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    try {
      const file = new File([json], fileName, { type: 'application/json' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        navigator.share({ title: `${APP_NAME} — резервная копия`, files: [file] })
          .then(() => showToast('Резервная копия подготовлена.'))
          .catch((error) => {
            if (error?.name === 'AbortError') showToast('Экспорт отменён.');
            else downloadBackup(json, fileName);
          });
        return;
      }
    } catch { /* fallback */ }
    downloadBackup(json, fileName);
  }

  function parseBackupData(serialized) {
    const raw = JSON.parse(String(serialized || ''));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.tasks) || raw.tasks.length > 10_000) {
      throw new Error('invalid backup');
    }
    const parsed = normalizeData(raw);
    if (!parsed.tasks.length && raw.tasks.length) throw new Error('invalid tasks');
    return parsed;
  }

  function backupPreview(current, incoming, synced) {
    const rows = [
      'Заменить план данными из копии?',
      'Сейчас → после восстановления',
      `Задачи: ${current.tasks.length} → ${incoming.tasks.length}`,
      `Привычки: ${current.settings.habits.length} → ${incoming.settings.habits.length}`,
      `Календари: ${current.externalCalendars.length} → ${incoming.externalCalendars.length}`,
      'Настройки и статистика тоже заменятся.'
    ];
    if (synced) rows.push('Изменения затронут все устройства аккаунта.');
    if (incoming.externalCalendars.some(c => c.campus) || current.externalCalendars.some(c => c.campus)) {
      rows.push('Для обновления расписания выбери группу заново.');
    }
    rows.push('Для резервной копии выбери «Отмена», затем «Сохранить копию JSON».');
    return rows.join('\n');
  }

  function importData(file) {
    if (file.size > 2_000_000) { showToast('Резервная копия слишком большая.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseBackupData(String(reader.result || ''));
        const accepted = confirm(backupPreview(data, parsed, !!accountWrite));
        if (!accepted) { showToast('Импорт отменён. Текущие данные сохранены.'); return; }

        // Keep the current in-memory state if LocalStorage rejects the replacement (for example, quota exceeded).
        const previousData = data;
        for (const c of parsed.externalCalendars) delete c.campus;
        data = parsed;
        if (!saveData()) {
          data = previousData;
          renderAll();
          return;
        }
        campus?.stop();
        closeModal('settingsSheetBackdrop');
        renderAll();
        showToast('Данные импортированы.');
      } catch {
        showToast('Не удалось прочитать эту резервную копию.');
      }
    };
    reader.onerror = () => showToast('Не удалось прочитать файл.');
    reader.readAsText(file);
  }

  function showToast(message) {
    clearTimeout(toastTimer); const toast = $('#toast'); toast.textContent = message; toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function switchView(view, options = {}) {
    if (!['today', 'calendar', 'tasks', 'more', 'profile'].includes(view)) return;
    const changed = currentView !== view;
    currentView = view;
    if(staleViews.has(view)) refreshView(view);
    if(changed) renderChrome();
    if(!options.onboarding) window.scrollTo({top:0,behavior:'instant'});
  }

  function updateDateFromInput(value) {
    if (!isValidDateKey(value)) { showToast('Выбери существующую дату.'); return; }
    const before = dateKey(currentDate);
    currentDate = startOfDay(dateFromKey(value));
    invalidateViews('today','calendar');
    if(before!==value && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      const panel = currentView==='today' ? $('#todayScheduleTimeline') : $(moving?'#moveContents':weekList?'#wholeWeek':'#calendarAgenda');
      panel?.animate?.([{opacity:.55,transform:'translateX('+(before<value?9:-9)+'px)'},{opacity:1,transform:'none'}],
        {duration:185,easing:'cubic-bezier(.2,.7,.2,1)'});
    }
  }

  function repairAndPersist() {
    const repaired = repairData(data);
    data = repaired.data;
    if (repaired.changed) saveData();
  }

  function validateSettingsDraft(workStart, workEnd, lunchStart, lunchEnd) {
    if (!Number.isFinite(workStart) || !Number.isFinite(workEnd) || !Number.isFinite(lunchStart) || !Number.isFinite(lunchEnd)) return 'Проверь рабочие часы.';
    if (workEnd <= workStart) return 'Конец рабочего дня должен быть позже начала.';
    if (lunchEnd <= lunchStart || lunchStart < workStart || lunchEnd > workEnd) return 'Обед должен находиться внутри рабочего дня.';
    if (workStart % 15 || workEnd % 15 || lunchStart % 15 || lunchEnd % 15) return 'Время должно быть кратно 15 минутам.';
    if ((workEnd - workStart) - (lunchEnd - lunchStart) < 15) return 'В рабочем дне должно остаться хотя бы 15 минут.';
    return '';
  }

  function bindEvents() {
    bindAgenda();
    $('#dayRail').onclick=e=>{const b=e.target.closest('[data-date]'); if (b) updateDateFromInput(b.dataset.date);};
    $('#tabAdd').addEventListener('click', () => openTaskSheet());
    $('#todayIcsInput').addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      if (files.length > 20) showToast('За один раз можно выбрать не более 20 файлов.');
      files.slice(0, 20).forEach(importExternalCalendarFile);
      event.target.value = '';
    });

    $('#profileSaveBtn').addEventListener('click', saveProfileName);
    $('#profileAvatarInput').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (file) { try { await saveProfileAvatar(file); } catch (error) { showToast(error?.message || 'Не удалось сохранить фото.'); } }
      event.target.value = '';
    });
    $('#profileRemoveAvatarBtn').addEventListener('click', () => {
      const previous = data;
      data = { ...data, profile: { ...data.profile, avatarDataUrl: '' } };
      if (!saveData()) { data = previous; renderProfile(); return; }
      renderAll(); showToast('Фото профиля удалено.');
    });
    $('#profileStatsBtn').addEventListener('click', renderInsights);
    $('#profileHealthBtn').addEventListener('click', renderPlanHealth);
    $('#profileBackBtn').addEventListener('click', () => switchView('more'));
    $('#todayDateChip').addEventListener('click', () => { $('#datePickerInput').value = dateKey(currentDate); openModal('dateSheetBackdrop'); });
    $('#closeDateSheet').addEventListener('click', () => closeModal('dateSheetBackdrop'));
    $('#datePickerInput').addEventListener('change', (event) => { updateDateFromInput(event.target.value); closeModal('dateSheetBackdrop'); });
    const setPickerDate = key => {
      $('#datePickerInput').value = key;
      updateDateFromInput(key);
    };
    $('#datePrev').addEventListener('click', () => setPickerDate(dateKey(addDays(currentDate, -1))));
    $('#dateNext').addEventListener('click', () => setPickerDate(dateKey(addDays(currentDate, 1))));
    $('#dateTodayBtn').addEventListener('click', () => { setPickerDate(todayKey()); closeModal('dateSheetBackdrop'); });

    $('#clearTaskScheduleBtn').onclick = () => { if (!editingId) return; clearTaskSchedule(editingId); closeModal('taskSheetBackdrop'); showToast('Время снято. Задача снова во входящих.'); };
    $('#calendarToday').addEventListener('click', () => updateDateFromInput(todayKey()));
    $('#calendarPrevWeek').addEventListener('click', () => updateDateFromInput(dateKey(addDays(currentDate,-7))));
    $('#calendarNextWeek').addEventListener('click', () => updateDateFromInput(dateKey(addDays(currentDate,7))));
    $$('.tab[data-view]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
    $('#todayScheduleTimeline').addEventListener('click', handleDelegatedActions); $('#todayInbox').addEventListener('click', handleDelegatedActions);
    $('#calendarAgenda').addEventListener('click', handleDelegatedActions); $('#allTaskList').addEventListener('click', handleDelegatedActions);
    $('#closeUniversityEvent').onclick = () => closeModal('universityEventBackdrop');
    $('#addTaskFromUniversityEventBtn').onclick = () => { if (selectedUniversityEventId) addTaskFromUniversityEvent(selectedUniversityEventId); };
    $('#weekStrip').addEventListener('click', (event) => { const button = event.target.closest('[data-day]'); if (!button) return; weekList=false; updateDateFromInput(button.dataset.day); });
    $('#focusDetails').onclick=openFocusSheet;
    $('#dockToggle').onclick=toggleFocusTimer;
    $('#captureTask').onsubmit=e=>{
      e.preventDefault();
      const input=$('#captureTitle'),title=input.value.trim();
      if(!title){input.focus();return;}
      const item=normalizeTask({id:uid(),title,duration:30});
      data.tasks.unshift(item);
      if(!saveData()){data.tasks.shift();return;}
      input.value='';$('#taskSearch').value='';activeFilter='inbox';$('#filterPopover').hidden=true;
      renderAll();showToast('Добавлено · 30 мин');
    };
    $('#clearLens').onclick=()=>{activeFilter='all';$('#taskSearch').value='';$('#filterPopover').hidden=true;renderTasks();};
    $('#taskLens').onclick=$('#taskCounts').onclick=e=>{
      const key=e.target.closest('[data-quick]')?.dataset.quick;
      if(key){activeFilter=activeFilter===key?'all':key;renderTasks();}
    };
    let searchFrame;
    $('#taskSearch').addEventListener('input', () => {
      cancelAnimationFrame(searchFrame);
      searchFrame=requestAnimationFrame(renderTasks);
    }); $('#filterButton').addEventListener('click', () => { const popover = $('#filterPopover'); popover.hidden = !popover.hidden; });
    $('#filterPopover').addEventListener('click', (event) => { const button = event.target.closest('[data-filter]'); if (!button) return; activeFilter = button.dataset.filter; $('#filterPopover').hidden = true; renderTasks(); });

    $('#closeTaskSheet').onclick = () => closeModal('taskSheetBackdrop'); $('#cancelTask').onclick = () => closeModal('taskSheetBackdrop');
    $('#taskSheetBackdrop').addEventListener('click', (event) => { if (event.target === event.currentTarget) closeModal('taskSheetBackdrop'); });
    ['taskDuration', 'taskPriority', 'taskDeadline', 'taskDeadlineTime', 'taskScheduleDate', 'taskScheduleTime'].forEach((id) => {
      $(`#${id}`)?.addEventListener('input', () => { updateManualHint(); });
      $(`#${id}`)?.addEventListener('change', () => { updateManualHint(); });
    });
    $('#deleteTaskBtn').onclick = () => { if (editingId && confirm('Удалить эту задачу?')) deleteTask(editingId); };
    $('#unlinkTaskClassBtn')?.addEventListener('click', () => { draftLinkedUniversityEventId = null; $('#taskLinkedClassContext')?.classList.add('hidden'); showToast('Связь с парой снята.'); });

    $('#onboarding')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) finishOnboarding();
      const action = event.target.closest('#onboardingSkip, #onboardingPrev, #onboardingNext');
      if (!action) return;
      if (action.id === 'onboardingSkip') finishOnboarding();
      if (action.id === 'onboardingPrev') prevOnboarding();
      if (action.id === 'onboardingNext') nextOnboarding();
    });
    $('#onboardingHelpBtn')?.addEventListener('click', () => { closeModal('settingsSheetBackdrop'); startOnboarding(true); });
    window.addEventListener('resize', () => refreshOnboardingTarget(true), { passive: true });
    window.addEventListener('scroll', () => refreshOnboardingTarget(true), { passive: true });


    $('#taskForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const existing = editingId ? byId(editingId) : null;
      const title = $('#taskTitle').value.trim(); const duration = Number($('#taskDuration').value); const priority = Number($('#taskPriority').value);
      const deadline = $('#taskDeadline').value || null; const deadlineTime = $('#taskDeadlineTime').value || null;
      const category = ALLOWED_CATEGORIES.includes($('#taskCategory').value) ? $('#taskCategory').value : 'Другое'; const note = $('#taskNote').value.trim();
      const manualDate = $('#taskScheduleDate').value || ''; const manualTime = $('#taskScheduleTime').value || '';
      if (!title) { showToast('Введите название задачи.'); return; }
      if (deadline && (!isValidDateKey(deadline) || dateFromKey(deadline) < startOfDay(new Date()))) { showToast('Дедлайн не может быть в прошлом.'); return; }
      if (deadlineTime && !deadline) { showToast('Укажи дату дедлайна, если задаёшь время.'); return; }
      if (deadlineTime && !Number.isFinite(toMinutes(deadlineTime))) { showToast('Проверь время дедлайна.'); return; }
      if (!ALLOWED_DURATIONS.includes(duration)) { showToast('Проверь длительность.'); return; }
      if ((manualDate && !manualTime) || (!manualDate && manualTime)) { showToast('Укажи и дату, и время или очисти оба поля.'); return; }

      const task = existing ? { ...existing } : { id: uid(), title: '', duration: 60, priority: 2, deadline: null, deadlineTime: null, category: 'Учёба', note: '', linkedUniversityEventId: null, scheduledDate: null, scheduledStart: null, locked: false, done: false, createdAt: new Date().toISOString(), completedAt: null };
      const linkedClass = draftLinkedUniversityEventId ? anyCalendarEventById(draftLinkedUniversityEventId) : null;
      Object.assign(task, { title, duration, priority, deadline, deadlineTime, category, note, linkedUniversityEventId: linkedClass ? String(linkedClass.id) : null });

      if (manualDate && manualTime) {
        const error = validateManualSlot(task, manualDate, manualTime, duration);
        if (error) { updateManualHint(); showToast(error); return; }
        task.scheduledDate = manualDate; task.scheduledStart = manualTime; task.locked = true;
      } else {
        task.scheduledDate = null; task.scheduledStart = null; task.locked = false;
      }

      const previous=data;
      const tasks=existing?data.tasks.map(item=>item.id===existing.id?task:item):[...data.tasks,task];
      data=repairData({...data,tasks}).data;
      if(!saveData()){data=previous;return;}
      closeModal('taskSheetBackdrop'); renderAll();
      if (!existing && task.scheduledDate) showToast('Задача добавлена вручную.');
      else if (!existing) showToast('Задача добавлена без времени.');
      else if (task.scheduledDate) showToast('Ручной слот сохранён.');
      else showToast('Изменения сохранены.');
    });

    $('#closeFocusSheet').onclick = () => closeModal('focusSheetBackdrop');
    $('#focusSheetBackdrop').addEventListener('click', (event) => { if (event.target === event.currentTarget) closeModal('focusSheetBackdrop'); });
    $('#timerStart').onclick = toggleFocusTimer; $('#timerReset').onclick = () => { if (focusRunning) { showToast('Сначала поставь фокус на паузу.'); return; } resetFocusTimer(); };
    $('#focusTaskSelect').addEventListener('change', () => { if (focusRunning) return; focusTaskId = $('#focusTaskSelect').value || null; resetFocusTimer(); updateFocusTip(); });
    $('#moreProfile').onclick = () => switchView('profile');
    $('#moreFocus').onclick = openFocusSheet;
    $('#moreSettings').onclick = () => { renderSettings(); openModal('settingsSheetBackdrop'); };


    ['insightsSheetBackdrop', 'settingsSheetBackdrop', 'dateSheetBackdrop', 'healthSheetBackdrop', 'universityEventBackdrop'].forEach((id) => $(`#${id}`).addEventListener('click', (event) => { if (event.target === event.currentTarget) closeModal(id); }));
    $('#closeInsightsSheet').onclick = () => closeModal('insightsSheetBackdrop'); $('#closeSettingsSheet').onclick = () => closeModal('settingsSheetBackdrop'); $('#closeHealthSheet').onclick = () => closeModal('healthSheetBackdrop');

    $('#settingsForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const workStart = toMinutes($('#workStartInput').value); const workEnd = toMinutes($('#workEndInput').value); const lunchStart = toMinutes($('#lunchStartInput').value); const lunchEnd = toMinutes($('#lunchEndInput').value);
      const error = validateSettingsDraft(workStart, workEnd, lunchStart, lunchEnd); if (error) { showToast(error); return; }
      data.settings = { ...data.settings, workStart: workStart / 60, workEnd: workEnd / 60, lunchStart: lunchStart / 60, lunchEnd: lunchEnd / 60, buffer: Number($('#bufferInput').value), focusLength: Number($('#blockInput').value), weekends: $('#weekendsInput').checked, accent:$('#appearanceInput').value, landscape:$('#landscapeInput').checked, theme: 'dark' };
      repairAndPersist(); if (!focusRunning) resetFocusTimer(); saveData(); closeModal('settingsSheetBackdrop'); renderAll();
      showToast('Настройки сохранены. Проверь слоты, если изменились рабочие часы.');
    });

    $('#exportBtn').onclick = exportData; $('#importInput').addEventListener('change', (event) => { const file = event.target.files?.[0]; if (file) handleSettingsImportFile(file); event.target.value = ''; });
    $('#resetBtn').onclick = () => { if (confirm(accountWrite?'Удалить задачи, расписание и статистику аккаунта на всех устройствах?':'Удалить все задачи, расписание и статистику?')) resetAllData(); };
    window.addEventListener('offline', () => showToast('Офлайн-режим: сохранённые события и задачи остаются на устройстве.'));
    window.addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeAllModals(); });
    document.addEventListener('click', (event) => { if (!event.target.closest('.filter-button') && !event.target.closest('#filterPopover')) $('#filterPopover').hidden = true; });
    document.addEventListener('visibilitychange', () => { if (focusRunning && document.visibilityState === 'visible') tickFocusTimer(); });
    window.addEventListener('pageshow', () => { if (focusRunning) tickFocusTimer(); });
  }

  function handleDelegatedActions(event) {
    const plan=event.target.closest('[data-plan-task]');
    if(plan){
      const task=byId(plan.dataset.planTask);
      if(!task || task.done)return;
      moveId=task.id;moving=true;weekList=false;
      $('#scheduleQuery').value='';
      currentDate=task.scheduledDate && task.scheduledDate>=todayKey()?dateFromKey(task.scheduledDate):startOfDay(new Date());
      staleViews.add('calendar');staleViews.add('today');
      switchView('calendar');return;
    }
    const add=event.target.closest('[data-add-task-uni]');
    if(add){addTaskFromUniversityEvent(add.dataset.addTaskUni);return;}
    const uniButton = event.target.closest('[data-open-uni-event]');
    if (uniButton) { event.stopPropagation(); openUniversityEvent(uniButton.dataset.openUniEvent); return; }
    const target = event.target.closest('[data-toggle-task], [data-edit-task]'); if (!target) return;
    if (target.dataset.toggleTask) { event.stopPropagation(); completeTask(target.dataset.toggleTask); return; }
    if (target.dataset.editTask) openTaskSheet(target.dataset.editTask);
  }

  function onboardingSeen() {
    try { return localStorage.getItem(ONBOARDING_KEY) === '1'; } catch { return false; }
  }

  function finishOnboarding(save = true) {
    onboardingOpen = false;
    if (onboardingTimer) { cancelAnimationFrame(onboardingTimer); onboardingTimer = null; }
    const layer = $('#onboarding');
    if (!layer) return;
    layer.classList.remove('open');
    layer.hidden = true;
    layer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('onboarding-open');
    if (save) {
      try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch { /* ignore storage failures */ }
    }
  }

  function currentOnboardingStep() {
    return ONBOARDING_STEPS[Math.max(0, Math.min(onboardingStep, ONBOARDING_STEPS.length - 1))];
  }

  function onboardingPositionCard(rect) {
    const card = $('#onboardingCard'); if (!card) return;
    const topSafe = 18; const bottomSafe = Math.max(18, (window.innerHeight - 70));
    const cardWidth = Math.min(330, window.innerWidth - 32);
    card.style.width = `${cardWidth}px`;
    let left = Math.max(16, Math.min(window.innerWidth - cardWidth - 16, rect.left + rect.width / 2 - cardWidth / 2));
    let top = rect.bottom + 14;
    if (top + card.offsetHeight > bottomSafe) top = Math.max(topSafe, rect.top - card.offsetHeight - 14);
    if (top + card.offsetHeight > bottomSafe) top = Math.max(topSafe, bottomSafe - card.offsetHeight);
    card.style.left = `${left}px`; card.style.top = `${top}px`;
  }

  function refreshOnboardingTarget(reposition=false) {
    if (!onboardingOpen) return;
    const step = currentOnboardingStep();
    const target = step ? $(step.target) : null;
    const spotlight = $('#onboardingSpotlight');
    const card = $('#onboardingCard');
    if (!target || !spotlight || !card) { finishOnboarding(); return; }

    if (step.view && currentView !== step.view) switchView(step.view, { onboarding: true });
    if(onboardingTimer)cancelAnimationFrame(onboardingTimer);
    const position = () => {
      onboardingTimer=null;
      if(!onboardingOpen || step!==currentOnboardingStep())return;
      const rect = target.getBoundingClientRect();
      const pad = target.id === 'tabAdd' ? 7 : 6;
      spotlight.style.left = `${Math.max(6, rect.left - pad)}px`;
      spotlight.style.top = `${Math.max(6, rect.top - pad)}px`;
      spotlight.style.width = `${Math.min(window.innerWidth - 12, rect.width + pad * 2)}px`;
      spotlight.style.height = `${Math.min(window.innerHeight - 12, rect.height + pad * 2)}px`;
      spotlight.dataset.step = String(onboardingStep + 1);
      if(reposition && card.dataset.step===String(onboardingStep)){onboardingPositionCard(rect);return;}
      card.dataset.step=String(onboardingStep);
      card.innerHTML = `
        <div class="onboarding-head"><span class="onboarding-icon">${step.icon}</span><div><span class="onboarding-step-label">Шаг ${onboardingStep + 1} из ${ONBOARDING_STEPS.length}</span><h3>${escapeHtml(step.title)}</h3></div></div>
        <p>${escapeHtml(step.text)}</p>
        <div class="onboarding-progress" aria-hidden="true">${ONBOARDING_STEPS.map((_, i) => `<span class="${i === onboardingStep ? 'active' : i < onboardingStep ? 'done' : ''}"></span>`).join('')}</div>
        <div class="onboarding-actions"><button type="button" class="secondary-button" id="onboardingSkip">Пропустить</button><div class="onboarding-actions-right">${onboardingStep > 0 ? '<button type="button" class="secondary-button" id="onboardingPrev">Назад</button>' : ''}<button type="button" class="primary-button" id="onboardingNext">${onboardingStep === ONBOARDING_STEPS.length - 1 ? 'Готово' : 'Дальше'}</button></div></div>
      `;
      onboardingPositionCard(rect);
      $('#onboardingNext')?.focus({ preventScroll: true });
    };

    if(!reposition)target.scrollIntoView({ block: target.id === 'tabAdd' ? 'nearest' : 'center', inline: 'nearest', behavior: 'instant' });
    onboardingTimer = requestAnimationFrame(position);
  }

  function startOnboarding(force = false) {
    if (!force && onboardingSeen()) return;
    const layer = $('#onboarding'); if (!layer) return;
    onboardingOpen = true; onboardingStep = 0;
    layer.hidden = false; layer.setAttribute('aria-hidden', 'false'); layer.classList.add('open');
    document.body.classList.add('onboarding-open');
    refreshOnboardingTarget();
  }

  function nextOnboarding() {
    if (onboardingStep >= ONBOARDING_STEPS.length - 1) { finishOnboarding(); return; }
    onboardingStep += 1; refreshOnboardingTarget();
  }

  function prevOnboarding() {
    if (onboardingStep <= 0) return;
    onboardingStep -= 1; refreshOnboardingTarget();
  }

  function registerServiceWorker() {
    if (window.nativeAlerts || !('serviceWorker' in navigator)) return;
    window.addEventListener('load', async () => {
      try {
        swRegistration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
        const checkWaiting = () => { if (swRegistration.waiting && navigator.serviceWorker.controller) showUpdateBanner(swRegistration.waiting); };
        checkWaiting();
        swRegistration.addEventListener('updatefound', () => {
          const worker = swRegistration.installing; if (!worker) return;
          worker.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(worker); });
        });
        let firstControllerChange = !navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (firstControllerChange) {
            firstControllerChange = false;
            return;
          }
          location.reload();
        });
        setTimeout(() => swRegistration?.update?.(), 1500);
      } catch { /* normal browser mode */ }
    });
  }

  function showUpdateBanner(worker) { $('#updateBanner').hidden = false; $('#updateBtn').onclick = () => worker?.postMessage({ type: 'SKIP_WAITING' }); }
  const STARTUP_SPLASH_MIN_MS = 720;

  function finishStartupSplash(startedAt, startTour = true) {
    const elapsed = Date.now() - startedAt;
    const delay = Math.max(0, STARTUP_SPLASH_MIN_MS - elapsed);
    setTimeout(() => {
      const splash = $('#startupSplash');
      document.body.classList.remove('app-booting');
      document.body.setAttribute('aria-busy', 'false');
      if (splash) {
        splash.classList.add('is-leaving');
        setTimeout(() => {
          splash.hidden = true;
          if (startTour) setTimeout(() => startOnboarding(false), 120);
        }, 380);
      } else if (startTour) {
        setTimeout(() => startOnboarding(false), 120);
      }
    }, delay);
  }

  let campus;
  const campusCalendar = () => data.externalCalendars.find(c=>c.id==='campus');
  function commitCampus(calendar) {
    const before=data.externalCalendars;
    const next=before.filter(c=>c.id!=='campus');
    if (calendar) {
      if (next.length>=20 || calendar.events.length>5000) throw new Error('quota');
      next.push(calendar);
    }
    data.externalCalendars=next;
    if (!saveData()) { data.externalCalendars=before; throw new Error('quota'); }
    invalidateViews('today','calendar');
    if(currentView!=='today')publishWidgets();
  }
  function applyWeek(group, week) {
    const old=campusCalendar();
    const same=old?.campus?.id===group.id;
    const known=same?{...old.campus.known}:{};
    const updated=new Set();
    const name=group.name.split(' / ')[0];
    const events=[];
    const ids=new Set();
    for (const day of week.days) {
      if (!day.known) continue;
      updated.add(day.date);
      known[day.date]=week.checked || new Date(week.fetched).toISOString();
      for (const lesson of day.lessons) {
        const id='pair-'+hashString(JSON.stringify([group.id,day.date,lesson.start,lesson.subject,lesson.note]));
        const event=normalizeExternalCalendarEvent({...lesson,id},'campus',name,events.length,ids);
        if (!event) throw new Error('invalid lesson');
        events.push(event);
      }
    }
    const cutoff=dateKey(addDays(new Date(),-180));
    for (const date in known) if (date<cutoff) delete known[date];
    if (same) events.push(...old.events.filter(e=>e.date>=cutoff && !updated.has(e.date)));
    const at=week.fetched;
    const {id,uni,short,q}=group;
    commitCampus({id:'campus',name,enabled:true,provider:'other',sourceType:'file',events,
      importedAt:same?old.importedAt:new Date().toISOString(),lastSyncAt:new Date(at).toISOString(),
      campus:{id,uni,short,q,name:group.name,known,at,full:same?old.campus.full:0,partial:same && old.campus.partial}});
  }
  function upcomingAlerts() {
    const list=[];
    for (const c of data.externalCalendars) if (c.enabled) {
      for (const e of c.events) if (!e.allDay && !e.transparent) {
        const zone=c.id==='campus' && c.campus?.uni==='rea'?'+03:00':'';
        list.push({kind:"event",id:e.id,title:e.subject,body:e.room||c.name,at:Date.parse(e.date+'T'+e.start+':00'+zone)});
      }
    }
    for (const t of data.tasks) if (!t.done) {
      if (t.scheduledDate) list.push({kind:'task',id:t.id,title:t.title,body:'Начало задачи',at:Date.parse(t.scheduledDate+'T'+t.scheduledStart)});
      if (t.deadline) list.push({kind:'due',id:'due-'+t.id,title:t.title,body:'Срок сдачи',at:deadlineTimestamp(t)});
    }
    return list.sort((a,b)=>a.at-b.at);
  }

  function startPlannerServices() {
    let previousDay=todayKey(), previousMinute=nowMinutes();
    function refreshClock() {
      if (document.hidden || (previousDay===todayKey() && previousMinute===nowMinutes())) return;
      if (dateKey(currentDate)===previousDay && previousDay!==todayKey()) currentDate=startOfDay(new Date());
      previousDay=todayKey(); previousMinute=nowMinutes();
      invalidateViews('today','calendar','tasks');
      if(currentView!=='today') publishWidgets();
    }
    setInterval(refreshClock,30000);
    document.addEventListener('visibilitychange',refreshClock);
    campus=window.startCampus({
      preferenceChanged(value){if(accountWrite) saveData(); else localStorage.setItem("tavrimo-lead",String(value));},
      current:()=>campusCalendar()?.campus,
      apply:applyWeek,
      warn(warning,full) {
        const c=campusCalendar()?.campus;
        if (c) {
          if (full) { c.partial=warning; c.full=Date.now(); }
          c.warning=warning || c.partial || '';
          c.attempt=Date.now();
          saveData();
        }
      },
      remove:()=>commitCampus(null), alerts:upcomingAlerts, focus:()=>focusEndAt, toast:showToast
    });
  }
  function renderRail(key) {
    const monday=getWeekStart(currentDate);
    $('#dayRail').innerHTML=Array.from({length:7},(_,i)=>{
      const day=addDays(monday,i), k=dateKey(day);
      const n=getAgendaItemsForDate(k,false).length;
      return `<button data-date="${k}" aria-pressed="${k===key}" aria-label="${longDate(day)}"><small>${weekdayShort(day)}</small>${day.getDate()}<i style="width:${Math.min(23,n*4)}px"></i></button>`;
    }).join('');
    const {workStart,workEnd}=settingsMinutes(), free=$('#freeSlot');
    free.hidden=true;
    const source=campusCalendar()?.campus;
    if (!isWorkingDay(currentDate)||key<todayKey()||(source && !source.known[key])) return;
    for (let t=workStart;t+30<=workEnd;t+=15) {
      if (validateManualSlot({},key,hm(t),30)) continue;
      free.textContent='+  Задача в окно  '+hm(t)+'–'+hm(t+30);
      free.hidden=false;
      free.onclick=()=>openTaskSheet(null,{scheduledDate:key,scheduledStart:hm(t),duration:30});
      break;
    }
  }

  function startAccountBridge() {
    if (!window.startAccounts) {
      $('#accountStatus').textContent='Облачный модуль недоступен. План сохранится на устройстве.';
      return;
    }
    const normalize=raw=>({...normalizeData(raw),reminder:[5,15,30,60].includes(raw.reminder)?raw.reminder:0});
    const snapshot=()=>({...clone(data),reminder:campus?.preference()||0});
    let guest;
    function apply(plan,switching=false) {
      campus?.stop();
      if(switching){
        closeAllModals();
        $('#campusDialog')?.close();
        $('#habitDialog').close();editName();cancelDrag();moveId='';moving=false;
        $('#habitRows').replaceChildren();$('#moveContents').replaceChildren();
        resetFocusTimer(); focusTaskId=null;
        currentDate=startOfDay(new Date());activeFilter='all';
        $('#taskForm').reset();
        $('#scheduleQuery').value=''; $('#taskSearch').value=''; $('#captureTitle').value='';
        weekList=false;
        $('#universityEventTitle').textContent='';
        $('#universityEventDetails').replaceChildren();
        $('#nextClassTitle').textContent='';
        $('#nextClassMeta').textContent='';
      }
      data=normalizeData(plan);
      renderAll();
      if(switching) resetFocusTimer();
      campus?.restore(plan.reminder);
    }
    window.startAccounts({
      normalize, toast:showToast,
      empty:()=>normalize(DEFAULTS),
      guest:()=>clone(guest),
      editing:()=>!!drag||!!document.querySelector('.modal-backdrop.open,dialog[open]') ||
        document.activeElement===$('#profileNameInput'),
      enter(write,plan){
        guest=snapshot();
        accountWrite=()=>write(snapshot());
        apply(plan,true);
      },
      apply,
      leave(){
        accountWrite=null;
        apply(guest,true);
        guest=null;
      }
    });
  }

  function boot() {
    const startedAt = Date.now();
    let initialized = false;
    try {
      repairAndPersist();
      updateAppVersion();
      bindEvents();
      renderAll();
      updateFocusUI();
      initialized = true;
      try { startPlannerServices(); } catch (e) { console.error(e); }
      if (dataLoadError) showToast(dataLoadError);
      else startAccountBridge();
    } catch (error) {
      const status = $('#startupSplashStatus');
      if (status) status.textContent = 'Не удалось открыть приложение';
      console.error('Tavrimo startup error:', error);
      setTimeout(() => showToast('Не удалось полностью загрузить интерфейс. Обнови страницу.'), 900);
    } finally {
      registerServiceWorker();
      finishStartupSplash(startedAt, initialized);
    }
  }

  // Lightweight QA hooks used only by automated regression tests.
  if (globalThis.__TAVRIMO_QA__) globalThis.__TAVRIMO_TEST__ = {
    taskMatches, getData: () => clone(data), reportFor,streak,placeTask,upcomingRows, matchingEvents, dayLoad,
    setData: (raw) => { data = normalizeData(raw); },
    setCurrentViewForTest: (view) => { currentView = view; renderChrome(); },
    renderChrome,
    setCurrentDate: (value) => { currentDate = startOfDay(value); },
    normalizeData,
    validateManualSlot,
    validatePersistedSlot,
    repairData,
    taskUrgencyScore,
    clearTaskSchedule,
    getNextUpTask,
    getNextAgendaItem,
    getAgendaItemsForDate,
    dayLoad,
    getPlanHealth,
    parseExternalCalendarIcs,
    normalizeExternalCalendars,
    allCalendarEventsForDate,
    calendarConflict,
    getGreeting,
    migrateCalendarData,
    anyCalendarEventById,
    importExternalCalendarFile,
    renderProfile,
    compressProfileAvatar,
    normalizeCalendarFeedUrl,
    refreshExternalCalendar: async () => false,
    isIcsScheduleFile,
    handleSettingsImportFile,
    parseIcsDateTime,
    parseBackupData, backupPreview,
    normalizeUniversity,
    repairUniversityTaskConflicts,
    deadlineLabel,
    deadlineTimestamp,
    workingCapacityMinutes,
    dateFromKey,
    isValidDateKey,
    startOfDay
  };

  boot();
})();

// Some webviews only resize the visual viewport while the keyboard is present.
(() => {
  if(!globalThis.visualViewport)return;
  const panel=document.getElementById('taskSheetBackdrop'), viewport=window.visualViewport;
  if(!panel || !viewport)return;
  let frame=0;
  function fit(){
    if(frame || panel.hidden)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(panel.hidden)return;
      panel.style.setProperty('--visible-height',Math.round(viewport.height)+'px');
      panel.style.setProperty('--visible-top',Math.round(viewport.offsetTop)+'px');
      const control=document.activeElement;
      if(!panel.contains(control) || !control.matches('input,textarea,select'))return;
      const sheet=panel.querySelector('.sheet'), box=sheet.getBoundingClientRect(), r=control.getBoundingClientRect();
      if(r.bottom>box.bottom-10)sheet.scrollTop+=r.bottom-box.bottom+10;
      else if(r.top<box.top+10)sheet.scrollTop+=r.top-box.top-10;
    });
  }
  new MutationObserver(()=>{
    if(!panel.hidden)fit();
    else for(const key of ['--visible-height','--visible-top'])panel.style.removeProperty(key);
  }).observe(panel,{attributes:true,attributeFilter:['hidden']});
  viewport.addEventListener('resize',fit,{passive:true});
  viewport.addEventListener('scroll',fit,{passive:true});
})();
