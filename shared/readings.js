export const slots = [
  { id: 1, label: 'Morning (fasting)' },
  { id: 2, label: 'After breakfast' },
  { id: 3, label: 'After lunch' },
  { id: 4, label: 'After dinner' },
];

export function calendarDate(date = new Date(), timeZone) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (name) => parts.find(({ type }) => type === name).value;
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}
