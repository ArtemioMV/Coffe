"use client";
import { useEffect, useState } from "react";
import { loadBusiness, type PublicBusiness } from "@/lib/business-client";

type Business = Pick<PublicBusiness, "name" | "ruc" | "address">;

export function FooterBusiness({ fallback, field }: { fallback: Business; field: keyof Business }) {
  const [value, setValue] = useState<Business>(fallback);
  useEffect(() => {
    let active = true;
    loadBusiness().then(data => { if (active) setValue(data); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const displayed = value[field] || fallback[field];
  return <>{field === "ruc" && displayed ? `RUC ${displayed}` : displayed}</>;
}
