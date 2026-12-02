import { Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";

import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/Display";
import { Input } from "@/components/ui/Field";
import { login } from "@/store/authSlice";
import { useAppDispatch } from "@/store/hooks";

export function PasswordInput(props: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  autoComplete: string;
  hint?: string;
  error?: string | null;
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        label={props.label}
        type={visible ? "text" : "password"}
        required
        minLength={props.minLength}
        maxLength={128}
        autoComplete={props.autoComplete}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        hint={props.hint}
        error={props.error}
        className="pr-10"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        className="absolute top-[26px] right-0 flex h-10 w-10 items-center justify-center text-slate-400 hover:text-slate-600"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function LoginPage() {
  const dispatch = useAppDispatch();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // On success GuestOnly redirects to the page the user was trying to reach.
      await dispatch(login({ email: email.trim(), password })).unwrap();
    } catch (err) {
      setError(typeof err === "string" ? err : "Sign in failed");
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Sign in to your account"
      subtitle={
        <>
          New to TaskFlow?{" "}
          <Link to="/register" state={location.state} className="font-medium text-indigo-600 hover:text-indigo-500">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate={false}>
        {error && <ErrorBanner message={error} />}
        <Input
          label="Email address"
          type="email"
          required
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
        />
        <PasswordInput label="Password" autoComplete="current-password" value={password} onChange={setPassword} />
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
