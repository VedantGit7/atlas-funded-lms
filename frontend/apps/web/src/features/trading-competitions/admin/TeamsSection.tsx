"use client";

import { Plus, Trash2 } from "lucide-react";
import { TEAM_RANKING_VALUES } from "@atlas/contracts/trading-competitions/trading-competitions.schemas";
import { createUuid } from "../../../lib/create-uuid";
import {
  fieldClassName,
  iconButtonClassName,
  outlineButtonClassName,
} from "../../gamification/gamification-admin-shared";
import { TEAM_RANKING_LABELS } from "../competition-format";
import type { CompetitionSettings } from "../competition-types";
import { NumberField, Section, Segmented, Toggle, hintClassName } from "./settings-fields";

type Teams = CompetitionSettings["teams"];

/** A stable key for a new team; entries keep it, so renaming a team never moves anyone. */
function newTeamKey(): string {
  return `team_${createUuid().replace(/-/g, "").slice(0, 12)}`;
}

/**
 * Teams or batches competing as a group. Teams are ranked on their members'
 * average, never on total profit. While the competition runs, teams can be
 * renamed and added, but a saved team is never taken away.
 */
export function TeamsSection({
  teams,
  onChange,
  limited,
  savedKeys,
}: {
  teams: Teams;
  onChange: (teams: Teams) => void;
  /** The competition is running: only names, new teams and podium places can change. */
  limited: boolean;
  /** Teams already saved, which cannot be removed while the competition runs. */
  savedKeys: ReadonlySet<string>;
}) {
  const patch = (value: Partial<Teams>) => {
    onChange({ ...teams, ...value });
  };
  const addTeam = () => {
    patch({
      list: [...teams.list, { key: newTeamKey(), name: `Team ${String(teams.list.length + 1)}` }],
    });
  };

  return (
    <Section
      id="teams"
      title="Teams"
      description="For batches or teams competing as a group. Teams are ranked on their members' average, never on total profit."
    >
      <div className="sm:col-span-2">
        <Toggle
          label="This is a team competition"
          hint={
            limited && !teams.enabled
              ? "Teams can only be turned on before the competition starts."
              : "Every trader is still ranked on their own too."
          }
          checked={teams.enabled}
          disabled={limited}
          onChange={(checked) => {
            patch(
              checked && teams.list.length === 0
                ? {
                    enabled: true,
                    list: [
                      { key: newTeamKey(), name: "Team 1" },
                      { key: newTeamKey(), name: "Team 2" },
                    ],
                  }
                : { enabled: checked },
            );
          }}
        />
      </div>

      {teams.enabled ? (
        <>
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0 sm:col-span-2">
            <legend className="mb-1.5 p-0 text-[13px] font-medium text-[var(--admin-on-surface-variant)]">
              Team names
            </legend>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {teams.list.map((team, index) => {
                const locked = limited && savedKeys.has(team.key);
                return (
                  <li key={team.key} className="flex items-center gap-2">
                    <input
                      aria-label={`Team ${String(index + 1)} name`}
                      className={`${fieldClassName} min-w-0 flex-1`}
                      value={team.name}
                      maxLength={60}
                      onChange={(event) => {
                        patch({
                          list: teams.list.map((item) =>
                            item.key === team.key ? { ...item, name: event.target.value } : item,
                          ),
                        });
                      }}
                    />
                    <button
                      type="button"
                      className={iconButtonClassName}
                      aria-label={`Remove ${team.name || `team ${String(index + 1)}`}`}
                      title={
                        locked ? "Saved teams stay while the competition runs." : "Remove team"
                      }
                      disabled={locked || teams.list.length <= 2}
                      onClick={() => {
                        patch({ list: teams.list.filter((item) => item.key !== team.key) });
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className={outlineButtonClassName}
                disabled={teams.list.length >= 50}
                onClick={addTeam}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add team
              </button>
              <p className={`m-0 ${hintClassName}`}>
                A team that has members cannot be removed until they are moved to another team.
              </p>
            </div>
          </fieldset>

          <div className="sm:col-span-2">
            <Toggle
              label="Learners choose their team when they join"
              hint={
                teams.learnersChoose
                  ? "Joining asks which team they are in."
                  : "You place each trader in a team from the participants list."
              }
              checked={teams.learnersChoose}
              disabled={limited}
              onChange={(checked) => {
                patch({ learnersChoose: checked });
              }}
            />
          </div>

          <Segmented
            label="Rank teams by"
            wide
            value={teams.ranking}
            disabled={limited}
            options={TEAM_RANKING_VALUES.map((value) => ({
              value,
              label: TEAM_RANKING_LABELS[value],
            }))}
            onChange={(value) => {
              patch({ ranking: value });
            }}
          />
          <NumberField
            label="Ranked members a team needs"
            hint="Smaller teams are listed, but get a place only once this many members are ranked."
            value={teams.minMembers}
            step="1"
            disabled={limited}
            onChange={(value) => {
              patch({ minMembers: value ?? 1 });
            }}
          />
          <NumberField
            label="Team podium places"
            hint="Every member of these teams gets the team podium award."
            value={teams.podiumPlaces}
            step="1"
            onChange={(value) => {
              patch({ podiumPlaces: value ?? 3 });
            }}
          />
        </>
      ) : null}
    </Section>
  );
}
