import { AdminPageGate } from "../../../components/patterns/AdminPageGate";
import { ResultsWallReviewPanel } from "../../../features/results-wall/ResultsWallReviewPanel";

/** Staff check learners' results before they go on the public wall (competitor plan #17). */
export default function AdminResultsWallPage() {
  return (
    <AdminPageGate screenId="T106" state="ready" title="Results wall">
      <ResultsWallReviewPanel />
    </AdminPageGate>
  );
}
