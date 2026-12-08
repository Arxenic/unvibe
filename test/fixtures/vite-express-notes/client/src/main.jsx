import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import Notes from './pages/Notes';
import Stats from './pages/Stats';

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <nav style={{ display: 'flex', gap: 12, fontFamily: 'system-ui' }}><Link to="/">Notes</Link><Link to="/stats">Stats</Link></nav>
    <Routes>
      <Route path="/" element={<Notes />} />
      <Route path="/stats" element={<Stats />} />
    </Routes>
  </BrowserRouter>
);
