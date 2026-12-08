const express = require('express');
const db = require('./db');
const notesRouter = require('./routes/notes');

const app = express();
app.use(express.json());
app.use('/api/notes', notesRouter);

app.get('/api/stats', (req, res) => {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM notes').get();
  res.json({ count });
});

const PORT = process.env.API_PORT || 5050;
app.listen(PORT, () => console.log(`API listening on port ${PORT}`));
