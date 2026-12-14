import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";

export function matchesSkillQuery(query: string, skill: SkillMetadata | undefined, ...catalogLabels: string[]) {
  return !query || [...catalogLabels, skill?.name, skill?.interface?.displayName,
    skill?.interface?.shortDescription, skill?.shortDescription, skill?.description]
    .join(" ").toLocaleLowerCase().includes(query);
}
