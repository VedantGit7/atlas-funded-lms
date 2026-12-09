"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { Copy, LayoutTemplate, MoreHorizontal, Plus } from "lucide-react";
import { DropdownMenu, type DropdownMenuItem } from "@atlas/design-system";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { ClientApiError, clientApi, toast } from "../../../lib/client-api";
import type { studioCourseDetailSchema } from "@atlas/contracts/courses/course-authoring-schemas";
import {
  outlineButtonClassName,
  primaryButtonClassName,
  statusBannerClassName,
} from "./course-builder-shared";
import { CourseDetailProvider, useCourseDetailActions } from "./course-detail-context";
import { COURSE_DETAIL_TABS, resolveActiveCourseTab } from "./course-detail-shared";
import { EnrollStudentDialog } from "./enroll-student-dialog";
import { CourseStatusBadge } from "./course-status-badge";
import { CourseCopyDialog, type CourseCopyMode } from "./course-copy-dialog";
import { CreateCourseDialog } from "./create-course-dialog";
import {
  publishButtonLabel,
  publishedMessage,
  useReviewBeforePublishing,
} from "./course-publish-settings";

type CourseDetail = z.infer<typeof studioCourseDetailSchema>;

type CourseDetailShellProps = {
  course: CourseDetail;
  canPublish: boolean;
  children: React.ReactNode;
};

function formatError(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  return "Request failed.";
}

