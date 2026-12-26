import { type FormEvent, useEffect, useState } from 'react';

/** The one input of the product. Large at the start, small in the bar above a brief. */
export function SearchBox({ value, large = false, busy, problem, onSubmit }: { value: string; large?: boolean; busy: boolean; problem?: string | null; onSubmit(text: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const id = large ? 'ask' : 'ask-again';
  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(text.trim());
  }
  return (
    <form className={large ? 'ask' : 'ask small'} role="search" onSubmit={submit}>
      <label className="sr" htmlFor={id}>Company, industry or topic</label>
      <input id={id} name="q" value={text} maxLength={300} autoComplete="off" autoFocus={large} enterKeyHint="search" placeholder={large ? 'Company, industry or topic' : 'Look up another'}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined} onChange={(e) => setText(e.target.value)} onFocus={(e) => { if (!large) e.target.select(); }} />
      <button className={large ? 'pri' : 'icon'} disabled={busy}>
        {large ? (busy ? 'One moment' : 'Get the brief') : <><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.500" cy="8.500" r="5.500" /><path d="m13 13 4.500 4.500" /></svg><span className="sr">Get the brief</span></>}
      </button>
      {problem && <p id={`${id}-problem`} className="problem" role="alert">{problem}</p>}
    </form>
  );
}
