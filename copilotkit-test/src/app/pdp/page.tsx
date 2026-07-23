"use client";

import { Suspense } from "react";
import { CopilotKit } from "@copilotkit/react-core";
import PassengerDetailsPage from "@/components/PassengerDetailsPage";

export default function PDP() {
  return (
    <CopilotKit
      runtimeUrl="https://api-dev-skyplus.goindigo.in/agent-runtime/runtime"
      agent="pdp"
      enableInspector={false}
      headers={{
        user_key: "3921e85a8f1541d17de99b5e548aabcc",
        Authorization:
          "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJVbmtub3duIiwianRpIjoiMDQwMjgzODktNjA1Ny0xMDI4LWU5NGItYzBiMDJmNDRmYzI1IiwiaXNzIjoiZG90UkVaIEFQSSJ9.EfQ2j1ASQCoD_Y9X6THtmy37e2N5SuRdc9-jtabHtJI",
      }}
    >
      <Suspense>
        <PassengerDetailsPage />
      </Suspense>
    </CopilotKit>
  );
}
