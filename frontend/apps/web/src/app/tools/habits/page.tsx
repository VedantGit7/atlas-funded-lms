import type { Metadata } from "next";
import { PageGate } from "../../../components/patterns/PageGate";
import { HabitTracker } from "../../../features/tools/HabitTracker";
import { ToolPageLayout } from "../../../features/tools/ToolPageLayout";

export const metadata: Metadata = {
  title: "Habit tracker",
};

export default function HabitTrackerPage() {
  return (
    <PageGate state="ready" title="Habit tracker">
      <ToolPageLayout
        title="Habit tracker"
        description="Tick each habit on the days you keep it. Your habits are saved to your account; only you can see them."
      >
        <HabitTracker />
      </ToolPageLayout>
    </PageGate>
  );
}
