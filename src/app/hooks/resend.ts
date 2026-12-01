"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/trpc/react";

export const useResend = () => {
  const [error2, setError] = useState("");
  const [message, setMessage] = useState("");
  const mutation = api.user.resendVerification.useMutation();

  const resend = async (e: FormEvent, email: string) => {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      setMessage(await mutation.mutateAsync({ email }));
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to send verification email.",
      );
    }
  };

  return { resend, error2, message, isLoading2: mutation.isPending };
};
