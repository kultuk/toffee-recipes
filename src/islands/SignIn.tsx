// Shows its children only to a signed-in user; otherwise a Google sign-in button
import type { ReactNode } from 'react';
import { useSession, useSignIn } from './backend';

export function errorMessage(error: { error: string; cause?: unknown } | null) {
  if (!error) return '';
  if (error.error === 'ACCESS_DENIED') return 'ההתחברות בוטלה.';
  // The site's own reason, when the backend turned the sign-in down (a blocked account, too many new accounts today)
  const data = (error.cause as { data?: unknown } | undefined)?.data;
  return typeof data === 'string' ? data : 'ההתחברות לא הצליחה. נסו שוב.';
}

export function SignInGate({ children }: { children: ReactNode }) {
  const { isLoading, me } = useSession();
  const { signIn, error } = useSignIn();
  if (isLoading) return <p className="message">טוען…</p>;
  if (!me) {
    return (
      <div className="signin ink">
        <h1>התחברות</h1>
        <p>כדי לכתוב מתכונים צריך להתחבר. המתכונים שלך יהיו זמינים לכל מי שיש לו את הקישור אליהם.</p>
        <button type="button" className="ink primary" onClick={() => signIn()}>התחברות עם Google</button>
        {error && <p className="error" role="alert">{errorMessage(error)}</p>}
      </div>
    );
  }
  return <>{children}</>; // signing out is in the header
}
