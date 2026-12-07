// Tags as chips, with suggestions from tags already on the site; typing a new one adds it
import { useState, type KeyboardEvent } from 'react';

const MAX_TAGS = 8;
const MAX_LENGTH = 20;

export function TagInput({ value, onChange, known }: { value: string[]; onChange: (tags: string[]) => void; known: string[] }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = text.trim();
  const matches = known
    .filter((t) => !value.includes(t) && (!typed || t.includes(typed)))
    .sort((a, b) => Number(b.startsWith(typed)) - Number(a.startsWith(typed)) || a.localeCompare(b, 'he'))
    .slice(0, 8);
  // The typed text as a new tag, unless it's already a suggestion or chosen
  const options = typed && !known.includes(typed) && !value.includes(typed) ? [...matches, typed] : matches;
  const full = value.length >= MAX_TAGS;

  function add(tag: string) {
    const t = tag.trim().slice(0, MAX_LENGTH);
    if (t && !value.includes(t) && !full) onChange([...value, t]);
    setText('');
    setActive(0);
  }

  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (options.length && open) add(options[Math.min(active, options.length - 1)]);
      else add(text);
    } else if (e.key === 'Backspace' && !text && value.length) {
      onChange(value.slice(0, -1));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  return (
    <div className="tag-input">
      <div className="chips-box">
        {value.map((t) => (
          <span key={t} className="chip">
            {t}
            <button type="button" aria-label={`הסרת התגית ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>✕</button>
          </span>
        ))}
        {!full && (
          <input
            value={text}
            maxLength={MAX_LENGTH}
            placeholder={value.length ? 'עוד תגית' : 'למשל: מאפה, טבעוני'}
            role="combobox"
            aria-label="תגיות"
            aria-expanded={open && options.length > 0}
            aria-controls="tag-options"
            onChange={(e) => { setText(e.target.value.replace(/[,،]/g, '')); setOpen(true); setActive(0); }}
            onFocus={() => setOpen(true)}
            onBlur={() => { setOpen(false); if (typed) add(typed); }}
            onKeyDown={key}
          />
        )}
      </div>
      {open && options.length > 0 && (
        <ul className="tag-options ink" id="tag-options" role="listbox">
          {options.map((t, i) => (
            <li
              key={t}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); add(t); }}
            >
              {t === typed && !known.includes(t) ? <>הוספת תגית חדשה: <strong>{t}</strong></> : t}
            </li>
          ))}
        </ul>
      )}
      {full && <p className="note">אפשר עד {MAX_TAGS} תגיות.</p>}
    </div>
  );
}
