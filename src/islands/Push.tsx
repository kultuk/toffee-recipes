// Push notifications on this device: a switch ("עריכת פרטים", /admin/), and the question asked after
// a recipe is suggested for the main page. The browser asks for permission only after a click, so neither asks by itself.
import { useState } from 'react';
import { errorText, usePush } from './backend';

const INSTALL_HINT = 'באייפון אפשר לקבל התראות רק מהאפליקציה: בספארי, שיתוף ← "הוספה למסך הבית", ולפתוח את האתר משם.';

export function PushSwitch({ label }: { label: string }) {
  const { state, enable, disable } = usePush();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (state === 'loading') return null;
  if (state === 'unsupported') return <p className="note">הדפדפן הזה לא יכול לקבל התראות מהאתר.</p>;
  if (state === 'needs-install') return <p className="note">{INSTALL_HINT}</p>;
  if (state === 'denied') return <p className="note">ההתראות מהאתר חסומות בהגדרות של הדפדפן או של הטלפון.</p>;
  async function toggle() {
    setBusy(true);
    setError('');
    try { await (state === 'on' ? disable() : enable()); } catch (err) { setError(errorText(err)); }
    setBusy(false);
  }
  return (
    <>
      <label className="switch">
        <input type="checkbox" role="switch" checked={state === 'on'} disabled={busy} onChange={toggle} />
        <span className="track" aria-hidden="true" />
        <span>{label}</span>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

const ASKED_KEY = 'toffee.pushAsked';

// "רוצה לקבל התראה כשהמתכון יאושר?", while a recipe waits for approval, until answered on this device
export function PushAsk() {
  const { state, enable } = usePush();
  const [asked, setAsked] = useState(() => localStorage.getItem(ASKED_KEY) === '1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (asked || (state !== 'off' && state !== 'needs-install')) return null;
  const done = () => { localStorage.setItem(ASKED_KEY, '1'); setAsked(true); };
  async function yes() {
    setBusy(true);
    try { await enable(); done(); } catch (err) { setError(errorText(err)); }
    setBusy(false);
  }
  return (
    <div className="push-ask ink" role="status">
      {state === 'needs-install' ? (
        <>
          <p>רוצה לקבל התראה כשהמתכון יאושר? {INSTALL_HINT}</p>
          <div className="row"><button type="button" className="ink" onClick={done}>הבנתי</button></div>
        </>
      ) : (
        <>
          <p>רוצה לקבל התראה כשהמתכון יאושר?</p>
          <div className="row">
            <button type="button" className="ink primary" disabled={busy} onClick={yes}>כן, להפעיל התראות</button>
            <button type="button" className="ink" onClick={done}>לא עכשיו</button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
