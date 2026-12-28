// The timeline view turns the stored records and the stored check-ins into one
// row per day. A day holds the entries of that day and the check-in that the
// person typed by hand. Nothing on the row is scored, counted as a streak, or
// written by a rule.

export function dateOf(isoTime) {
  return String(isoTime ?? '').slice(0, 10);
}

export function buildDayRows({ records = [], checkIns = {}, eventTags = [] } = {}) {
  const dates = new Set(Object.keys(checkIns));
  for (const record of records) {
    const date = dateOf(record?.createdAt);
    if (date.length === 10) dates.add(date);
  }
  return [...dates].sort().reverse().map((date) => {
    const saved = checkIns[date] ?? {};
    const savedTags = Array.isArray(saved.tags) ? saved.tags : [];
    const entries = records
      .filter((record) => dateOf(record?.createdAt) === date)
      .map((record) => ({
        id: record.id ?? '',
        title: record.title ?? 'Untitled note',
        timeLabel: String(record.createdAt ?? '').slice(11, 19),
      }));
    return {
      date,
      entries,
      checkIn: { note: saved.note ?? '', tags: savedTags },
      hasCheckIn: Boolean(saved.note) || savedTags.length > 0,
      tagButtons: eventTags.map((tag) => ({ label: tag, active: savedTags.includes(tag) })),
    };
  });
}

export function applyCheckIn(checkIns, input) {
  const date = String(input?.date ?? '').slice(0, 10);
  const next = { ...checkIns };
  if (date.length !== 10) return next;
  next[date] = {
    note: String(input?.note ?? ''),
    tags: Array.isArray(input?.tags) ? input.tags.map((tag) => String(tag)) : [],
    updatedAt: String(input?.updatedAt ?? new Date().toISOString()),
  };
  return next;
}
