import type { Model } from "../../generated/app-server/v2/Model";
import type { Channel, ModelRoute } from "./types";

function mixedRoutes(catalog?: Channel["catalog"]) {
  return catalog?.kind === "gateway" && catalog.models.some(item => item.protocol !== "responses") ? catalog.models : null;
}

export function routingChanged(before?: Channel["catalog"], after?: Channel["catalog"]) {
  if (before === after) return false;
  const previous = mixedRoutes(before);
  const current = mixedRoutes(after);
  if (!previous || !current) return previous !== current;
  if (previous.length !== current.length) return true;
  const protocols = new Map(previous.map(item => [item.id, item.protocol]));
  return current.some(item => protocols.get(item.id) !== item.protocol);
}

// Gateways expose aliases, not a trusted Codex prompt, context size or tool policy.
// Preserve Core's real metadata only on an exact match. Don't send guessed settings.
export function gatewayModels(routes: ModelRoute[], core: Model[]): Model[] {
  const byId = new Map<string, Model>();
  for (const model of core) {
    byId.set(model.id, model);
    byId.set(model.model, model);
  }
  return routes.map(({ id, protocol }) => {
    const known = protocol === "responses" && byId.get(id);
    if (known) return { ...known, id, model: id, hidden: false };
    return {
      id, model: id, displayName: id, description: "", hidden: false, isDefault: false,
      upgrade: null, upgradeInfo: null, availabilityNux: null, availableAccessPrograms: null,
      modelSpecialty: null, multiAgentVersion: null, supportsPersonality: false,
      inputModalities: ["text"], supportedReasoningEfforts: [], defaultReasoningEffort: "none",
      additionalSpeedTiers: [], serviceTiers: [], defaultServiceTier: null,
    };
  });
}
