import Meter from './pages/Meter.jsx';

// Standalone version: no backend or login. Readings are stored in this browser.
export default function App() {
  return (
    <div>
      <header><b>⛽ Petrol Pump Meter</b></header>
      <main><Meter /></main>
    </div>
  );
}
