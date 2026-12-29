"use client";

import { useState } from "react";
import { Form } from "@/components/form";
import { call, visitId } from "@/lib/track";

/** For everybody, with or without an account. */
export function ReportMistake({ path, step }: { path: string; step: number }) {
  const [isSent, setIsSent] = useState(false);
  if (isSent) return <p role="status">Thank you. We will look at it.</p>;
  return (
    <details>
      <summary>Report a mistake</summary>
      <Form
        button="Send"
        onSend={async ({ message }) => {
          const response = await call("report_mistake", { visit: visitId, path, step, message });
          if (!response.ok || !(await response.json())) return "This could not be sent. Try again later.";
          setIsSent(true);
        }}
      >
        <label>
          What is wrong in step {step}?
          <textarea name="message" required minLength={3} maxLength={1000} rows={3} />
        </label>
      </Form>
    </details>
  );
}
