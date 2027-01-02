import { LearnerShell } from "../../../components/shells/LearnerShell";

export default function MyResultsLayout({ children }: { children: React.ReactNode }) {
  return <LearnerShell>{children}</LearnerShell>;
}
