import { BadgeCheck, Building2, Check, LogOut, Mail } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { Button } from "@/components/ui/Button";
import { Avatar, Badge, Card, PageHeader } from "@/components/ui/Display";
import { Input } from "@/components/ui/Field";
import { formatDate } from "@/lib/format";
import { ORG_ROLE_LABEL } from "@/lib/taskMeta";
import { logout, updateProfile } from "@/store/authSlice";
import { useAppDispatch, useAppSelector, useToast } from "@/store/hooks";
import { orgSwitched } from "@/store/orgSlice";

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="grid gap-6 border-b border-slate-200 py-8 first:pt-0 last:border-0 md:grid-cols-3">
      <div>
        <h2 className="font-semibold text-slate-900">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      <div className="md:col-span-2">{children}</div>
    </div>
  );
}

export function ProfilePage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const toast = useToast();
  const user = useAppSelector((s) => s.auth.user);
  const orgs = useAppSelector((s) => s.org.orgs);
  const currentOrgId = useAppSelector((s) => s.org.currentOrgId);

  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => setFullName(user?.full_name ?? ""), [user?.full_name]);

  if (!user) return null;
  const dirty = fullName.trim() !== user.full_name && fullName.trim().length > 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    setSaving(true);
    try {
      await dispatch(updateProfile({ full_name: fullName.trim() })).unwrap();
      toast("success", "Profile updated");
    } catch (err) {
      toast("error", String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="Profile" description="Manage your personal details and organizations." />

      <Card className="mb-8 overflow-hidden">
        <div className="h-24 bg-gradient-to-r from-indigo-500 to-violet-600" />
        <div className="flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end">
          <Avatar name={user.full_name} seed={user.id} size="xl" className="-mt-8 ring-4 ring-white" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-slate-900">{user.full_name}</h2>
            <p className="flex items-center gap-1.5 text-sm text-slate-500">
              <Mail className="size-4" />
              {user.email}
              {user.is_email_verified && <BadgeCheck className="size-4 text-emerald-500" aria-label="Verified" />}
            </p>
          </div>
          <p className="text-sm text-slate-500">Member since {formatDate(user.created_at)}</p>
        </div>
      </Card>

      <Card className="px-6 py-8">
        <Section title="Personal information" description="This is how teammates see you across TaskFlow.">
          <form onSubmit={save} className="max-w-md space-y-4">
            <Input label="Full name" required maxLength={200} value={fullName} onChange={(e) => setFullName(e.target.value)} />
            <Input
              label="Email address"
              value={user.email}
              disabled
              hint={user.is_email_verified ? "Verified" : "Not verified yet"}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={!dirty} loading={saving}>
                Save changes
              </Button>
              {dirty && (
                <Button variant="ghost" onClick={() => setFullName(user.full_name)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Section>

        <Section title="Organizations" description="Organizations you belong to and your role in each.">
          <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
            {orgs.map((org) => {
              const current = org.id === currentOrgId;
              return (
                <li key={org.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                    <Building2 className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{org.name}</p>
                    <p className="text-xs text-slate-500">Created {formatDate(org.created_at)}</p>
                  </div>
                  <Badge>{ORG_ROLE_LABEL[org.role]}</Badge>
                  {current ? (
                    <span className="inline-flex w-20 items-center justify-end gap-1 text-xs font-medium text-indigo-600">
                      <Check className="size-3.5" /> Current
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-20"
                      onClick={() => {
                        dispatch(orgSwitched(org.id));
                        navigate("/");
                      }}
                    >
                      Switch
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>

        <Section title="Session" description="Sign out of TaskFlow on this device.">
          <Button variant="secondary" icon={<LogOut className="size-4" />} onClick={() => dispatch(logout())}>
            Sign out
          </Button>
        </Section>
      </Card>
    </>
  );
}
