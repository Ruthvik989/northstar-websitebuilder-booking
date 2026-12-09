import { FormEvent, useState } from 'react';
import { ArrowUpRight, Mail } from 'lucide-react';
import { sendSignInLink } from '../auth/useAuth';

interface SignInPanelProps {
  title: string;
  description: string;
  returnPath: string;
}

export default function SignInPanel({ title, description, returnPath }: SignInPanelProps) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setSending(true);
    try {
      await sendSignInLink(email.trim(), returnPath);
      setMessage('Check your email for a secure sign-in link.');
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not send the sign-in link.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="app-panel signin-panel">
      <span className="eyebrow"><span className="status-dot" /> NORTHSTAR / PRIVATE ACCESS</span>
      <h2>{title}</h2>
      <p>{description}</p>
      <form className="app-form" onSubmit={submit}>
        <label className="field">
          Email address
          <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <button className="button button--dark" type="submit" disabled={sending}>
          <Mail size={15} /> {sending ? 'Sending link…' : 'Email me a sign-in link'} <ArrowUpRight size={14} />
        </button>
      </form>
      {message && <p className="app-notice" role="status">{message}</p>}
      {error && <p className="app-error" role="alert">{error}</p>}
      <small>New customer accounts are created when you request a sign-in link. Studio owner access must be granted by the owner.</small>
    </section>
  );
}
