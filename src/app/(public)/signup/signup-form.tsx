"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { signupAction, type FormState } from "../actions";

export function SignupForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(signupAction, {});
  if (state.message) {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-md bg-brand-50 p-3 text-sm text-brand-900">
          {state.message}
        </p>
        <Link href="/login" className="block text-center text-sm font-medium text-brand-700 underline">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <h1 className="text-lg font-semibold">Create a claimant account</h1>
      <p className="text-sm text-slate-600">
        For beneficiaries filing a claim. Staff accounts are created by an administrator.
      </p>
      {state.error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {state.error}
        </p>
      )}
      <FormField label="Full name" name="fullName" autoComplete="name" errors={state.fieldErrors?.fullName} />
      <FormField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        errors={state.fieldErrors?.email}
      />
      <FormField
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters, with upper and lower case letters and a number."
        errors={state.fieldErrors?.password}
      />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Creating account…" : "Create account"}
      </button>
      <p className="text-center text-sm text-slate-600">
        Already registered?{" "}
        <Link href="/login" className="font-medium text-brand-700 underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
