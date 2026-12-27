"use client";

import type { ReactNode } from "react";

import { createContext, useContext } from "react";

const PhoneRequestContext = createContext(false);

export function PhoneRequestProvider({ children, phone }: { children: ReactNode; phone: boolean }) {
  return <PhoneRequestContext.Provider value={phone}>{children}</PhoneRequestContext.Provider>;
}

export function usePhoneRequest() {
  return useContext(PhoneRequestContext);
}
