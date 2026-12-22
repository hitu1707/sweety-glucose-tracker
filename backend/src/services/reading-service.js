import { calendarDate, slots } from '../../../shared/readings.js';
import { ServiceError } from './service-error.js';

function validateDate(date, today) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) {
    throw new ServiceError('invalid_input', 'Choose a valid date.', 'date');
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new ServiceError('invalid_input', 'Choose a valid date.', 'date');
  }
  if (date > today) throw new ServiceError('invalid_input', 'Date cannot be in the future.', 'date');
  return date;
}

function validateReading(body, today) {
  const date = validateDate(body?.date, today);
  const slot = slots.find(({ id }) => id === body?.slot);
  if (!slot) throw new ServiceError('invalid_input', 'Choose a time slot.', 'slot');

  const value = body.value;
  if (value == null || (typeof value === 'string' && !value.trim())) {
    throw new ServiceError('invalid_input', 'Please enter a glucose value.', 'value');
  }
  // Number inputs arrive as strings in the web form. Accept plain base-10 integers.
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(number) || number < 40 || number > 600) {
    throw new ServiceError('invalid_input', 'Enter a whole number between 40 and 600 mg/dl.', 'value');
  }
  return { date, slot, value: number };
}

function readingId(value) {
  if (typeof value !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) {
    throw readingNotFound();
  }
  return value;
}

function reportRange(date, period) {
  const monthStart = `${date.slice(0, 7)}-01`;
  if (period === 'daily') return { start: date, end: date };
  if (period === 'month-to-date') return { start: monthStart, end: date };
  if (period === 'monthly') {
    const lastDay = new Date(Date.parse(`${monthStart}T00:00:00Z`) - 86_400_000);
    const end = lastDay.toISOString().slice(0, 10);
    return { start: `${end.slice(0, 7)}-01`, end };
  }
  throw new ServiceError('invalid_input', 'Choose a valid report period.');
}

function readingNotFound() {
  return new ServiceError('not_found', 'Reading not found.');
}

export function createReadingService(repository, clock) {
  function saveReading(userId, body, today, id = null) {
    const { date, slot, value } = validateReading(body, today);
    return repository.withUserWrite(userId, async (readings) => {
      if (id !== null && !await readings.exists(id)) throw readingNotFound();

      const occupiedSlots = await readings.findSlotsForDate(date, id);
      if (occupiedSlots.length === slots.length) {
        throw new ServiceError('conflict', 'You can add only 4 readings per day.', 'slot');
      }
      if (occupiedSlots.includes(slot.id)) {
        const article = slot.id === 1 ? 'a' : 'an';
        throw new ServiceError('conflict', `You already have ${article} ${slot.label} reading for this date.`, 'slot');
      }

      const reading = { date, slot: slot.id, value };
      return id === null ? readings.insert(reading) : readings.update(id, reading);
    });
  }

  return {
    today(timeZone) {
      try {
        return calendarDate(clock(), timeZone);
      } catch (error) {
        if (error instanceof RangeError) throw new ServiceError('invalid_input', 'Browser time zone is invalid.');
        throw error;
      }
    },

    create(userId, body, today) {
      return saveReading(userId, body, today);
    },

    update(userId, id, body, today) {
      return saveReading(userId, body, today, readingId(id));
    },

    async remove(userId, value) {
      const id = readingId(value);
      await repository.withUserWrite(userId, async (readings) => {
        if (!await readings.remove(id)) throw readingNotFound();
      });
    },

    async report(userId, query, today) {
      const date = validateDate(query.date ?? today, today);
      const period = query.period ?? 'daily';
      const range = reportRange(date, period);
      const daily = period === 'daily';
      const { readings, ...stats } = await repository.summarize(userId, range, daily);
      return { period, range, stats, ...(daily ? { readings } : {}) };
    },
  };
}
