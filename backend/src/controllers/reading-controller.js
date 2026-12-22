import { Router } from 'express';

function readingFields({ id, date, slot, value }) {
  return { id, date, slot, value };
}

export function createReadingController(readings) {
  const router = Router();

  function today(req) {
    return readings.today(req.get('X-Time-Zone') || 'UTC');
  }

  router.post('/readings', async (req, res) => {
    const reading = await readings.create(req.user.id, req.body, today(req));
    res.status(201).json({ reading: readingFields(reading) });
  });

  router.patch('/readings/:id', async (req, res) => {
    const reading = await readings.update(req.user.id, req.params.id, req.body, today(req));
    res.json({ reading: readingFields(reading) });
  });

  router.delete('/readings/:id', async (req, res) => {
    await readings.remove(req.user.id, req.params.id);
    res.status(204).end();
  });

  router.get('/reports', async (req, res) => {
    const report = await readings.report(req.user.id, req.query, today(req));
    const { start, end } = report.range;
    const { count, highest, lowest, average } = report.stats;
    res.json({
      period: report.period,
      range: { start, end },
      stats: { count, highest, lowest, average },
      ...(report.readings ? { readings: report.readings.map(readingFields) } : {}),
    });
  });

  return router;
}
