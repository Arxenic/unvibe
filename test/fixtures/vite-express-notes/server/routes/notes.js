const express = require('express');
const db = require('../db');

const router = express.Router();

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT * FROM notes ORDER BY id DESC').all());
});

router.post('/', (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'text is required' });
  const info = db.prepare('INSERT INTO notes (text) VALUES (?)').run(text);
  res.status(201).json({ id: info.lastInsertRowid, text });
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM notes WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

module.exports = router;
