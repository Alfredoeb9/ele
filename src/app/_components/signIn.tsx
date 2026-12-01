"use client";
import React, { type FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { type Session } from "next-auth";
import { useSession, signIn, getSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAppDispatch } from "@/redux/hooks";
import { login, type UserAuthProps } from "../redux/features/AuthContext";
import { useResend } from "../hooks/resend";

const transformSessionToUserAuthProps = (session: Session): UserAuthProps => {
  return {
    isError: false,
    isSuccess: true,
    isLoading: false,
    message: "User authenticated successfully",
    user: {
      id: session.user.id,
      username: session.user.username,
      email: session.user.email!,
      firstName: session.user.firstName,
      role: session.user.role,
      lastName: session.user.lastName,
    },
  };
};

const SignIn = () => {
  const { data: session, status } = useSession();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState<string>("");
  const [, setLoading] = useState<boolean>(false);
  const [spinnerLoading] = useState<boolean>(false);
  const [verifyEmail, setVerifyEmail] = useState<boolean>(false);
  const [password, setPassword] = useState<string>("");
  const [error, setError] = useState<string>("");
  const { resend, error2, message: resendMessage, isLoading2 } = useResend();
  const [show, setShow] = useState({ password: false });

  const callbackUrl = useMemo(() => {
    const callback = searchParams.get("callbackUrl");
    // Only allow internal paths for security
    if (callback && callback.startsWith("/") && !callback.startsWith("//")) {
      return decodeURIComponent(callback);
    }
    return "/";
  }, [searchParams]);

  useEffect(() => {
    if (status === "authenticated" && session) {
      dispatch(login(transformSessionToUserAuthProps(session)));
      router.push(callbackUrl);
    }
  }, [status, session, callbackUrl, router, dispatch]);

  useEffect(() => {
    if (error2) {
      setError(error2);
    }
  }, [resend, error2]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (email === "" || password === "") {
        return setError("Please provide a email and password");
      }

      const result =await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (!result?.ok) {
        const errorMessage = result?.error || "Sign in failed";
        setError(errorMessage);
        
        if (errorMessage.includes("Email is not verified")) {
          setVerifyEmail(true);
        }
        return;
      }

      const newSession = await getSession();
      
      if (!newSession) {
        setError("Error: cannot find user");
        return;
      }

      dispatch(login(transformSessionToUserAuthProps(newSession)));
      
      router.push(callbackUrl);

    } catch (error) {
      console.error("Login error:", error);
      setError("An unexpected error occurred");
    } finally {
      setLoading(false);

      if (error) {
        setEmail("");
        setPassword("");
        setShow({ password: false });
        setVerifyEmail(false);
      }
    }
  };

  const resendEmail = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await resend(e, email);
    } catch (error) {
      setError(error as string);
    }
  };

  return (
    <div className="flex min-h-full w-96 flex-1 flex-col justify-center px-6 py-12 lg:px-8">
      {isLoading2 || spinnerLoading ? (
        <p>this is suppose to be a spinner</p>
      ) : (
        <section className="w-full rounded-lg px-2.5 shadow dark:border dark:border-gray-700 dark:bg-gray-800 sm:max-w-md md:mt-0">
          <h3 className="mt-10 text-center text-2xl font-bold leading-9 tracking-tight text-white">
            Log In
          </h3>
          <form className="space-y-6" onSubmit={handleSubmit}>
            <div>
              <label
                htmlFor="email"
                className="block text-sm font-medium leading-6 text-white"
              >
                Email:
              </label>
              <input
                className="mt-2 block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6"
                type="email"
                onChange={(e) => setEmail(e.target.value)}
                value={email}
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium leading-6 text-white"
                >
                  Password:
                </label>
                <span
                  className="text-sm font-semibold text-indigo-600 hover:text-indigo-500"
                  onClick={() => setShow({ ...show, password: !show.password })}
                >
                  <p className="font-semibold text-indigo-600 hover:text-indigo-500">
                    Show Password
                  </p>
                </span>
              </div>
              <input
                name="password"
                required
                type={`${show.password ? "text" : "password"}`}
                onChange={(e) => setPassword(e.target.value)}
                value={password}
                className="mt-2 block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6"
              />
            </div>

            <button
              className="flex w-full justify-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold leading-6 text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:bg-slate-500"
              disabled={
                isLoading2 ||
                email === "" ||
                password === "" ||
                email.length === 0
              }
            >
              Log in
            </button>

            {error && <div className="text-red-500">{error.toString()}</div>}
          </form>

          <p className="mt-10 text-sm text-white hover:text-white">
            <Link href={"/forgot-password"}>Forgot Password?</Link>
          </p>

          {verifyEmail && (
            <div className="mt-10 text-center text-sm text-white">
              Your email is not verified. Please click on the Verify Email link
              in the email registered with or click resend email to receive a
              new email.
              <br />
              <button
                className="mt-2 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold leading-6 text-white hover:text-indigo-500"
                onClick={resendEmail}
              >
                RESEND EMAIL
              </button>
              {resendMessage && (
                <p className="mt-2 text-sm text-green-300">{resendMessage}</p>
              )}
            </div>
          )}
        </section>
      )}
      <p className="mt-10 text-center text-sm text-white">
        Don't have an account?{" "}
        <Link
          className="font-semibold leading-6 text-indigo-600 hover:text-indigo-500"
          href={"/sign-up"}
        >
          Sign up
        </Link>
      </p>
    </div>
  );
};

export default SignIn;
