import { LogIn, Store } from "lucide-react";
import { useState, type FormEvent } from "react";
import { signIn } from "./auth";

export function LoginPage({ onBrowseStore }: { onBrowseStore: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);
    const message = await signIn(email.trim(), password);
    setIsSubmitting(false);
    if (message) {
      setError(message);
    }
  }

  return (
    <div className="login-shell">
      <section aria-labelledby="login-title" className="panel login-card">
        <div className="brand">
          <div className="brand-mark">R</div>
          <div>
            <strong>Riftgate Vault</strong>
            <span>Admin console</span>
          </div>
        </div>

        <h1 id="login-title">Sign in</h1>
        <p className="muted">Admin access only. Customers can browse the storefront without an account.</p>

        <form className="login-form" onSubmit={(event) => void handleSubmit(event)}>
          <label className="field">
            <span>Email</span>
            <input
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>

          {error ? (
            <p className="login-error" role="alert">
              {error}
            </p>
          ) : null}

          <button className="button button-primary" disabled={isSubmitting} type="submit">
            <LogIn size={16} />
            {isSubmitting ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <button className="button login-store-link" onClick={onBrowseStore} type="button">
          <Store size={16} />
          Browse the storefront
        </button>
      </section>
    </div>
  );
}
