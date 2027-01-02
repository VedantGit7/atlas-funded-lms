import { Medal } from "lucide-react";
import { ordinal } from "../competition-format";

type Place = { place: number; name: string };

const TONE: Record<number, string> = {
  1: "bg-warning/20 text-warning-text",
  2: "bg-muted text-foreground",
  3: "bg-primary/10 text-primary",
};

/**
 * From the small screen up, each place has its own column (2nd, 1st, 3rd), so
 * 1st stays in the middle even when there are fewer than three places.
 */
const STEP: Record<number, string> = {
  1: "sm:col-start-2 sm:row-start-1 sm:pb-8",
  2: "sm:col-start-1 sm:row-start-1 sm:pb-4",
  3: "sm:col-start-3 sm:row-start-1 sm:pb-2",
};

/**
 * The confirmed top places. The list stays in place order for screen
 * readers; from the small breakpoint up it is drawn 2nd, 1st, 3rd like a podium.
 */
export function Podium({ places, headingId }: { places: Place[]; headingId?: string }) {
  if (places.length === 0) return null;
  const podium = places.filter((place) => place.place <= 3);
  return (
    <ol
      aria-labelledby={headingId}
      className="m-0 grid list-none items-end gap-3 p-0 sm:grid-cols-3"
    >
      {podium.map((place) => (
        <li
          key={`${String(place.place)}-${place.name}`}
          className={`flex items-center gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-col sm:text-center ${STEP[place.place] ?? ""}`}
        >
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${TONE[place.place] ?? "bg-muted text-foreground"} ${place.place === 1 ? "sm:h-14 sm:w-14" : ""}`}
          >
            <Medal className={place.place === 1 ? "h-6 w-6" : "h-5 w-5"} aria-hidden="true" />
          </span>
          <span className="min-w-0 sm:w-full">
            <span className="block text-xs font-semibold text-muted-foreground">
              {ordinal(place.place)} place
            </span>
            <span className="block truncate text-base font-bold text-foreground">{place.name}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A one-line podium for competition cards. */
export function PodiumLine({ places }: { places: Place[] }) {
  const top = places.filter((place) => place.place <= 3);
  if (top.length === 0) return null;
  return (
    <div className="flex items-start gap-2 text-sm">
      <Medal className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" />
      <p className="m-0 min-w-0 text-muted-foreground">
        <span className="sr-only">Podium: </span>
        {top.map((place, index) => (
          <span key={`${String(place.place)}-${place.name}`}>
            {index > 0 ? ", " : ""}
            <span className="font-semibold text-foreground">{ordinal(place.place)}</span>{" "}
            {place.name}
          </span>
        ))}
      </p>
    </div>
  );
}
