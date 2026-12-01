"use client";

import { SessionProvider } from "next-auth/react";
import React, { type FC, type ReactNode } from "react";
import type { Session } from "next-auth"; 

interface ProviderProps {
  session: Session | null;
  children: ReactNode;
}

const Provider: FC<ProviderProps> = ({ session, children }) => {
  return <SessionProvider session={session}>{children}</SessionProvider>;
};

export default Provider;
