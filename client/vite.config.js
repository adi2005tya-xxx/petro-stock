import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
// HTTPS is required for the phone camera (getUserMedia) when not on localhost.
export default defineConfig({
  plugins: [react(), basicSsl()],
  server: { host: true, proxy: { '/api': 'http://localhost:4000' } },
});
