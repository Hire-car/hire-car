"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

interface FormSubmitButtonProps {
  label: string;
  pendingLabel?: string;
  className?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

/**
 * Submit button that immediately disables itself and displays a spinner
 * while its enclosing Server Action form is in flight.
 */
export function FormSubmitButton({
  label,
  pendingLabel = "Creating...",
  className = "",
  icon,
  disabled = false,
}: FormSubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending || disabled}
      aria-busy={pending}
      className={className}
    >
      {pending ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{pendingLabel}</span>
        </>
      ) : (
        <>
          {icon}
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
