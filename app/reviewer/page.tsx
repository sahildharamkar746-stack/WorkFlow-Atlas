"use client";

import { RoleGuard } from "@/components/auth/role-guard";
import { ReviewerQueuePage } from "./reviewer-queue-page";
import { useAuth } from "@/lib/auth/client-auth";
import { useEffect, useState } from "react";
import "./reviewer.css";

export default function ReviewerDashboardPage() {
  const { loading } = useAuth();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!loading && !checked) {
      setChecked(true);
    }
  }, [loading, checked]);

  if (loading) return null;

  return (
    <div className="page-stack">
      <RoleGuard requiredRole="reviewer">
        <ReviewerQueuePage />
      </RoleGuard>
    </div>
  );
}
