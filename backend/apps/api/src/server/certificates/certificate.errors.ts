import { AtlasHttpError } from "@atlas/core/http/errors";

export function certificateTemplateNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Certificate template not found.",
  });
}

export function certificateNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Certificate not found.",
  });
}

export function certificateBrandKitNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Certificate brand kit not found.",
  });
}

export function certificateTemplateKeyConflict(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "A certificate template with this key already exists.",
  });
}

export function certificateTemplateNotEditable(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Only draft templates can be edited.",
  });
}

export function certificateTemplateNotPublishable(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Only draft templates can be published.",
  });
}

export function certificateTemplateNotApprovable(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Only templates in review can be approved.",
  });
}

export function certificateDownloadNotReady(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Certificate has not been rendered yet. Render the certificate before downloading.",
  });
}

/** The PNG image is made with the PDF, a moment after the certificate is issued. */
export function certificateImageNotReady(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "The certificate image isn't ready yet. Try again in a minute, or download the PDF.",
  });
}

/** Nothing to keep or show off is handed out for a certificate that no longer stands. */
export function certificateNoLongerValid(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "This certificate is no longer valid.",
  });
}

export function certificateWorkflowNotConfigured(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Certificate workflow is not configured for this tenant.",
  });
}

export function certificateIssueConflict(message: string): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message,
  });
}

export const CERTIFICATE_RECIPIENT_NAME_MISSING =
  "This learner has no name on their profile. Add one, then issue the certificate.";

export function certificateRecipientNameMissing(): AtlasHttpError {
  return certificateIssueConflict(CERTIFICATE_RECIPIENT_NAME_MISSING);
}

export function certificateRevokeConflict(message: string): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message,
  });
}

export function certificateEntitlementRequired(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 403,
    message: "Certificates aren't included in your academy's plan.",
  });
}

export function invalidTargetMembership(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 400,
    message: "Recipient membership is not active.",
  });
}
