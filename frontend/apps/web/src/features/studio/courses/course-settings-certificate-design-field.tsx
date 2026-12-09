"use client";

import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { clientApi } from "../../../lib/client-api";
import {
  builderFieldLabelClassName,
  builderHelperClassName,
  selectClassName,
} from "./course-builder-shared";

type CertificateTemplateSummary = { id: string; name: string; status: string };

export const certificateDesignsQueryKey = ["certificate-templates", "published"] as const;

/** The academy's published certificate designs, newest first as the API lists them. */
export function usePublishedCertificateDesigns() {
  return useQuery({
    queryKey: certificateDesignsQueryKey,
    queryFn: async () => {
      const response = await clientApi.get<{ data: CertificateTemplateSummary[] }>(
        "/api/v1/certificate-templates",
      );
      return response.data
        .filter((template) => template.status === "PUBLISHED")
        .map(({ id, name }) => ({ id, name }));
    },
    staleTime: 60_000,
  });
}

type CourseCertificateDesignFieldProps = {
  value: string | null;
  disabled: boolean;
  onChange: (templateId: string | null) => void;
};

/**
 * Which certificate design this course issues (QA S1.12, review 2 H24).
 * Left on the default, the course uses the academy's most recently published
 * design, which is what issuing has always fallen back to.
 */
export function CourseCertificateDesignField({
  value,
  disabled,
  onChange,
}: CourseCertificateDesignFieldProps) {
  const selectId = useId();
  const designs = usePublishedCertificateDesigns();
  const options = designs.data ?? [];
  const pickedMissing = value != null && designs.isSuccess && !options.some((d) => d.id === value);

  let helper = "Learners get this design when they earn the course certificate.";
  if (designs.isError) {
    helper = "Couldn't load the academy's certificate designs. Reload the page to try again.";
  } else if (designs.isSuccess && options.length === 0) {
    helper = "No certificate design is published yet. Publish one in Certificate Studio first.";
  } else if (pickedMissing) {
    helper =
      "The design picked before is no longer published, so learners get the newest design until you pick another.";
  }

  return (
    <div className="space-y-2">
      <label htmlFor={selectId} className={builderFieldLabelClassName}>
        Certificate design
      </label>
      <select
        id={selectId}
        className={selectClassName}
        value={pickedMissing ? "" : (value ?? "")}
        disabled={disabled || designs.isPending}
        aria-describedby={`${selectId}-help`}
        onChange={(event) => {
          onChange(event.target.value === "" ? null : event.target.value);
        }}
      >
        <option value="">Newest published design</option>
        {options.map((design) => (
          <option key={design.id} value={design.id}>
            {design.name}
          </option>
        ))}
      </select>
      <p
        id={`${selectId}-help`}
        className={`${builderHelperClassName} ${pickedMissing || designs.isError ? "text-[var(--admin-warning)]" : ""}`}
      >
        {helper}
      </p>
    </div>
  );
}
