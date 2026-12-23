import { useEffect, useState } from 'react';
import { api } from './api.js';

// The WhatsApp message templates the owner designed (one per kind can be "in use"). Loaded once and shared by every screen that sends a message.
let cache = null; const subs = new Set();
export async function loadTemplates() {
  try { const d = await api('customers?templates=1'); setTemplates(d.templates); } catch { /* the built-in message is used */ }
  return cache;
}
export function setTemplates(t) { cache = t; subs.forEach((f) => f(t)); }
export function useTemplates() {
  const [t, setT] = useState(cache);
  useEffect(() => { subs.add(setT); if (cache) setT(cache); else loadTemplates(); return () => subs.delete(setT); }, []);
  const active = (kind) => ((t || []).find((x) => x.kind === kind && x.active) || {}).body || null;
  return { templates: t || [], active, reload: loadTemplates };
}
