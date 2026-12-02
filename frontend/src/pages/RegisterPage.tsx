import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";

import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/Display";
import { Input } from "@/components/ui/Field";
import { register } from "@/store/authSlice";
import { useAppDispatch } from "@/store/hooks";

import { PasswordInput } from "./LoginPage";

const MIN_PASSWORD = 8;

export function RegisterPage() {
  const dispatch = useAppDispatch();
  const location = useLocation();
  const [form, setForm] = useState({ full_name: "", email: "", password: "", organization_name: "" });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);

  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const passwordTooShort = form.password.length > 0 && form.password.length < MIN_PASSWORD;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTriedSubmit(true);
    if (form.password.length < MIN_PASSWORD) return;
    setError(null);
    setSubmitting(true);
    try {
      await dispatch(
        register({
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          password: form.password,
          organization_name: form.organization_name.trim(),
        }),
      ).unwrap();
    } catch (err) {
      setError(typeof err === "string" ? err : "Registration failed");
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Create your workspace"
      subtitle={
        <>
          Already have an account?{" "}
          <Link to="/login" state={location.state} className="font-medium text-indigo-600 hover:text-indigo-500">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5">
        {error && <ErrorBanner message={error} />}
        <Input
          label="Full name"
          required
          maxLength={200}
          autoComplete="name"
          autoFocus
          value={form.full_name}
          onChange={(e) => set("full_name")(e.target.value)}
          placeholder="Ada Lovelace"
        />
        <Input
          label="Work email"
          type="email"
          required
          autoComplete="email"
          value={form.email}
          onChange={(e) => set("email")(e.target.value)}
          placeholder="you@company.com"
        />
        <PasswordInput
          label="Password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          value={form.password}
          onChange={set("password")}
          hint={`At least ${MIN_PASSWORD} characters`}
          error={passwordTooShort && triedSubmit ? `Use at least ${MIN_PASSWORD} characters` : null}
        />
        <Input
          label="Organization name"
          required
          maxLength={200}
          autoComplete="organization"
          value={form.organization_name}
          onChange={(e) => set("organization_name")(e.target.value)}
          placeholder="Acme Inc."
          hint="You'll be its owner."
        />
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