function CourseDetailShellInner({ course, canPublish, children }: CourseDetailShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { enrollDialogOpen, openEnrollDialog, closeEnrollDialog, bumpDashboardRefresh } =
    useCourseDetailActions();
  const [currentCourse, setCurrentCourse] = useState(course);
  // A change made on a child page (unpublish, submit for review) refreshes the
  // route, which hands this shell the new course; take it, or the header keeps
  // showing the old status until a reload.
  useEffect(() => {
    setCurrentCourse(course);
  }, [course]);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [copyMode, setCopyMode] = useState<CourseCopyMode | null>(null);
  const [useTemplateOpen, setUseTemplateOpen] = useState(false);
  const isTemplate = currentCourse.isTemplate === true;
  const activeTab = resolveActiveCourseTab(pathname, currentCourse.id);
  const reviewBeforePublishing = useReviewBeforePublishing();
  // Templates are never published or taken by learners (S3.9).
  const showPublish = !isTemplate && currentCourse.status === "DRAFT" && canPublish;
  const showEnroll = !isTemplate && activeTab === "dashboard";

  const copyMenuItems: DropdownMenuItem[] = isTemplate
    ? [
        {
          key: "duplicate-template",
          label: "Duplicate template",
          icon: <Copy className="h-4 w-4" aria-hidden="true" />,
          onSelect: () => {
            setCopyMode("duplicate_template");
          },
        },
      ]
    : [
        {
          key: "duplicate",
          label: "Duplicate course",
          icon: <Copy className="h-4 w-4" aria-hidden="true" />,
          onSelect: () => {
            setCopyMode("duplicate");
          },
        },
        {
          key: "save-template",
          label: "Save as template",
          icon: <LayoutTemplate className="h-4 w-4" aria-hidden="true" />,
          onSelect: () => {
            setCopyMode("save_template");
          },
        },
      ];

  const publishMutation = useMutation({
    mutationFn: async () => {
      const response = await clientApi.post<{ data: { status: CourseDetail["status"] } }>(
        `/api/v1/courses/${currentCourse.id}/publish`,
        {},
        "course-publish",
        { silent: true },
      );
      return response.data.status;
    },
    onMutate: () => {
      setPublishError(null);
    },
    onSuccess: (status) => {
      toast.success(publishedMessage(status));
      setCurrentCourse((value) => ({ ...value, status }));
      router.refresh();
    },
    onError: (error) => {
      setPublishError(formatError(error));
    },
  });

  return (
    <div className="-mx-4 -my-6 flex min-h-[calc(100vh-4rem)] w-full min-w-0 max-w-full flex-col md:-mx-8 md:-my-8">
      <header className="sticky top-0 z-20 border-b border-[var(--admin-border)] bg-[var(--admin-surface)]/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 md:px-8">
          <nav aria-label="Breadcrumb" className="text-sm text-[var(--admin-on-surface-variant)]">
            <Link
              href={isTemplate ? "/studio/courses?view=templates" : "/studio/courses"}
              className="transition-colors hover:text-[var(--admin-primary)]"
            >
              {isTemplate ? "Templates" : "Courses"}
            </Link>
            <span aria-hidden="true" className="mx-2 text-[var(--admin-outline)]">
              /
            </span>
            <span className="font-medium text-[var(--admin-on-surface)]">
              {currentCourse.title}
            </span>
          </nav>

          <div className="flex items-center gap-2">
            {isTemplate ? (
              <button
                type="button"
                onClick={() => {
                  setUseTemplateOpen(true);
                }}
                className={`${primaryButtonClassName} inline-flex items-center gap-2`}
              >
                <LayoutTemplate className="h-4 w-4" aria-hidden="true" />
                Use template
              </button>
            ) : null}

            {showEnroll ? (
              <button
                type="button"
                onClick={openEnrollDialog}
                className={`${outlineButtonClassName} inline-flex items-center gap-2`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Enroll
              </button>
            ) : null}

            {showPublish ? (
              <button
                type="button"
                disabled={publishMutation.isPending}
                onClick={() => {
                  publishMutation.mutate();
                }}
                className={primaryButtonClassName}
              >
                {publishButtonLabel(reviewBeforePublishing, publishMutation.isPending)}
              </button>
            ) : !showEnroll && !isTemplate ? (
              <CourseStatusBadge status={currentCourse.status} />
            ) : null}

            {canPublish ? (
              <DropdownMenu
                label={isTemplate ? "Template actions" : "Course actions"}
                align="end"
                trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
                triggerClassName="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--admin-border)] text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)]"
                items={copyMenuItems}
              />
            ) : null}
          </div>
        </div>

        <nav aria-label="Course sections" className="flex gap-1 overflow-x-auto px-4 md:px-8">
          {COURSE_DETAIL_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <Link
                key={tab.id}
                href={tab.href(currentCourse.id)}
                className={[
                  "inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition-colors",
                  active
                    ? "border-[var(--admin-primary)] text-[var(--admin-primary)]"
                    : "border-transparent text-[var(--admin-on-surface-variant)] hover:border-[var(--admin-border)] hover:text-[var(--admin-on-surface)]",
                ].join(" ")}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {isTemplate ? (
        <p
          className={`${statusBannerClassName} mx-4 mt-4 flex items-start gap-2 border-[var(--admin-primary)]/25 bg-[var(--admin-primary)]/5 text-[var(--admin-on-surface)] md:mx-8`}
        >
          <LayoutTemplate
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-primary)]"
            aria-hidden="true"
          />
          <span>
            This is a template. Learners never see it. Courses started from it get their own copy;
            changing the template later doesn&apos;t change them.
          </span>
        </p>
      ) : null}

      {publishError ? (
        <p
          role="alert"
          className={`${statusBannerClassName} mx-4 mt-4 border-[var(--admin-danger)]/30 bg-[var(--admin-danger)]/10 text-[var(--admin-danger)] md:mx-8`}
        >
          {publishError}
        </p>
      ) : null}

      <div className="flex-1 min-w-0 bg-[var(--admin-bg)]">{children}</div>

      {copyMode ? (
        <CourseCopyDialog
          course={currentCourse}
          mode={copyMode}
          onClose={() => {
            setCopyMode(null);
          }}
        />
      ) : null}

      {useTemplateOpen ? (
        <CreateCourseDialog
          initialTemplateId={currentCourse.id}
          onClose={() => {
            setUseTemplateOpen(false);
          }}
        />
      ) : null}

      <EnrollStudentDialog
        open={enrollDialogOpen}
        course={currentCourse}
        onClose={closeEnrollDialog}
        onEnrolled={() => {
          bumpDashboardRefresh();
          router.refresh();
        }}
      />
    </div>
  );
}

export function CourseDetailShell(props: CourseDetailShellProps) {
  return (
    <CourseDetailProvider>
      <CourseDetailShellInner {...props} />
    </CourseDetailProvider>
  );
}
