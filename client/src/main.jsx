import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import AdminApp from './admin/AdminApp.jsx';
import './style.css';

// /admin is the platform admin portal; everything else is the pump app
const isAdmin = location.pathname.replace(/\/+$/, '') === '/admin';
createRoot(document.getElementById('root')).render(isAdmin ? <AdminApp /> : <App />);
