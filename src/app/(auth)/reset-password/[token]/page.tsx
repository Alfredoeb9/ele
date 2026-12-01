"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/trpc/react";

export default function ResetPasswordPage({
  params,
}: {
  params: { token: string };
}) {
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const resetPassword = api.user.resetPassword.useMutation({
    onSuccess: (result) => {
      setPassword("");
      setMessage(result);
    },
    onError: (error) => setMessage(error.message),
  });

  return (
    <div className="mx-auto flex min-h-screen flex-col items-center justify-center bg-stone-900 px-6 py-8">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          resetPassword.mutate({ token: params.token, password });
        }}
      >
        <h1 className="text-2xl font-bold text-white">Reset Password</h1>
        <label className="block text-white" htmlFor="new-password">
          New password
        </label>
        <input
          id="new-password"
          className="w-full rounded-md px-3 py-2 text-gray-900"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={128}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button
          className="w-full rounded-md bg-indigo-600 px-3 py-2 font-semibold text-white disabled:bg-slate-500"
          type="submit"
          disabled={resetPassword.isPending}
        >
          {resetPassword.isPending ? "Updating..." : "Update password"}
        </button>
        {message && <p className="text-white">{message}</p>}
        <Link className="text-indigo-300" href="/sign-in">
          Back to sign in
        </Link>
      </form>
    </div>
  );
}
