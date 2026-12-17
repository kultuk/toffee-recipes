// The phone's view switch, for React pages (user pages); the main page has ViewSwitch.astro. See src/lib/view.ts.
import { useState } from 'react';
import { GRID_ICON, ONE_ICON, currentView, setView, type View } from '../lib/view';

export function ViewSwitch() {
  const [view, set] = useState<View>(currentView);
  const button = (v: View, label: string, icon: string) => (
    <button type="button" className="ink" aria-pressed={view === v} aria-label={label} title={label} onClick={() => { setView(v); set(v); }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon }} />
    </button>
  );
  return (
    <div className="view-switch" role="group" aria-label="תצוגת המתכונים">
      {button('one', 'כרטיס אחד בשורה', ONE_ICON)}
      {button('grid', '3 מתכונים בשורה', GRID_ICON)}
    </div>
  );
}
