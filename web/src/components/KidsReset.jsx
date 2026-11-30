import { useState } from 'react';
import { api, formatDate } from '../api.js';

// Kids mode is switched on in the PS5 app, locked with a PIN. This page can hand out a
// one-time code that unlocks it if the PIN is forgotten.
export default function KidsReset() {
  const [code, setCode] = useState(null);
  const [error, setError] = useState('');
  async function make() {
    setError('');
    try { setCode(await api.kidsResetCode()); } catch (e) { setError(e.message); }
  }
  return (
    <section className="card" aria-labelledby="h-kids">
      <h2 id="h-kids">PS5 Kids mode</h2>
      <p className="muted small">Kids mode is switched on in the PS5 app (Settings), with a PIN you choose. It only shows and downloads games up to the age you set. Forgot the PIN? Get a code here and enter it on the PS5 instead of the PIN.</p>
      <button className="btn" onClick={make}>Get a reset code</button>
      {code && (
        <p className="small" role="status">
          <span className="kids-code">{code.code}</span><br />
          Works once, until {formatDate(code.expiresAt, true)}.
        </p>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}
