import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import AdminApp from './admin/AdminApp.jsx';
import './style.css';

// /admin = platform admin portal; /<pump-code> = that petrol pump's own link; / = the app
const seg = location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
const isAdmin = seg === 'admin';
export const PUMP_CODE = !isAdmin && /^[a-z0-9._-]+$/.test(seg) ? seg : '';
if (PUMP_CODE) { try { localStorage.setItem('pump-code', PUMP_CODE); } catch { /* ignore */ } }
createRoot(document.getElementById('root')).render(isAdmin ? <AdminApp /> : <App />);
