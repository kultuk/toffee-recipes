// Tags as chips, picked from the site's tag list (convex/tags.ts); users can't make up new ones
import { useState, type KeyboardEvent } from 'react';
import { TAG_GROUPS, isTag } from '../../convex/tags';

const MAX_TAGS = 8;
const MAX_LENGTH = 20;

export function TagInput({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = text.trim();
  // Nothing typed: every tag left, by group. Typed: the tags containing it, those starting with it first.
  const groups = TAG_GROUPS.map((g) => ({ name: g.name, tags: g.tags.filter((t) => !value.includes(t) && (!typed || t.includes(typed))) }))
    .filter((g) => g.tags.length);
  const options = typed
    ? groups.flatMap((g) => g.tags).sort((a, b) => Number(b.startsWith(typed)) - Number(a.startsWith(typed)) || a.localeCompare(b, 'he'))
    : groups.flatMap((g) => g.tags);
  const full = value.length >= MAX_TAGS;

  function add(tag: string) {
    if (isTag(tag) && !value.includes(tag) && !full) onChange([...value, tag]);
    setText('');
    setActive(0);
  }

  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (options.length) add(options[Math.min(active, options.length - 1)]);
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
            placeholder={value.length ? 'עוד תגית' : 'בחירת תגיות, למשל: מאפה, טבעוני'}
            role="combobox"
            aria-label="תגיות"
            aria-expanded={open && options.length > 0}
            aria-controls="tag-options"
            onChange={(e) => { setText(e.target.value.replace(/[,،]/g, '')); setOpen(true); setActive(0); }}
            onFocus={() => setOpen(true)}
            onBlur={() => { setOpen(false); if (isTag(typed)) add(typed); else setText(''); }}
            onKeyDown={key}
          />
        )}
      </div>
      {open && typed && !options.length && <p className="note">אין תגית כזאת. אפשר לבחור רק מהרשימה.</p>}
      {open && options.length > 0 && (
        <ul className="tag-options ink" id="tag-options" role="listbox">
          {typed
            ? options.map((t, i) => <Option key={t} tag={t} selected={i === active} onPick={add} />)
            : groups.map((g) => (
              <li key={g.name} role="presentation">
                <p className="tag-group">{g.name}</p>
                <ul role="group" aria-label={g.name}>
                  {g.tags.map((t) => <Option key={t} tag={t} selected={options.indexOf(t) === active} onPick={add} />)}
                </ul>
              </li>
            ))}
        </ul>
      )}
      {full && <p className="note">אפשר עד {MAX_TAGS} תגיות.</p>}
    </div>
  );
}

function Option({ tag, selected, onPick }: { tag: string; selected: boolean; onPick: (t: string) => void }) {
  return (
    <li role="option" aria-selected={selected} onMouseDown={(e) => { e.preventDefault(); onPick(tag); }}>
      {tag}
    </li>
  );
}
