'use client';

import { type FormEvent, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { Flag } from './flag';

export function SignIn() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [email, setEmail] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setState('sending');
    const result = await getSupabaseBrowserClient()?.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
    setState(!result || result.error ? 'failed' : 'sent');
  }
  return (
    <main className="splash"><form onSubmit={submit}>
      <Flag group="logo" size={48} /><h1>Signal Engine</h1>
      {state === 'sent' ? <p role="status">Check {email} for a sign-in link. You can close this tab.</p> : <>
        <p>Sign in to keep your readouts and see what changes between them.</p>
        <label htmlFor="email">Work email</label>
        <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="primary" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Email me a link'}</button>
        {state === 'failed' && <p role="alert">We could not send that link. Check the address and try again.</p>}
      </>}
    </form></main>
  );
}
