import { Router } from 'express';

export function createReadingController(readings) {
  const router = Router();

  router.use((req, res, next) => {
    req.today = readings.today(req.get('X-Time-Zone') || 'UTC');
    next();
  });

  router.post('/readings', async (req, res) => {
    const reading = await readings.create(req.user.id, req.body, req.today);
    res.status(201).json({ reading });
  });

  router.patch('/readings/:id', async (req, res) => {
    const reading = await readings.update(req.user.id, req.params.id, req.body, req.today);
    res.json({ reading });
  });

  router.delete('/readings/:id', async (req, res) => {
    await readings.remove(req.user.id, req.params.id);
    res.status(204).end();
  });

  router.get('/reports', async (req, res) => {
    const report = await readings.report(req.user.id, req.query, req.today);
    res.json(report);
  });

  return router;
}
