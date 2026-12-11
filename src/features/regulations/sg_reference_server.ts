import "server-only";
import { z } from "zod";
import { bundled_sg_reference, type SgReference } from "./sg_rules";
import { get_regulation_reference, regulation_reference_configured } from "./reference_store";

const text = z.string().min(1);
const strings = z.array(text);
const value = z.enum(["yes", "no", "unknown"]);
const source = z.object({
  id: text, title: text, url: z.url({ protocol: /^https$/ }), section: text, quote: strings,
  checked_on: z.iso.date(), page_updated_on: text.optional(), note: text.optional(), document: text.optional(),
});
const fact = z.object({
  id: text, scope: z.enum(["component", "product"]), question_kind: text, label: text, ask: text,
  why: text, evidence: text, default_question: text, help: text, source_ids: strings.min(1), affects: strings,
  options: z.array(z.object({ value, label: text })).min(1), known_from: text.optional(),
  requires: z.object({ fact: text, value, any: z.literal(true).optional() }).optional(),
  wording: z.discriminatedUnion("mode", [z.object({ mode: z.literal("reviewed") }),
    z.object({ mode: z.literal("checked"), topic: z.array(strings), exclude: strings, ask_verbs: strings })]),
});
const rule = z.object({
  id: text, version: text, title: text, summary: text,
  applies: z.object({ country: z.literal("SG"), scope: text, origin: text }),
  exceptions: strings, facts: strings.min(1), sources: strings.min(1),
  documents: z.array(z.object({
    id: text, name: text, owner: text, timing: text, kind: z.enum(["submit", "prep"]).optional(),
    required_when: text, source_ids: strings.min(1),
  })),
  expected: z.object({ questions: text, documents: text, exceptions: text }),
});
const guide = z.object({ name: text, url: z.url({ protocol: /^https$/ }), checked_on: z.iso.date() });
const commercial_check = z.object({ title: text, owner: text, timing: text, instruction: text, source_id: text });
const reference_schema = z.object({
  guides: z.object({ classification: guide, permit: guide, food: guide, clearance: guide, licence: guide }),
  feedback_url: z.url({ protocol: /^https$/ }),
  version: text, sources: z.record(text, source), facts: z.record(text, fact), rules: z.array(rule),
  commercial_checks: z.object({ prepacked_label: commercial_check, permit_codes: commercial_check }).optional(),
});

// Stored drafts encode the fact IDs, scopes and question kinds. The deployed evaluator also
// interprets specific rule/document IDs. Reject a different contract until its evaluator ships.
export function parse_sg_reference(input: unknown): SgReference {
  const data = reference_schema.parse(input);
  const expected = bundled_sg_reference;
  const same_ids = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id)) && new Set(a).size === a.length;
  // The original DB edition is still readable during rollout. Never invent new tasks
  // from local defaults when its DB materials have not been published yet.
  const check_source_ids = ["sfa_prepacked_labelling", "sfa_permit_codes"];
  const original_edition = data.version === "2026-12-08.1" && !data.commercial_checks
    && check_source_ids.every(id => !Object.hasOwn(data.sources, id));
  const required_sources = Object.keys(expected.sources).filter(id => !original_edition || !check_source_ids.includes(id));
  const compatible = Object.entries(data.sources).every(([id, s]) => id === s.id)
    && required_sources.every(id => Object.hasOwn(data.sources, id))
    && (original_edition || (data.commercial_checks
      && data.commercial_checks.prepacked_label.source_id === "sfa_prepacked_labelling"
      && data.commercial_checks.permit_codes.source_id === "sfa_permit_codes"))
    && same_ids(Object.keys(data.facts), Object.keys(expected.facts))
    && Object.entries(data.facts).every(([id, current]) => {
      const base = expected.facts[id];
      return current.id === id && current.scope === base.scope && current.question_kind === base.question_kind
        && current.requires?.fact === base.requires?.fact && current.requires?.value === base.requires?.value && current.requires?.any === base.requires?.any
        && same_ids(current.options.map(o => o.value), base.options.map(o => o.value))
        && current.source_ids.every(key => Object.hasOwn(data.sources, key));
    })
    && same_ids(data.rules.map(r => r.id), expected.rules.map(r => r.id))
    && data.rules.every(r => {
      const base = expected.rules.find(candidate => candidate.id === r.id)!;
      return same_ids(r.facts, base.facts) && same_ids(r.documents.map(d => d.id), base.documents.map(d => d.id))
        && [...r.sources, ...r.documents.flatMap(d => d.source_ids)].every(id => Object.hasOwn(data.sources, id))
        && r.facts.every(id => data.facts[id].source_ids.some(source_id => r.sources.includes(source_id)));
    });
  if (!compatible) throw new Error("incompatible_sg_reference");
  return data;
}

export async function load_sg_reference(): Promise<SgReference> {
  if (!regulation_reference_configured()) return bundled_sg_reference;
  return parse_sg_reference(await get_regulation_reference("sg", "rules"));
}
