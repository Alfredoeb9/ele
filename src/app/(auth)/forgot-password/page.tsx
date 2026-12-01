"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/trpc/react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const requestReset = api.user.requestPasswordReset.useMutation({
    onSuccess: setMessage,
    onError: (error) => setMessage(error.message),
  });

  return (
    <div className="mx-auto flex min-h-screen flex-col items-center justify-center bg-stone-900 px-6 py-8">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          requestReset.mutate({ email });
        }}
      >
        <h1 className="text-2xl font-bold text-white">Forgot Password</h1>
        <label className="block text-white" htmlFor="reset-email">
          Email address
        </label>
        <input
          id="reset-email"
          className="w-full rounded-md px-3 py-2 text-gray-900"
          type="email"
          autoComplete="email"
          required
          maxLength={255}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button
          className="w-full rounded-md bg-indigo-600 px-3 py-2 font-semibold text-white disabled:bg-slate-500"
          type="submit"
          disabled={requestReset.isPending}
        >
          {requestReset.isPending ? "Sending..." : "Send reset link"}
        </button>
        {message && <p className="text-white">{message}</p>}
        <Link className="text-indigo-300" href="/sign-in">
          Back to sign in
        </Link>
      </form>
    </div>
  );
}
