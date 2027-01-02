"use client";

import { RoleGuard } from "@/components/auth/role-guard";
import { ReviewerEvidencePage } from "./reviewer-evidence-page";
import { useAuth } from "@/lib/auth/client-auth";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function ReviewerEvidenceRoute() {
  const { isAuthenticated, actor, loading } = useAuth();
  const router = useRouter();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!loading && !checked) {
      setChecked(true);
      if (!isAuthenticated || !actor || actor.role !== "reviewer") {
        router.push("/");
      }
    }
  }, [isAuthenticated, actor, loading, router, checked]);

  if (loading) return null;

  return (
    <div className="page-stack">
      <RoleGuard requiredRole="reviewer">
        <ReviewerEvidencePage />
      </RoleGuard>
    </div>
  );
}
